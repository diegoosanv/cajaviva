import re
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlmodel import Session, select

from .config import Settings, get_settings
from .database import get_session
from .models import Order, WebhookLog
from .rate_limit import rate_limiter
from .schemas import VerifyReceiptResponse, ensure_utc
from .security import (
    create_signed_verify_params,
    get_active_admin_session,
    record_security_event,
    verify_signed_link,
)
from .services import refresh_expiration_if_needed


router = APIRouter(tags=["verificacion"])
FOLIO_RE = re.compile(r"^CV-[A-Z0-9]{6,10}$")


def _build_verification(
    folio: str,
    exp: Optional[int],
    sig: Optional[str],
    request: Request,
    session: Session,
    settings: Settings,
) -> VerifyReceiptResponse:
    rate_limiter.check(request, bucket="verify")

    normalized = folio.strip().upper()
    if not FOLIO_RE.match(normalized):
        raise HTTPException(status_code=400, detail="Formato de folio no valido.")

    admin_active = get_active_admin_session(request, session) is not None
    if not admin_active:
        valid_link, reason = verify_signed_link(normalized, exp, sig, settings)
        if not valid_link:
            is_expired = "caduco" in reason.lower()
            if not is_expired:
                record_security_event(
                    "enlace_verificacion_invalido",
                    f"Intento de verificar folio {normalized} sin firma valida ({reason})",
                    severity="WARN",
                    request=request,
                    session=session,
                )
            raise HTTPException(status_code=410 if is_expired else 403, detail=reason)
        effective_exp = int(exp)
    else:
        effective_exp = int(exp) if exp is not None else create_signed_verify_params(normalized, settings)[0]

    order = session.exec(select(Order).where(Order.folio == normalized)).first()
    if not order:
        raise HTTPException(
            status_code=404,
            detail="No existe ningun comprobante registrado con este folio en CajaViva.",
        )

    refresh_expiration_if_needed(session, order)
    payments = sorted(order.payments, key=lambda p: p.part_number)
    paid_cents = sum(p.amount_cents for p in payments if p.status == "PAID")

    paid_txns = [p.external_folio for p in payments if p.status == "PAID" and p.external_folio]
    webhook_verified = False
    if paid_txns:
        signed_logs = session.exec(
            select(WebhookLog).where(
                WebhookLog.transaction_id.in_(paid_txns),
                WebhookLog.signature_valid == True,  # noqa: E712
            )
        ).all()
        webhook_verified = len(signed_logs) > 0

    parts_detail = []
    for p in payments:
        paid_iso = ensure_utc(p.paid_at).isoformat() if p.paid_at else None
        parts_detail.append(
            {
                "part_number": p.part_number,
                "label": p.label,
                "amount_cents": p.amount_cents,
                "status": p.status,
                "num_ref": p.num_ref,
                "pey_charge_id": p.pey_charge_id,
                "external_folio": p.external_folio,
                "tracking_key": p.tracking_key,
                "payer_bank_code": p.payer_bank_code,
                "masked_clabe": p.masked_clabe,
                "paid_at": paid_iso,
            }
        )

    created_iso = ensure_utc(order.created_at).isoformat()
    order_paid_iso = ensure_utc(order.paid_at).isoformat() if order.paid_at else None
    link_expires_iso = datetime.fromtimestamp(effective_exp, tz=timezone.utc).isoformat()

    return VerifyReceiptResponse(
        verified=(order.status == "PAID"),
        folio=order.folio,
        concept=order.concept,
        total_cents=order.total_cents,
        paid_cents=paid_cents,
        split_count=order.split_count,
        status=order.status,
        webhook_verified=webhook_verified,
        link_expires_at=link_expires_iso,
        created_at=created_iso,
        paid_at=order_paid_iso,
        payments=parts_detail,
    )


@router.get("/api/verify/{folio}", response_model=VerifyReceiptResponse)
def verify_receipt_api(
    folio: str,
    request: Request,
    exp: Optional[int] = Query(default=None),
    sig: Optional[str] = Query(default=None),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    return _build_verification(folio, exp, sig, request, session, settings)


@router.get("/verify/{folio}", response_model=VerifyReceiptResponse)
def verify_receipt_public(
    folio: str,
    request: Request,
    exp: Optional[int] = Query(default=None),
    sig: Optional[str] = Query(default=None),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    return _build_verification(folio, exp, sig, request, session, settings)
