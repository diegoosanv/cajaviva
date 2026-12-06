import json
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Optional
import httpx

from .config import Settings, get_settings


class PeyConfigError(Exception):
    """Se lanza cuando falta configurar PEY_API_KEY en el servidor."""


class PeyAPIError(Exception):
    """Error devuelto por el API de pey o falla de red al comunicarse con ella."""

    def __init__(self, message: str, status_code: int = 502, error_type: str = "PEY_ERROR"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_type = error_type


class _ExactAmountToken:
    """Representa un monto exacto desde centavos sin pasar por punto flotante."""

    def __init__(self, cents: int):
        if not isinstance(cents, int) or isinstance(cents, bool) or cents < 0:
            raise ValueError("cents debe ser un entero no negativo.")
        self.cents = cents

    def to_decimal_str(self) -> str:
        if self.cents % 100 == 0:
            return str(self.cents // 100)
        whole = self.cents // 100
        frac = self.cents % 100
        return f"{whole}.{frac:02d}"


def _serialize_json_node(value: Any) -> str:
    """Serializador recursivo determinista sin float ni reemplazo sobre cadenas de usuario."""
    if isinstance(value, _ExactAmountToken):
        return value.to_decimal_str()
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, dict):
        items = [
            f"{json.dumps(str(k), ensure_ascii=False)}:{_serialize_json_node(v)}"
            for k, v in value.items()
        ]
        return "{" + ",".join(items) + "}"
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(_serialize_json_node(item) for item in value) + "]"
    raise TypeError(f"Tipo no soportado en serializacion JSON hacia pey: {type(value)!r}")


def encode_pey_json(payload: dict[str, Any]) -> bytes:
    return _serialize_json_node(payload).encode("utf-8")


def parse_pey_json(raw_text: str) -> dict[str, Any]:
    """Parsea JSON convirtiendo numeros decimales a Decimal en lugar de float."""
    if not raw_text:
        return {}
    return json.loads(raw_text, parse_float=Decimal)


def pesos_to_cents(value: Any) -> int:
    """Convierte un monto proveniente de JSON (int, str o Decimal) a centavos enteros."""
    dec = Decimal(str(value))
    cents_dec = (dec * Decimal(100)).to_integral_value(rounding=ROUND_HALF_UP)
    return int(cents_dec)


class PeyClient:
    def __init__(
        self,
        settings: Optional[Settings] = None,
        transport: Optional[httpx.AsyncBaseTransport] = None,
    ):
        self.settings = settings or get_settings()
        self._transport = transport

    def _ensure_configured(self) -> None:
        if not self.settings.has_pey_credentials:
            raise PeyConfigError(
                "Falta configurar PEY_API_KEY en el archivo .env del servidor para generar cobros reales en pey."
            )

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.settings.pey_api_key.strip()}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    def _build_client(self) -> httpx.AsyncClient:
        timeout = httpx.Timeout(connect=5.0, read=12.0, write=8.0, pool=5.0)
        return httpx.AsyncClient(
            base_url=self.settings.pey_api_base_url.rstrip("/"),
            headers=self._headers(),
            timeout=timeout,
            transport=self._transport,
        )

    def _map_http_error(self, response: httpx.Response) -> PeyAPIError:
        status = response.status_code
        err_type = "PEY_HTTP_ERROR"
        detail_msg = ""
        try:
            data = parse_pey_json(response.text)
            err_obj = data.get("error", {}) if isinstance(data, dict) else {}
            if isinstance(err_obj, dict):
                err_type = str(err_obj.get("type") or err_type)
                detail_msg = str(err_obj.get("message") or "")
        except Exception:
            detail_msg = response.text[:200]

        if status in (401, 403):
            return PeyAPIError(
                "El API de pey rechazo la llave de acceso. Revisa PEY_API_KEY en la configuracion.",
                status_code=502,
                error_type=err_type,
            )
        if status == 429 or err_type == "CALL_LIMIT_REACHED":
            return PeyAPIError(
                "Se alcanzo temporalmente el limite de llamadas en pey. Espera unos segundos antes de volver a intentar.",
                status_code=429,
                error_type="CALL_LIMIT_REACHED",
            )
        if status == 400:
            if "codi enabled" in detail_msg.lower():
                return PeyAPIError(
                    "Tu llave de pey aun no tiene vinculada una cuenta bancaria CoDi activa. En portal.pey.mx vincula una cuenta CoDi en estado ACTIVE a tu API Key.",
                    status_code=400,
                    error_type="CODI_ACCOUNT_NOT_ENABLED",
                )
            clean_reason = f" Detalle: {detail_msg}" if detail_msg else ""
            return PeyAPIError(
                f"Parametros rechazados por Banxico / pey.{clean_reason}",
                status_code=400,
                error_type=err_type,
            )
        if status == 404:
            return PeyAPIError(
                "El recurso consultado no existe en pey o pertenece a otra llave.",
                status_code=404,
                error_type="NOT_FOUND",
            )
        return PeyAPIError(
            f"Error temporal del proveedor de pagos (HTTP {status}). {detail_msg}".strip(),
            status_code=502,
            error_type=err_type,
        )

    async def create_codi_qr(
        self,
        *,
        amount_cents: int,
        concept: str,
        expiration_seconds: int,
        num_ref: str,
        metadata: Optional[dict[str, str]] = None,
    ) -> dict[str, Any]:
        self._ensure_configured()

        payload: dict[str, Any] = {
            "amount": _ExactAmountToken(amount_cents),
            "concept": concept[:40],
            "expiration": max(360, expiration_seconds) if expiration_seconds > 0 else 0,
            "numRef": num_ref,
            "generateImage": False,
        }
        if self.settings.pey_bank_account_id.strip():
            payload["bankAccountId"] = self.settings.pey_bank_account_id.strip()
        if metadata:
            payload["metadata"] = metadata

        try:
            async with self._build_client() as client:
                response = await client.post("/codi/qr", content=encode_pey_json(payload))
        except httpx.TimeoutException as exc:
            raise PeyAPIError(
                "Tiempo de espera agotado al solicitar el QR a Banxico / pey. Puedes reintentar con seguridad sin riesgo de duplicar el cobro.",
                status_code=504,
                error_type="TIMEOUT",
            ) from exc
        except httpx.RequestError as exc:
            raise PeyAPIError(
                "No fue posible conectar con el servidor de pey. Verifica tu conexion a internet.",
                status_code=502,
                error_type="NETWORK_ERROR",
            ) from exc

        if response.status_code not in (200, 201):
            raise self._map_http_error(response)

        data = parse_pey_json(response.text)
        qr_id = data.get("id")
        qr_string = data.get("qrString")
        if not qr_id or not qr_string:
            raise PeyAPIError(
                "Respuesta incompleta de pey al crear el QR CoDi.",
                status_code=502,
                error_type="INVALID_UPSTREAM_RESPONSE",
            )
        return {"id": str(qr_id), "qrString": str(qr_string)}

    async def send_codi_push(
        self,
        *,
        amount_cents: int,
        phone_number: str,
        concept: str,
        expiration_seconds: int,
        num_ref: str,
        metadata: Optional[dict[str, str]] = None,
    ) -> dict[str, Any]:
        self._ensure_configured()

        payload: dict[str, Any] = {
            "amount": _ExactAmountToken(amount_cents),
            "phoneNumber": phone_number,
            "concept": concept[:40],
            "expiration": max(360, expiration_seconds),
            "numRef": num_ref,
        }
        if self.settings.pey_bank_account_id.strip():
            payload["bankAccountId"] = self.settings.pey_bank_account_id.strip()
        if metadata:
            payload["metadata"] = metadata

        try:
            async with self._build_client() as client:
                response = await client.post("/codi/pn", content=encode_pey_json(payload))
        except httpx.TimeoutException as exc:
            raise PeyAPIError(
                "Tiempo de espera agotado al enviar la notificacion CoDi al celular.",
                status_code=504,
                error_type="TIMEOUT",
            ) from exc
        except httpx.RequestError as exc:
            raise PeyAPIError(
                "Error de red al enviar la notificacion push hacia pey.",
                status_code=502,
                error_type="NETWORK_ERROR",
            ) from exc

        if response.status_code not in (200, 201):
            raise self._map_http_error(response)

        data = parse_pey_json(response.text)
        return {
            "transactionId": str(data.get("transactionId") or ""),
            "codiId": str(data.get("codiId") or ""),
        }

    async def get_qr_transactions(self, codi_qr_id: str) -> list[dict[str, Any]]:
        self._ensure_configured()
        try:
            async with self._build_client() as client:
                response = await client.get(f"/transaction/codi/qr/{codi_qr_id}")
        except httpx.RequestError as exc:
            raise PeyAPIError(
                "No se pudo consultar el estado del QR en pey por falla de red.",
                status_code=502,
                error_type="NETWORK_ERROR",
            ) from exc

        if response.status_code == 404:
            return []
        if response.status_code != 200:
            raise self._map_http_error(response)

        data = parse_pey_json(response.text)
        items = data.get("items", [])
        return items if isinstance(items, list) else []

    async def get_transaction(self, transaction_id: str) -> Optional[dict[str, Any]]:
        self._ensure_configured()
        try:
            async with self._build_client() as client:
                response = await client.get(f"/transaction/{transaction_id}")
        except httpx.RequestError as exc:
            raise PeyAPIError(
                "No se pudo consultar la transaccion en pey por falla de red.",
                status_code=502,
                error_type="NETWORK_ERROR",
            ) from exc

        if response.status_code == 404:
            return None
        if response.status_code != 200:
            raise self._map_http_error(response)

        return parse_pey_json(response.text)
