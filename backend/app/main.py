import csv
import io
import re
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, desc, select

from .auth_routes import router as auth_router
from .config import Settings, get_settings
from .database import engine, get_session, init_db
from .models import AdminUser, Order, Payment, WebhookLog, utc_now
from .pey_client import PeyAPIError, PeyClient, PeyConfigError, pesos_to_cents
from .rate_limit import rate_limiter
from .schemas import (
    DailyKPIResponse,
    OrderCreateRequest,
    OrderResponse,
    PublicPaymentPayView,
    SendPushRequest,
    ensure_utc,
)
from .security import (
    SecurityShieldMiddleware,
    ensure_admin_user_seeded,
    require_admin_session,
    require_pos_access_if_configured,
    verify_csrf_protection,
)
from .services import (
    append_push_txn_id,
    apply_payment_confirmation,
    broadcast_order_change,
    build_order_response,
    build_public_payment_view,
    generate_folio,
    generate_num_ref,
    get_all_push_txn_ids,
    mask_phone,
    refresh_expiration_if_needed,
)
from .sse import sse_broker
from .verify import router as verify_router
from .webhooks import router as webhooks_router


IDEM_HEADER_RE = re.compile(r"^[a-zA-Z0-9_.:-]{8,128}$")
CDMX_TZ = ZoneInfo("America/Mexico_City")
MAX_PUSH_SENDS_PER_PAYMENT = 3


@asynccontextmanager
async def lifespan(app_instance: FastAPI):
    # Respeta overrides de pruebas para no contaminar nunca la base SQLite local
    if get_session not in app_instance.dependency_overrides:
        init_db()
        cfg = get_settings()
        with Session(engine) as boot_session:
            ensure_admin_user_seeded(boot_session, cfg, allow_env_reset=True)
    yield


settings_boot = get_settings()

app = FastAPI(
    title="CajaViva API",
    description="Punto de cobro instantaneo sin comisiones para comercios en Mexico. Impulsado por CoDi via el API de pey.",
    version="1.2.0",
    lifespan=lifespan,
    docs_url=None if settings_boot.is_production else "/docs",
    redoc_url=None,
    openapi_url=None if settings_boot.is_production else "/openapi.json",
)

app.add_middleware(SecurityShieldMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings_boot.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "Idempotency-Key", "X-CSRF-Token"],
)

app.include_router(auth_router)
app.include_router(webhooks_router)
app.include_router(verify_router)


def get_pey_client(settings: Settings = Depends(get_settings)) -> PeyClient:
    return PeyClient(settings=settings)


def format_cents_mxn(cents: int) -> str:
    whole = cents // 100
    frac = cents % 100
    return f"{whole}.{frac:02d}"


def _build_part_concept(base_concept: str, index: int, total_parts: int) -> str:
    if total_parts <= 1:
        return base_concept[:40]
    suffix = f" ({index}/{total_parts})"
    allowed = 40 - len(suffix)
    return f"{base_concept[:allowed].rstrip()}{suffix}"


def _unique_folio(session: Session) -> str:
    for _ in range(10):
        candidate = generate_folio()
        exists = session.exec(select(Order).where(Order.folio == candidate)).first()
        if not exists:
            return candidate
    return f"CV-{uuid4().hex[:8].upper()}"


def _expire_overdue_orders_in_db(session: Session) -> None:
    now = utc_now()
    active_orders = session.exec(
        select(Order).where(Order.status.in_(("PENDING", "PARTIAL")), Order.expires_at <= now)
    ).all()
    for order in active_orders:
        refresh_expiration_if_needed(session, order)


@app.get("/api/health")
def health_check(settings: Settings = Depends(get_settings)):
    return {
        "status": "ok",
        "service": "CajaViva",
        "attribution": "Impulsado por CoDi via el API de pey",
        "pey_configured": settings.has_pey_credentials,
        "webhook_secret_configured": bool(settings.pey_webhook_secret.strip()),
        "https_enforced": settings.should_force_https,
    }


@app.get("/api/kpis", response_model=DailyKPIResponse)
def get_daily_kpis(
    _pos_guard: Optional[AdminUser] = Depends(require_pos_access_if_configured),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    _expire_overdue_orders_in_db(session)

    now_cdmx = datetime.now(CDMX_TZ)
    midnight_cdmx = datetime(now_cdmx.year, now_cdmx.month, now_cdmx.day, tzinfo=CDMX_TZ)
    day_start_utc = midnight_cdmx.astimezone(timezone.utc)

    paid_payments_today = session.exec(
        select(Payment).where(
            Payment.status == "PAID",
            Payment.paid_at != None,  # noqa: E711
            Payment.paid_at >= day_start_utc,
        )
    ).all()
    today_paid_cents = sum(p.amount_cents for p in paid_payments_today)

    paid_orders_today = session.exec(
        select(Order).where(
            Order.status == "PAID",
            Order.paid_at != None,  # noqa: E711
            Order.paid_at >= day_start_utc,
        )
    ).all()
    today_paid_count = len(paid_orders_today)

    pending_orders_today = session.exec(
        select(Order).where(
            Order.status.in_(("PENDING", "PARTIAL")),
            Order.created_at >= day_start_utc,
        )
    ).all()
    today_pending_count = len(pending_orders_today)

    expired_orders_today = session.exec(
        select(Order).where(
            Order.status == "EXPIRED",
            Order.created_at >= day_start_utc,
        )
    ).all()
    today_expired_count = len(expired_orders_today)

    commission_saved_cents = (today_paid_cents * 418 + 5000) // 10000

    verified_logs = session.exec(
        select(WebhookLog).where(
            WebhookLog.received_at >= day_start_utc,
            WebhookLog.signature_valid == True,  # noqa: E712
        )
    ).all()

    return DailyKPIResponse(
        today_paid_cents=today_paid_cents,
        today_paid_count=today_paid_count,
        today_pending_count=today_pending_count,
        today_expired_count=today_expired_count,
        commission_saved_cents=commission_saved_cents,
        webhooks_verified_count=len(verified_logs),
        pey_configured=settings.has_pey_credentials,
    )


@app.post("/api/orders", response_model=OrderResponse, status_code=201)
async def create_order(
    payload: OrderCreateRequest,
    request: Request,
    response: Response,
    idempotency_header: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    _csrf: None = Depends(verify_csrf_protection),
    _pos_guard: Optional[AdminUser] = Depends(require_pos_access_if_configured),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    pey_client: PeyClient = Depends(get_pey_client),
):
    idem_key = (idempotency_header or payload.idempotency_key or str(uuid4())).strip()
    if not IDEM_HEADER_RE.match(idem_key):
        raise HTTPException(status_code=400, detail="Formato de Idempotency-Key no permitido.")

    existing_order = session.exec(
        select(Order).where(Order.idempotency_key == idem_key)
    ).first()
    if existing_order and existing_order.status != "FAILED":
        refresh_expiration_if_needed(session, existing_order)
        response.status_code = 200
        return build_order_response(existing_order, settings=settings)

    rate_limiter.check(request, bucket="orders")

    if not settings.has_pey_credentials:
        raise HTTPException(
            status_code=503,
            detail="Falta configurar PEY_API_KEY en el archivo .env del servidor para generar cobros reales en pey.",
        )

    parts_plan: list[dict] = []
    if payload.split_parts is not None:
        for idx, part in enumerate(payload.split_parts, start=1):
            label = (part.label or "").strip() or (
                "Cobro unico" if payload.split_count == 1 else f"Persona {idx}"
            )
            parts_plan.append(
                {
                    "part_number": idx,
                    "label": label[:40],
                    "amount_cents": part.amount_cents,
                    "phone_number": part.phone_number,
                }
            )
    elif payload.split_count == 1:
        parts_plan.append(
            {
                "part_number": 1,
                "label": "Cobro unico",
                "amount_cents": payload.total_cents,
                "phone_number": payload.phone_number,
            }
        )
    else:
        base_share = payload.total_cents // payload.split_count
        remainder = payload.total_cents % payload.split_count
        for idx in range(1, payload.split_count + 1):
            cents = base_share + (1 if idx <= remainder else 0)
            parts_plan.append(
                {
                    "part_number": idx,
                    "label": f"Persona {idx}",
                    "amount_cents": cents,
                    "phone_number": None,
                }
            )

    now = utc_now()
    exp_seconds = (
        payload.expiration_seconds
        if payload.expiration_seconds is not None
        else settings.default_qr_expiration_seconds
    )
    expires_at = now + timedelta(seconds=exp_seconds if exp_seconds > 0 else 86400)

    # Reserva atomica de idempotencia antes de llamar a pey
    if existing_order and existing_order.status == "FAILED":
        if any(p.status == "PAID" for p in existing_order.payments):
            response.status_code = 200
            return build_order_response(existing_order, settings=settings)
        session.delete(existing_order)
        session.commit()

    order = Order(
        id=uuid4(),
        folio=_unique_folio(session),
        concept=payload.concept,
        total_cents=payload.total_cents,
        split_count=payload.split_count,
        status="PENDING",
        idempotency_key=idem_key,
        created_at=now,
        expires_at=expires_at,
    )
    payment_rows: list[tuple[Payment, Optional[str]]] = []
    for spec in parts_plan:
        pid = uuid4()
        p_row = Payment(
            id=pid,
            order_id=order.id,
            part_number=spec["part_number"],
            label=spec["label"],
            amount_cents=spec["amount_cents"],
            num_ref=generate_num_ref(),
            payment_url=f"{settings.normalized_public_url}/pay/{pid}",
            status="PENDING",
            created_at=now,
        )
        payment_rows.append((p_row, spec["phone_number"]))

    try:
        session.add(order)
        for p_row, _ in payment_rows:
            session.add(p_row)
        session.commit()
    except IntegrityError:
        session.rollback()
        winner = session.exec(select(Order).where(Order.idempotency_key == idem_key)).first()
        if winner:
            response.status_code = 200
            return build_order_response(winner, settings=settings)
        raise HTTPException(status_code=409, detail="Solicitud concurrente en proceso; reintenta.")

    created_upstream_count = 0
    push_warnings: list[str] = []
    try:
        for p_row, phone_number in payment_rows:
            part_concept = _build_part_concept(
                order.concept, p_row.part_number, order.split_count
            )
            meta = {
                "order_id": str(order.id),
                "payment_id": str(p_row.id),
                "folio": order.folio,
                "part_number": str(p_row.part_number),
            }

            qr_result = await pey_client.create_codi_qr(
                amount_cents=p_row.amount_cents,
                concept=part_concept,
                expiration_seconds=exp_seconds,
                num_ref=p_row.num_ref,
                metadata=meta,
            )
            p_row.pey_charge_id = qr_result["id"]
            p_row.qr_payload = qr_result["qrString"]
            created_upstream_count += 1
            session.add(p_row)
            session.commit()

            if phone_number:
                try:
                    push_result = await pey_client.send_codi_push(
                        amount_cents=p_row.amount_cents,
                        phone_number=phone_number,
                        concept=part_concept,
                        expiration_seconds=max(360, exp_seconds),
                        num_ref=p_row.num_ref,
                        metadata=meta,
                    )
                    append_push_txn_id(p_row, push_result.get("transactionId"))
                    p_row.pey_push_codi_id = push_result.get("codiId") or None
                    p_row.push_phone_masked = mask_phone(phone_number)
                    p_row.push_send_count = 1
                    session.add(p_row)
                    session.commit()
                except (PeyConfigError, PeyAPIError) as push_exc:
                    prefix = f"{p_row.label}: " if order.split_count > 1 else ""
                    push_warnings.append(
                        f"{prefix}El QR CoDi se genero correctamente, pero no se pudo enviar la notificacion Push ({push_exc}). Puedes mostrar el QR o reintentar el envio."
                    )

    except (PeyConfigError, PeyAPIError) as exc:
        if created_upstream_count == 0:
            # Ningun QR llego a crearse en pey: limpiar reserva para permitir reintento limpio
            session.refresh(order)
            session.delete(order)
            session.commit()
        else:
            # Al menos una parte ya creo QR en pey: conservar registro en BD marcando las faltantes como FAILED
            for p_row, _ in payment_rows:
                if not p_row.pey_charge_id:
                    p_row.status = "FAILED"
                    session.add(p_row)
            order.status = "FAILED"
            session.add(order)
            session.commit()

        if isinstance(exc, PeyConfigError):
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    session.refresh(order)
    await broadcast_order_change(order, event_name="order_created", settings=settings)
    return build_order_response(order, settings=settings, push_warnings=push_warnings)


def _query_filtered_orders(
    status: Optional[str],
    limit: int,
    session: Session,
    settings: Optional[Settings] = None,
) -> list[OrderResponse]:
    _expire_overdue_orders_in_db(session)

    stmt = select(Order)
    normalized_filter = (status or "").strip().upper()
    if normalized_filter and normalized_filter not in ("ALL", "TODOS"):
        if normalized_filter == "PENDING":
            stmt = stmt.where(Order.status.in_(("PENDING", "PARTIAL")))
        elif normalized_filter in ("PAID", "EXPIRED", "PARTIAL", "FAILED"):
            stmt = stmt.where(Order.status == normalized_filter)
        else:
            raise HTTPException(status_code=400, detail="Filtro de estado no valido.")
    else:
        stmt = stmt.where(Order.status != "FAILED")

    rows = list(session.exec(stmt.order_by(desc(Order.created_at)).limit(limit)).all())
    return [build_order_response(o, settings=settings) for o in rows]


@app.get("/api/orders", response_model=list[OrderResponse])
def list_orders(
    status: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    _pos_guard: Optional[AdminUser] = Depends(require_pos_access_if_configured),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    return _query_filtered_orders(status=status, limit=limit, session=session, settings=settings)


@app.get("/api/orders/export.csv")
def export_orders_csv(
    status: Optional[str] = Query(default=None),
    _admin: AdminUser = Depends(require_admin_session),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    orders = _query_filtered_orders(status=status, limit=200, session=session, settings=settings)
    buffer = io.StringIO()
    buffer.write("\ufeff")
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "Folio",
            "Concepto",
            "Estado Orden",
            "Parte",
            "Etiqueta",
            "Monto MXN",
            "Estado Parte",
            "Referencia CoDi",
            "ID QR pey",
            "ID Transaccion pey",
            "Clave Rastreo SPEI",
            "CLABE Pagador",
            "Creado UTC",
            "Liquidado UTC",
        ]
    )

    def _safe_csv_cell(val: str) -> str:
        text = str(val or "")
        if text and text[0] in ("=", "+", "-", "@"):
            return f"'{text}"
        return text

    for order in orders:
        for part in order.payments:
            writer.writerow(
                [
                    _safe_csv_cell(order.folio),
                    _safe_csv_cell(order.concept),
                    _safe_csv_cell(order.status),
                    f"{part.part_number}/{order.split_count}",
                    _safe_csv_cell(part.label),
                    format_cents_mxn(part.amount_cents),
                    _safe_csv_cell(part.status),
                    _safe_csv_cell(part.num_ref),
                    _safe_csv_cell(part.pey_charge_id or ""),
                    _safe_csv_cell(part.external_folio or ""),
                    _safe_csv_cell(part.tracking_key or ""),
                    _safe_csv_cell(part.masked_clabe or ""),
                    part.created_at.isoformat() if isinstance(part.created_at, datetime) else str(part.created_at),
                    part.paid_at.isoformat() if isinstance(part.paid_at, datetime) else (part.paid_at or ""),
                ]
            )

    csv_bytes = buffer.getvalue().encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="corte_cajaviva.csv"',
            "Cache-Control": "no-store",
        },
    )


@app.get("/api/orders/{order_id}", response_model=OrderResponse)
def get_order_detail(
    order_id: UUID,
    _pos_guard: Optional[AdminUser] = Depends(require_pos_access_if_configured),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    order = session.get(Order, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Orden de cobro no encontrada.")
    refresh_expiration_if_needed(session, order)
    return build_order_response(order, settings=settings)


@app.post("/api/orders/{order_id}/reconcile", response_model=OrderResponse)
async def reconcile_order_with_pey(
    order_id: UUID,
    request: Request,
    _csrf: None = Depends(verify_csrf_protection),
    _pos_guard: Optional[AdminUser] = Depends(require_pos_access_if_configured),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    pey_client: PeyClient = Depends(get_pey_client),
):
    order = session.get(Order, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Orden de cobro no encontrada.")

    if order.status == "PAID":
        return build_order_response(order, settings=settings)

    rate_limiter.check(request, bucket="reconcile")
    now = utc_now()
    any_newly_paid = False

    try:
        payments = list(session.exec(select(Payment).where(Payment.order_id == order.id)).all())
        for payment in payments:
            if payment.status == "PAID":
                continue

            last_check = ensure_utc(payment.last_reconciled_at)
            if last_check and (now - last_check).total_seconds() < 4:
                continue

            payment.last_reconciled_at = now
            session.add(payment)
            session.commit()

            paid_txn: Optional[dict] = None

            if payment.pey_charge_id:
                qr_txns = await pey_client.get_qr_transactions(payment.pey_charge_id)
                for item in qr_txns:
                    if str(item.get("status")).upper() == "PAID":
                        if pesos_to_cents(item.get("amount") or 0) >= payment.amount_cents:
                            paid_txn = item
                            break

            if not paid_txn:
                for push_id in get_all_push_txn_ids(payment):
                    push_item = await pey_client.get_transaction(push_id)
                    if push_item and str(push_item.get("status")).upper() == "PAID":
                        if pesos_to_cents(push_item.get("amount") or 0) >= payment.amount_cents:
                            paid_txn = push_item
                            break

            if paid_txn:
                txn_id = str(paid_txn.get("id") or paid_txn.get("transactionId") or "")
                date_paid = paid_txn.get("datePaid")
                date_paid_int = int(date_paid) if date_paid is not None else None
                meta = paid_txn.get("metadata") if isinstance(paid_txn.get("metadata"), dict) else {}
                order, newly_paid, _ = apply_payment_confirmation(
                    session,
                    payment=payment,
                    transaction_id=txn_id,
                    date_paid_unix=date_paid_int,
                    metadata=meta,
                )
                if newly_paid:
                    any_newly_paid = True
    except PeyConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except PeyAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    session.refresh(order)
    refresh_expiration_if_needed(session, order)

    if any_newly_paid:
        await broadcast_order_change(
            order,
            event_name="payment_confirmed",
            extra={"source": "reconciliacion_activa"},
            settings=settings,
        )

    return build_order_response(order, settings=settings)


@app.post("/api/payments/{payment_id}/push", response_model=OrderResponse)
async def send_push_for_existing_payment(
    payment_id: UUID,
    payload: SendPushRequest,
    request: Request,
    _csrf: None = Depends(verify_csrf_protection),
    _pos_guard: Optional[AdminUser] = Depends(require_pos_access_if_configured),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    pey_client: PeyClient = Depends(get_pey_client),
):
    payment = session.get(Payment, payment_id)
    if not payment:
        raise HTTPException(status_code=404, detail="Cobro individual no encontrado.")

    order = session.get(Order, payment.order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Orden asociada no encontrada.")

    refresh_expiration_if_needed(session, order)
    if payment.status == "PAID":
        raise HTTPException(status_code=400, detail="Este cobro ya fue liquidado.")
    if payment.status in ("EXPIRED", "FAILED") or order.status in ("EXPIRED", "FAILED"):
        raise HTTPException(status_code=400, detail="Este cobro ya no esta vigente; genera uno nuevo.")
    if payment.push_send_count >= MAX_PUSH_SENDS_PER_PAYMENT:
        raise HTTPException(
            status_code=429,
            detail="Se alcanzo el maximo de 3 notificaciones push permitidas para este cobro.",
        )

    rate_limiter.check(request, bucket="push")

    remaining = 360
    expires = ensure_utc(order.expires_at)
    if expires:
        remaining = max(360, int((expires - utc_now()).total_seconds()))

    part_concept = _build_part_concept(order.concept, payment.part_number, order.split_count)
    meta = {
        "order_id": str(order.id),
        "payment_id": str(payment.id),
        "folio": order.folio,
        "part_number": str(payment.part_number),
    }

    try:
        push_res = await pey_client.send_codi_push(
            amount_cents=payment.amount_cents,
            phone_number=payload.phone_number,
            concept=part_concept,
            expiration_seconds=remaining,
            num_ref=payment.num_ref,
            metadata=meta,
        )
    except PeyConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except PeyAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    append_push_txn_id(payment, push_res.get("transactionId"))
    payment.pey_push_codi_id = push_res.get("codiId") or payment.pey_push_codi_id
    payment.push_phone_masked = mask_phone(payload.phone_number)
    payment.push_send_count += 1
    session.add(payment)
    session.commit()
    session.refresh(order)

    await broadcast_order_change(order, event_name="order_updated", settings=settings)
    return build_order_response(order, settings=settings)


@app.get("/api/pay/{payment_id}", response_model=PublicPaymentPayView)
def get_public_payment_view(
    payment_id: UUID,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    payment = session.get(Payment, payment_id)
    if not payment:
        raise HTTPException(status_code=404, detail="Enlace de cobro no encontrado.")

    order = session.get(Order, payment.order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Orden no encontrada.")

    refresh_expiration_if_needed(session, order)
    session.refresh(payment)
    return build_public_payment_view(payment, order, settings=settings)


@app.get("/api/pay/{payment_id}/events")
async def stream_public_payment_events(
    payment_id: UUID,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    payment = session.get(Payment, payment_id)
    if not payment:
        raise HTTPException(status_code=404, detail="Enlace de cobro no encontrado.")

    order = session.get(Order, payment.order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Orden no encontrada.")

    refresh_expiration_if_needed(session, order)
    session.refresh(payment)
    initial_data = build_public_payment_view(payment, order, settings=settings).model_dump(mode="json")

    return StreamingResponse(
        sse_broker.stream_payment(str(payment_id), initial_data),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/events/{order_id}")
async def stream_order_events(
    order_id: UUID,
    _pos_guard: Optional[AdminUser] = Depends(require_pos_access_if_configured),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    order = session.get(Order, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Orden no encontrada.")

    refresh_expiration_if_needed(session, order)
    initial_data = build_order_response(order, settings=settings).model_dump(mode="json")

    return StreamingResponse(
        sse_broker.stream_order(str(order_id), initial_data),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if FRONTEND_DIST.exists():
    dist_resolved = FRONTEND_DIST.resolve()
    assets_dir = dist_resolved / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        normalized = full_path.strip("/")
        if (
            normalized == "api"
            or normalized.startswith("api/")
            or normalized == "webhooks"
            or normalized.startswith("webhooks/")
            or normalized == "verify"
            or normalized.startswith("verify/")
        ):
            raise HTTPException(status_code=404, detail="Ruta de API no encontrada.")

        candidate = (dist_resolved / full_path).resolve()
        if full_path and candidate.is_relative_to(dist_resolved) and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(dist_resolved / "index.html"))
