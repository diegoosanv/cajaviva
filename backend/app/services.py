import json
import secrets
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Optional
from uuid import UUID
from sqlmodel import Session, select

from .config import Settings, get_settings
from .models import Order, Payment, WebhookLog, utc_now
from .schemas import (
    OrderResponse,
    PaymentResponse,
    PublicPaymentPayView,
    WebhookLogResponse,
    ensure_utc,
)
from .security import build_signed_verify_path
from .sse import sse_broker


SENSITIVE_KEYS = {"authorization", "api_key", "apikey", "secret", "webhook_secret", "token"}


def generate_folio() -> str:
    alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
    suffix = "".join(secrets.choice(alphabet) for _ in range(6))
    return f"CV-{suffix}"


def generate_num_ref() -> str:
    return str(secrets.randbelow(9_000_000) + 1_000_000)


def mask_clabe(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    digits = "".join(ch for ch in str(value) if ch.isdigit())
    if len(digits) < 4:
        return "****"
    return "*" * max(4, len(digits) - 4) + digits[-4:]


def mask_phone(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    digits = "".join(ch for ch in str(value) if ch.isdigit())
    if len(digits) < 4:
        return "****"
    return "*" * max(4, len(digits) - 4) + digits[-4:]


def append_push_txn_id(payment: Payment, txn_id: Optional[str]) -> None:
    if not txn_id:
        return
    clean = txn_id.strip()[:64]
    if not clean:
        return
    payment.pey_push_txn_id = clean
    existing = [item for item in (payment.pey_push_history or "").split(",") if item]
    if clean not in existing:
        existing.append(clean)
    payment.pey_push_history = ",".join(existing)[-512:]


def get_all_push_txn_ids(payment: Payment) -> list[str]:
    ids: list[str] = []
    for item in (payment.pey_push_history or "").split(","):
        if item and item not in ids:
            ids.append(item)
    if payment.pey_push_txn_id and payment.pey_push_txn_id not in ids:
        ids.append(payment.pey_push_txn_id)
    return ids


def sanitize_webhook_data(obj: Any) -> Any:
    """Enmascara CLABEs, telefonos y cualquier campo sensible antes de guardar o transmitir."""
    if isinstance(obj, Decimal):
        if obj == obj.to_integral_value():
            return int(obj)
        return str(obj)
    if isinstance(obj, dict):
        cleaned: dict[str, Any] = {}
        for key, val in obj.items():
            lower = str(key).lower()
            if lower in SENSITIVE_KEYS:
                cleaned[key] = "[OCULTO]"
            elif lower == "clabe" and val is not None:
                cleaned[key] = mask_clabe(str(val))
            elif lower in ("phonenumber", "phone_number", "phone", "celular") and val is not None:
                cleaned[key] = mask_phone(str(val))
            else:
                cleaned[key] = sanitize_webhook_data(val)
        return cleaned
    if isinstance(obj, list):
        return [sanitize_webhook_data(item) for item in obj]
    return obj


def sanitize_payload_json(raw_text: str) -> str:
    try:
        parsed = json.loads(raw_text, parse_float=Decimal)
        sanitized = sanitize_webhook_data(parsed)
        compact = json.dumps(sanitized, ensure_ascii=False, separators=(",", ":"))
        return compact[:8000]
    except Exception:
        return json.dumps({"raw_truncado": raw_text[:240]}, ensure_ascii=False, separators=(",", ":"))


def refresh_expiration_if_needed(session: Session, order: Order) -> bool:
    """Actualiza el estado a EXPIRED si vencio el tiempo y no se liquido por completo."""
    if order.status in ("PAID", "EXPIRED", "FAILED"):
        return False

    now = utc_now()
    expires = ensure_utc(order.expires_at)
    if expires and now >= expires:
        changed = False
        for payment in order.payments:
            if payment.status == "PENDING":
                payment.status = "EXPIRED"
                session.add(payment)
                changed = True

        paid_parts = sum(1 for p in order.payments if p.status == "PAID")
        next_status = (
            "PAID" if (paid_parts == len(order.payments) and len(order.payments) > 0) else "EXPIRED"
        )
        if order.status != next_status:
            order.status = next_status
            session.add(order)
            changed = True

        if changed:
            session.commit()
            session.refresh(order)
        return changed
    return False


def build_order_response(
    order: Order,
    settings: Optional[Settings] = None,
    push_warnings: Optional[list[str]] = None,
) -> OrderResponse:
    cfg = settings or get_settings()
    payments_sorted = sorted(order.payments, key=lambda p: p.part_number)
    paid_cents = sum(p.amount_cents for p in payments_sorted if p.status == "PAID")
    return OrderResponse(
        id=order.id,
        folio=order.folio,
        concept=order.concept,
        total_cents=order.total_cents,
        paid_cents=paid_cents,
        split_count=order.split_count,
        status=order.status,
        idempotency_key=order.idempotency_key,
        verify_path=build_signed_verify_path(order.folio, settings=cfg),
        created_at=order.created_at,
        expires_at=order.expires_at,
        paid_at=order.paid_at,
        payments=[PaymentResponse.model_validate(p) for p in payments_sorted],
        push_warnings=list(push_warnings or []),
    )


def build_public_payment_view(
    payment: Payment,
    order: Order,
    settings: Optional[Settings] = None,
) -> PublicPaymentPayView:
    cfg = settings or get_settings()
    signed_verify = (
        build_signed_verify_path(order.folio, settings=cfg) if order.status == "PAID" else None
    )
    return PublicPaymentPayView(
        payment_id=payment.id,
        order_id=order.id,
        folio=order.folio,
        concept=order.concept,
        label=payment.label,
        part_number=payment.part_number,
        split_count=order.split_count,
        amount_cents=payment.amount_cents,
        num_ref=payment.num_ref,
        qr_payload=payment.qr_payload,
        status=payment.status,
        order_status=order.status,
        verify_path=signed_verify,
        expires_at=ensure_utc(order.expires_at).isoformat(),
        paid_at=ensure_utc(payment.paid_at).isoformat() if payment.paid_at else None,
        tracking_key=payment.tracking_key,
    )


def apply_payment_confirmation(
    session: Session,
    *,
    payment: Payment,
    transaction_id: str,
    date_paid_unix: Optional[int] = None,
    metadata: Optional[dict[str, Any]] = None,
) -> tuple[Order, bool, bool]:
    """
    Aplica la acreditacion de un pago de forma idempotente.
    Devuelve (order, newly_paid, is_duplicate_overpayment).
    """
    order = session.get(Order, payment.order_id)
    if not order:
        raise ValueError("Orden asociada no encontrada.")

    if payment.status == "PAID":
        if transaction_id and payment.external_folio and payment.external_folio != transaction_id:
            payment.duplicate_count += 1
            session.add(payment)
            session.commit()
            session.refresh(order)
            return order, False, True
        return order, False, False

    paid_dt = utc_now()
    if date_paid_unix:
        try:
            paid_dt = datetime.fromtimestamp(int(date_paid_unix), tz=timezone.utc)
        except (ValueError, OSError, OverflowError):
            paid_dt = utc_now()

    meta = metadata if isinstance(metadata, dict) else {}
    tracking_key = meta.get("trackingKey")
    bank_code = meta.get("bankCode")
    raw_clabe = meta.get("clabe")

    payment.status = "PAID"
    payment.external_folio = transaction_id or payment.external_folio
    if tracking_key:
        payment.tracking_key = str(tracking_key)[:64]
    if bank_code is not None:
        try:
            payment.payer_bank_code = int(bank_code)
        except (TypeError, ValueError):
            pass
    if raw_clabe:
        payment.masked_clabe = mask_clabe(str(raw_clabe))
    payment.paid_at = paid_dt
    session.add(payment)

    all_payments = list(
        session.exec(select(Payment).where(Payment.order_id == order.id)).all()
    )
    paid_count = sum(1 for item in all_payments if item.id == payment.id or item.status == "PAID")

    if paid_count >= len(all_payments):
        order.status = "PAID"
        order.paid_at = paid_dt
    elif paid_count > 0:
        order.status = "PARTIAL"

    session.add(order)
    session.commit()
    session.refresh(order)
    return order, True, False


async def broadcast_order_change(
    order: Order,
    *,
    event_name: str = "order_updated",
    extra: Optional[dict[str, Any]] = None,
    settings: Optional[Settings] = None,
) -> None:
    cfg = settings or get_settings()
    payload = build_order_response(order, settings=cfg).model_dump(mode="json")
    if extra:
        payload["meta"] = extra
    await sse_broker.publish_order_event(str(order.id), event_name, payload)
    await sse_broker.publish_monitor_event(event_name, payload)

    for part in order.payments:
        scoped = build_public_payment_view(part, order, settings=cfg).model_dump(mode="json")
        await sse_broker.publish_payment_event(str(part.id), "payment_updated", scoped)


def serialize_webhook_log(log: WebhookLog) -> dict[str, Any]:
    return WebhookLogResponse.model_validate(log).model_dump(mode="json")


def find_payment_for_webhook(session: Session, payload: dict[str, Any]) -> Optional[Payment]:
    codi_qr_id = payload.get("codiQrId")
    if codi_qr_id:
        found = session.exec(
            select(Payment).where(Payment.pey_charge_id == str(codi_qr_id))
        ).first()
        if found:
            return found

    txn_id = str(payload.get("transactionId") or "").strip()
    if txn_id:
        found = session.exec(
            select(Payment).where(Payment.pey_push_txn_id == txn_id)
        ).first()
        if found:
            return found

        history_candidates = session.exec(
            select(Payment).where(Payment.pey_push_history.contains(txn_id))
        ).all()
        for candidate in history_candidates:
            if txn_id in get_all_push_txn_ids(candidate):
                return candidate

    meta = payload.get("metadata")
    if isinstance(meta, dict):
        ext = meta.get("externalMetadata")
        if isinstance(ext, dict) and ext.get("payment_id"):
            try:
                pid = UUID(str(ext["payment_id"]))
                return session.get(Payment, pid)
            except ValueError:
                return None
    return None
