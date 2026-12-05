import json
import time
from decimal import Decimal
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from sqlmodel import Session, desc, select
from standardwebhooks.webhooks import Webhook

from .config import Settings, get_settings
from .database import get_session
from .models import AdminUser, WebhookLog
from .pey_client import pesos_to_cents
from .rate_limit import rate_limiter
from .schemas import WebhookLogResponse
from .security import record_security_event, require_admin_session
from .services import (
    apply_payment_confirmation,
    broadcast_order_change,
    find_payment_for_webhook,
    sanitize_payload_json,
    serialize_webhook_log,
)
from .sse import sse_broker


router = APIRouter(tags=["webhooks"])


def _verify_pey_signature(raw_body: str, headers: dict[str, str], secret: str) -> bool:
    cleaned_secret = secret.strip()
    if not cleaned_secret:
        return False
    try:
        validator = Webhook(cleaned_secret)
        validator.verify(raw_body, headers)
        return True
    except Exception:
        return False


async def _handle_pey_webhook(
    request: Request,
    response: Response,
    session: Session,
    settings: Settings,
) -> dict:
    rate_limiter.check(request, bucket="webhooks", override_limit=120)

    started = time.perf_counter()
    raw_bytes = await request.body()
    raw_text = raw_bytes.decode("utf-8", errors="replace")

    lower_headers = {k.lower(): v for k, v in request.headers.items()}
    webhook_id: Optional[str] = lower_headers.get("webhook-id") or None

    if webhook_id:
        existing = session.exec(
            select(WebhookLog).where(WebhookLog.event_id == webhook_id)
        ).first()
        if existing and existing.signature_valid:
            return {"received": True, "idempotent": True, "event_id": webhook_id}

    sanitized_json = sanitize_payload_json(raw_text)

    parsed: dict = {}
    try:
        loaded = json.loads(raw_text, parse_float=Decimal)
        if isinstance(loaded, dict):
            parsed = loaded
    except Exception:
        elapsed_ms = max(1, int((time.perf_counter() - started) * 1000))
        # event_id=None para no bloquear reintentos legitimos ni causar error UNIQUE
        bad_log = WebhookLog(
            event_id=None,
            event_type="json_invalido",
            signature_valid=False,
            http_status_returned=400,
            processing_ms=elapsed_ms,
            payload_json=sanitized_json,
        )
        session.add(bad_log)
        session.commit()
        session.refresh(bad_log)
        await sse_broker.publish_monitor_event("webhook_received", serialize_webhook_log(bad_log))
        raise HTTPException(status_code=400, detail="Cuerpo JSON malformado en el webhook.")

    event_type = str(parsed.get("type") or "desconocido")[:64]
    pey_charge_id = str(parsed.get("codiQrId"))[:64] if parsed.get("codiQrId") else None
    txn_id = str(parsed.get("transactionId"))[:64] if parsed.get("transactionId") else None

    if not settings.pey_webhook_secret.strip():
        elapsed_ms = max(1, int((time.perf_counter() - started) * 1000))
        unconfigured_log = WebhookLog(
            event_id=None,
            event_type=event_type,
            pey_charge_id=pey_charge_id,
            transaction_id=txn_id,
            signature_valid=False,
            http_status_returned=503,
            processing_ms=elapsed_ms,
            payload_json=sanitized_json,
        )
        session.add(unconfigured_log)
        session.commit()
        session.refresh(unconfigured_log)
        await sse_broker.publish_monitor_event(
            "webhook_received", serialize_webhook_log(unconfigured_log)
        )
        raise HTTPException(
            status_code=503,
            detail="PEY_WEBHOOK_SECRET no esta configurado en el servidor.",
        )

    is_valid = _verify_pey_signature(raw_text, lower_headers, settings.pey_webhook_secret)
    if not is_valid:
        elapsed_ms = max(1, int((time.perf_counter() - started) * 1000))
        rejected_log = WebhookLog(
            event_id=None,
            event_type=event_type,
            pey_charge_id=pey_charge_id,
            transaction_id=txn_id,
            signature_valid=False,
            http_status_returned=401,
            processing_ms=elapsed_ms,
            payload_json=sanitized_json,
        )
        session.add(rejected_log)
        session.commit()
        session.refresh(rejected_log)
        record_security_event(
            "firma_webhook_invalida",
            f"Firma Standard Webhooks rechazada para evento '{event_type}'.",
            severity="HIGH",
            request=request,
            session=session,
        )
        await sse_broker.publish_monitor_event("webhook_received", serialize_webhook_log(rejected_log))
        raise HTTPException(
            status_code=401,
            detail="Firma criptografica del webhook invalida.",
        )

    is_duplicate_payment = False
    matched_order = None
    newly_paid = False

    if event_type in ("codi.qr.payment_received", "codi.pn.payment_received"):
        payment = find_payment_for_webhook(session, parsed)
        if payment:
            if not pey_charge_id and payment.pey_charge_id:
                pey_charge_id = payment.pey_charge_id

            raw_amount = parsed.get("amount")
            try:
                received_cents = pesos_to_cents(raw_amount) if raw_amount is not None else 0
            except Exception:
                received_cents = 0

            if received_cents < payment.amount_cents:
                record_security_event(
                    "monto_insuficiente_webhook",
                    f"Pago recibido ({received_cents} ctvs) menor al requerido ({payment.amount_cents} ctvs) en cobro {payment.id}.",
                    severity="HIGH",
                    request=request,
                    session=session,
                )
            else:
                date_paid = parsed.get("datePaid")
                date_paid_int = int(date_paid) if date_paid is not None else None
                metadata = parsed.get("metadata") if isinstance(parsed.get("metadata"), dict) else {}
                matched_order, newly_paid, is_duplicate_payment = apply_payment_confirmation(
                    session,
                    payment=payment,
                    transaction_id=txn_id or "",
                    date_paid_unix=date_paid_int,
                    metadata=metadata,
                )
                if is_duplicate_payment:
                    record_security_event(
                        "pago_duplicado_qr",
                        f"Segundo pago detectado sobre QR {pey_charge_id} (txn={txn_id}).",
                        severity="WARN",
                        request=request,
                        session=session,
                    )

    elapsed_ms = max(1, int((time.perf_counter() - started) * 1000))
    log_entry = WebhookLog(
        event_id=webhook_id,
        event_type=event_type,
        pey_charge_id=pey_charge_id,
        transaction_id=txn_id,
        signature_valid=True,
        is_duplicate_payment=is_duplicate_payment,
        http_status_returned=200,
        processing_ms=elapsed_ms,
        payload_json=sanitized_json,
    )
    session.add(log_entry)
    session.commit()
    session.refresh(log_entry)

    await sse_broker.publish_monitor_event("webhook_received", serialize_webhook_log(log_entry))

    if matched_order is not None:
        if is_duplicate_payment:
            await broadcast_order_change(
                matched_order,
                event_name="duplicate_payment_alert",
                extra={"transaction_id": txn_id, "event_type": event_type},
                settings=settings,
            )
        elif newly_paid:
            await broadcast_order_change(
                matched_order,
                event_name="payment_confirmed",
                extra={"transaction_id": txn_id, "event_type": event_type},
                settings=settings,
            )

    response.status_code = 200
    return {
        "received": True,
        "signature_valid": True,
        "event_type": event_type,
        "duplicate_payment": is_duplicate_payment,
    }


@router.post("/webhooks/pey")
async def receive_pey_webhook(
    request: Request,
    response: Response,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    return await _handle_pey_webhook(request, response, session, settings)


@router.post("/api/webhooks/pey")
async def receive_pey_webhook_api_alias(
    request: Request,
    response: Response,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    return await _handle_pey_webhook(request, response, session, settings)


@router.get("/api/webhooks/logs", response_model=list[WebhookLogResponse])
def list_webhook_logs(
    limit: int = 50,
    _admin: AdminUser = Depends(require_admin_session),
    session: Session = Depends(get_session),
):
    safe_limit = max(1, min(limit, 200))
    rows = session.exec(
        select(WebhookLog).order_by(desc(WebhookLog.received_at)).limit(safe_limit)
    ).all()
    return [WebhookLogResponse.model_validate(r) for r in rows]


@router.get("/api/webhooks/stream")
async def stream_webhook_monitor(
    _admin: AdminUser = Depends(require_admin_session),
):
    return StreamingResponse(
        sse_broker.stream_monitor(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
