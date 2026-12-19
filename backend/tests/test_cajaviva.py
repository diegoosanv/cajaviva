import base64
import hashlib
import hmac
import json
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select
from standardwebhooks.webhooks import Webhook

from app.config import Settings, get_settings
from app.database import get_session
from app.main import app, get_pey_client
from app.models import AdminUser
from app.pey_client import PeyClient, _ExactAmountToken, encode_pey_json
from app.rate_limit import rate_limiter
from app.security import hash_password


TEST_SECRET = "whsec_" + base64.b64encode(b"clave_secreta_pruebas_32_bytes!!").decode("utf-8")
TEST_SESSION_SECRET = "s" * 64
TEST_ADMIN_PASS = "ClaveSeguraCajaViva2026!"
TEST_ADMIN_HASH = hash_password(TEST_ADMIN_PASS, iterations=120_000)


@pytest.fixture()
def test_env():
    rate_limiter.reset()
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)

    calls = {"qr": 0, "pn": 0, "qr_txns": {}}

    async def mock_handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if request.method == "POST" and path == "/codi/qr":
            calls["qr"] += 1
            body = json.loads(request.content.decode("utf-8"))
            assert len(body["concept"]) <= 40
            assert body["numRef"].isdigit() and 1 <= len(body["numRef"]) <= 7
            qr_id = f"IDC{calls['qr']:06d}"
            return httpx.Response(
                201,
                json={
                    "id": qr_id,
                    "qrString": json.dumps({"TYP": 1, "v": "01", "IDC": qr_id}),
                },
            )
        if request.method == "POST" and path == "/codi/pn":
            calls["pn"] += 1
            body = json.loads(request.content.decode("utf-8"))
            assert len(body["phoneNumber"]) == 10 and body["phoneNumber"].isdigit()
            return httpx.Response(
                200,
                json={
                    "transactionId": f"01ULIDPUSH{calls['pn']:08d}",
                    "codiId": f"{calls['pn']:020d}",
                },
            )
        if request.method == "GET" and path.startswith("/transaction/codi/qr/"):
            qr_id = path.rsplit("/", 1)[-1]
            items = calls["qr_txns"].get(qr_id, [])
            return httpx.Response(200, json={"items": items, "nextToken": None})

        return httpx.Response(404, json={"error": {"message": "Not found", "type": "NOT_FOUND"}})

    settings = Settings(
        environment="test",
        force_https=False,
        trusted_proxy_hops=0,
        pey_api_key="pey_live_test_key",
        pey_webhook_secret=TEST_SECRET,
        pey_api_base_url="https://api.pey.mx",
        public_base_url="http://testserver",
        cors_origins="http://testserver,http://localhost:5173",
        session_secret=TEST_SESSION_SECRET,
        admin_username="admin",
        admin_password_hash=TEST_ADMIN_HASH,
        rate_limit_per_minute=30,
        max_request_bytes=16384,
    )

    transport = httpx.MockTransport(mock_handler)

    def override_session():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = override_session
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_pey_client] = lambda: PeyClient(
        settings=settings, transport=transport
    )

    with TestClient(app) as client:
        yield client, calls, settings, engine

    app.dependency_overrides.clear()
    rate_limiter.reset()


def obtain_csrf_headers(client: TestClient) -> dict[str, str]:
    sess = client.get("/api/auth/session")
    assert sess.status_code == 200
    token = sess.json()["csrf_token"]
    return {"X-CSRF-Token": token}


def login_as_admin(client: TestClient, password: str = TEST_ADMIN_PASS) -> dict[str, str]:
    csrf_headers = obtain_csrf_headers(client)
    res = client.post(
        "/api/auth/login",
        headers=csrf_headers,
        json={"username": "admin", "password": password},
    )
    assert res.status_code == 200
    set_cookie_hdr = res.headers.get("set-cookie", "").lower()
    assert "httponly" in set_cookie_hdr
    assert "samesite=strict" in set_cookie_hdr
    return {"X-CSRF-Token": res.json()["csrf_token"]}


def sign_webhook(msg_id: str, payload_dict: dict, secret: str = TEST_SECRET) -> tuple[str, dict]:
    raw_body = json.dumps(payload_dict, separators=(",", ":"))
    now = datetime.now(timezone.utc)
    wh = Webhook(secret)
    signature = wh.sign(msg_id, now, raw_body)
    headers = {
        "Content-Type": "application/json",
        "webhook-id": msg_id,
        "webhook-timestamp": str(int(now.timestamp())),
        "webhook-signature": signature,
    }
    return raw_body, headers


def test_exact_amount_json_without_float_or_string_corruption():
    encoded_one_cent = encode_pey_json({"amount": _ExactAmountToken(1), "concept": "Centavo"})
    assert encoded_one_cent == b'{"amount":0.01,"concept":"Centavo"}'

    # Incluso si el usuario escribe el nombre interno como concepto, el JSON permanece intacto
    tricky = encode_pey_json(
        {"amount": _ExactAmountToken(150), "concept": "__EXACT_AMOUNT_amount__"}
    )
    parsed = json.loads(tricky.decode("utf-8"))
    assert parsed["concept"] == "__EXACT_AMOUNT_amount__"
    assert b'"amount":1.50' in tricky


def test_minimum_one_cent_charge_and_split(test_env):
    client, _, _, _ = test_env
    csrf = obtain_csrf_headers(client)

    res_single = client.post(
        "/api/orders",
        headers=csrf,
        json={"concept": "Prueba 1 centavo", "total_cents": 1, "split_count": 1},
    )
    assert res_single.status_code == 201
    assert res_single.json()["total_cents"] == 1
    assert res_single.json()["payments"][0]["amount_cents"] == 1

    res_split = client.post(
        "/api/orders",
        headers=csrf,
        json={"concept": "Mesa 3 centavos", "total_cents": 3, "split_count": 3},
    )
    assert res_split.status_code == 201
    assert [p["amount_cents"] for p in res_split.json()["payments"]] == [1, 1, 1]


def test_refuses_order_when_pey_key_missing(test_env):
    client, _, base_settings, _ = test_env
    unconfigured = base_settings.model_copy(update={"pey_api_key": ""})
    app.dependency_overrides[get_settings] = lambda: unconfigured
    app.dependency_overrides[get_pey_client] = lambda: PeyClient(settings=unconfigured)

    csrf = obtain_csrf_headers(client)
    res = client.post(
        "/api/orders",
        headers=csrf,
        json={"concept": "Prueba sin llave", "total_cents": 100, "split_count": 1},
    )
    assert res.status_code == 503
    assert "PEY_API_KEY" in res.json()["detail"]


def test_webhook_amount_validation_bad_json_retry_and_clabe_masking(test_env):
    client, calls, settings, _ = test_env
    csrf = obtain_csrf_headers(client)

    assert client.post(
        "/api/orders",
        json={"concept": "Intento sin CSRF", "total_cents": 100, "split_count": 1},
    ).status_code == 403

    idem = "idem-prueba-jueces-001"
    res1 = client.post(
        "/api/orders",
        headers={**csrf, "Idempotency-Key": idem},
        json={"concept": "Prueba Jueces", "total_cents": 100, "split_count": 1},
    )
    assert res1.status_code == 201
    order1 = res1.json()
    assert calls["qr"] == 1

    # Reintento idempotente
    res2 = client.post(
        "/api/orders",
        headers={**csrf, "Idempotency-Key": idem},
        json={"concept": "Prueba Jueces", "total_cents": 100, "split_count": 1},
    )
    assert res2.status_code == 200
    assert calls["qr"] == 1

    folio = order1["folio"]
    qr_id = order1["payments"][0]["pey_charge_id"]
    query_part = order1["verify_path"].split("?", 1)[1]

    # Enlace caducado responde 410
    expired_ts = int(time.time()) - 120
    expired_sig = hmac.new(
        settings.effective_session_secret.encode("utf-8"),
        f"verify:{folio}:{expired_ts}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    assert client.get(f"/api/verify/{folio}?exp={expired_ts}&sig={expired_sig}").status_code == 410

    # Reintento de JSON malformado con el mismo webhook-id devuelve 400 limpio (jamas 500 UNIQUE)
    for _ in range(2):
        malformed = client.post(
            "/webhooks/pey",
            content="{no_es_json",
            headers={"webhook-id": "msg_malformed_same"},
        )
        assert malformed.status_code == 400

    # Webhook firmado pero con monto menor ($0.50 en vez de $1.00) NO liquida la orden
    underpaid_payload = {
        "amount": 0.50,
        "codiQrId": qr_id,
        "concept": "Prueba Jueces",
        "datePaid": 1790724818,
        "metadata": {"trackingKey": "SPEIUNDER"},
        "numRef": order1["payments"][0]["num_ref"],
        "transactionId": "01TXNUNDER01",
        "type": "codi.qr.payment_received",
    }
    raw_under, hdr_under = sign_webhook("msg_under_1", underpaid_payload)
    assert client.post("/webhooks/pey", content=raw_under, headers=hdr_under).status_code == 200
    assert client.get(f"/api/verify/{folio}?{query_part}").json()["verified"] is False

    # Webhook valido con monto completo ($1.00) acredita y enmascara CLABE
    real_clabe = "012180001234567899"
    webhook_payload = {
        "amount": 1,
        "codiQrId": qr_id,
        "concept": "Prueba Jueces",
        "datePaid": int(time.time()),
        "metadata": {
            "clabe": real_clabe,
            "bankCode": 40012,
            "trackingKey": "SPEI99887766",
        },
        "numRef": order1["payments"][0]["num_ref"],
        "transactionId": "01TXNREAL0001",
        "type": "codi.qr.payment_received",
    }
    raw_body, headers = sign_webhook("msg_real_001", webhook_payload)
    assert client.post("/webhooks/pey", content=raw_body, headers=headers).status_code == 200

    paid_verify = client.get(f"/api/verify/{folio}?{query_part}").json()
    assert paid_verify["verified"] is True
    assert paid_verify["payments"][0]["tracking_key"] == "SPEI99887766"
    assert real_clabe not in json.dumps(paid_verify)

    login_as_admin(client)
    logs = client.get("/api/webhooks/logs").json()
    assert real_clabe not in json.dumps(logs)

    sec_events = client.get("/api/admin/security-events").json()
    categories = {ev["event_category"] for ev in sec_events}
    assert "monto_insuficiente_webhook" in categories


def test_multiple_pushes_history_and_pos_auth_guard(test_env):
    client, calls, base_settings, _ = test_env
    csrf = obtain_csrf_headers(client)

    res = client.post(
        "/api/orders",
        headers=csrf,
        json={"concept": "Mesa 7", "total_cents": 10000, "split_count": 3},
    )
    assert res.status_code == 201
    split_order = res.json()
    part1 = split_order["payments"][0]

    # Vista publica de pago pendiente NO filtra verify_path antes de liquidarse
    pub_pending = client.get(f"/api/pay/{part1['id']}").json()
    assert pub_pending["verify_path"] is None

    # Enviar DOS notificaciones push seguidas y pagar la PRIMERA (no debe perderse al enviar la segunda)
    r_push1 = client.post(
        f"/api/payments/{part1['id']}/push",
        headers=csrf,
        json={"phone_number": "5511112222"},
    )
    first_push_txn = r_push1.json()["payments"][0]["pey_push_txn_id"]

    r_push2 = client.post(
        f"/api/payments/{part1['id']}/push",
        headers=csrf,
        json={"phone_number": "5533334444"},
    )
    assert r_push2.status_code == 200
    assert r_push2.json()["payments"][0]["pey_push_txn_id"] != first_push_txn

    pn_payload = {
        "amount": 33.34,
        "concept": "Mesa 7 (1/3)",
        "datePaid": int(time.time()),
        "metadata": {"trackingKey": "SPEIPUSH01"},
        "numRef": part1["num_ref"],
        "transactionId": first_push_txn,
        "type": "codi.pn.payment_received",
    }
    raw_pn, headers_pn = sign_webhook("msg_pn_first", pn_payload)
    assert client.post("/webhooks/pey", content=raw_pn, headers=headers_pn).status_code == 200
    assert client.get(f"/api/orders/{split_order['id']}").json()["status"] == "PARTIAL"

    # Si se activa REQUIRE_AUTH_FOR_POS=True, las rutas de orden y push exigen sesion admin
    locked_pos = base_settings.model_copy(update={"require_auth_for_pos": True})
    app.dependency_overrides[get_settings] = lambda: locked_pos
    assert client.get(f"/api/orders/{split_order['id']}").status_code == 401
    assert (
        client.post(
            f"/api/payments/{split_order['payments'][1]['id']}/push",
            headers=csrf,
            json={"phone_number": "5599998888"},
        ).status_code
        == 401
    )
    # Mientras que la vista publica /api/pay/:id sigue disponible para el cliente
    assert client.get(f"/api/pay/{split_order['payments'][1]['id']}").status_code == 200


def test_host_validation_encoded_xss_spoofing_and_lockout_reset(test_env):
    client, _, base_settings, engine = test_env

    # Cabecera Host falsificada es rechazada con 400 (evita Open Redirect)
    bad_host = client.get("/caja", headers={"Host": "sitio-malicioso.com"})
    assert bad_host.status_code == 400

    # Ruta /api inexistente devuelve 404 JSON real (jamas 200 index.html)
    not_found_api = client.get("/api/ruta-que-no-existe")
    assert not_found_api.status_code == 404
    assert "detail" in not_found_api.json()

    # Ataque codificado %3cscript%3e en URL es detectado tras decodificar
    assert client.get("/api/orders?status=%3cscript%3e1%3c/script%3e").status_code == 400

    # Spoofing de X-Forwarded-For NO evade el rate limit cuando trusted_proxy_hops=0
    strict_rl = base_settings.model_copy(update={"rate_limit_per_minute": 3, "trusted_proxy_hops": 0})
    app.dependency_overrides[get_settings] = lambda: strict_rl
    rate_limiter.reset()
    csrf = obtain_csrf_headers(client)

    codes = []
    for i in range(4):
        r = client.post(
            "/api/orders",
            headers={**csrf, "X-Forwarded-For": f"203.0.113.{i + 10}"},
            json={"concept": f"Intento {i}", "total_cents": 100, "split_count": 1},
        )
        codes.append(r.status_code)
    assert codes[-1] == 429

    # Login devuelve siempre 401 uniforme (sin enumerar usuarios con 423) y reinicia contador al vencer bloqueo
    normal_rl = base_settings.model_copy(update={"rate_limit_per_minute": 60})
    app.dependency_overrides[get_settings] = lambda: normal_rl
    rate_limiter.reset()

    for _ in range(6):
        resp = client.post(
            "/api/auth/login",
            headers=csrf,
            json={"username": "admin", "password": "clave_incorrecta"},
        )
        assert resp.status_code == 401

    # Simular que pasaron 16 minutos para verificar que el bloqueo se limpia y no re-bloquea al primer fallo
    with Session(engine) as sess:
        admin_row = sess.exec(select(AdminUser).where(AdminUser.username == "admin")).first()
        assert admin_row.locked_until is not None
        admin_row.locked_until = datetime.now(timezone.utc) - timedelta(minutes=1)
        sess.add(admin_row)
        sess.commit()

    # Un error aislado tras expirar bloqueo deja failed_attempts en 1 (no vuelve a bloquear inmediatamente)
    client.post(
        "/api/auth/login",
        headers=csrf,
        json={"username": "admin", "password": "clave_incorrecta"},
    )
    ok_login = client.post(
        "/api/auth/login",
        headers=csrf,
        json={"username": "admin", "password": TEST_ADMIN_PASS},
    )
    assert ok_login.status_code == 200


def test_push_failure_keeps_qr_order_alive_with_warning(test_env):
    client, calls, base_settings, _ = test_env

    async def push_failing_handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/codi/qr":
            calls["qr"] += 1
            qr_id = f"IDCWARN{calls['qr']:04d}"
            return httpx.Response(
                201,
                json={"id": qr_id, "qrString": json.dumps({"TYP": 1, "v": "01", "IDC": qr_id})},
            )
        if request.method == "POST" and request.url.path == "/codi/pn":
            return httpx.Response(
                400,
                json={"error": {"message": "Phone not enrolled in CoDi", "type": "BAD_REQUEST"}},
            )
        return httpx.Response(404, json={"error": {"message": "Not found", "type": "NOT_FOUND"}})

    app.dependency_overrides[get_pey_client] = lambda: PeyClient(
        settings=base_settings,
        transport=httpx.MockTransport(push_failing_handler),
    )

    csrf = obtain_csrf_headers(client)
    res = client.post(
        "/api/orders",
        headers=csrf,
        json={
            "concept": "Cafe con push fallido",
            "total_cents": 150,
            "split_count": 1,
            "phone_number": "5512345678",
        },
    )
    assert res.status_code == 201
    body = res.json()
    assert body["status"] == "PENDING"
    assert body["payments"][0]["status"] == "PENDING"
    assert body["payments"][0]["pey_charge_id"].startswith("IDCWARN")
    assert body["payments"][0]["qr_payload"]
    assert len(body["push_warnings"]) == 1
    assert "QR CoDi" in body["push_warnings"][0]


def test_railway_healthcheck_host_allowed_only_on_health_endpoint(test_env):
    client, _, base_settings, _ = test_env
    prod_settings = base_settings.model_copy(
        update={
            "environment": "production",
            "force_https": True,
            "trusted_proxy_hops": 1,
            "public_base_url": "https://cajaviva.up.railway.app",
            "cors_origins": "https://cajaviva.up.railway.app",
        }
    )
    app.dependency_overrides[get_settings] = lambda: prod_settings

    # El healthcheck interno de Railway consulta /api/health en HTTP con Host: healthcheck.railway.app
    health_resp = client.get("/api/health", headers={"Host": "healthcheck.railway.app"})
    assert health_resp.status_code == 200
    assert health_resp.json()["status"] == "ok"

    # En cualquier otra ruta, ese Host sigue bloqueado por seguridad
    blocked_resp = client.get("/caja", headers={"Host": "healthcheck.railway.app"})
    assert blocked_resp.status_code == 400


def test_no_api_keys_or_local_db_contamination():
    repo_root = Path(__file__).resolve().parents[2]
    assert not (repo_root / "backend" / "cajaviva.db").exists()
    assert not (repo_root / "cajaviva.db").exists()

    frontend_root = repo_root / "frontend"
    targets = [frontend_root / "src"]
    if (frontend_root / "dist").exists():
        targets.append(frontend_root / "dist")

    forbidden = ("sk_live_", "whsec_", "PEY_WEBHOOK_SECRET", "pbkdf2_sha256$")
    for folder in targets:
        for file_path in folder.rglob("*"):
            if file_path.is_file() and file_path.suffix in (".js", ".jsx", ".html", ".json"):
                content = file_path.read_text(encoding="utf-8", errors="ignore")
                for marker in forbidden:
                    assert marker not in content, f"Secreto encontrado en {file_path}: {marker}"
