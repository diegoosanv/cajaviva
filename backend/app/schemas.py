import re
from datetime import datetime, timezone
from typing import Optional
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_serializer, field_validator, model_validator

from .security import sanitize_text_input


PHONE_RE = re.compile(r"^[0-9]{10}$")
USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.-]{3,32}$")
MAX_AMOUNT_CENTS = 100_000_000  # $1,000,000.00 MXN limite maximo en pey


def ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class SplitPartInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: Optional[str] = Field(default=None, max_length=40)
    amount_cents: int = Field(..., ge=1, le=MAX_AMOUNT_CENTS)
    phone_number: Optional[str] = Field(default=None)

    @field_validator("label")
    @classmethod
    def clean_label(cls, value: Optional[str]) -> Optional[str]:
        if value is None or not value.strip():
            return None
        return sanitize_text_input(value, field_label="La etiqueta", max_len=40)

    @field_validator("amount_cents")
    @classmethod
    def check_strict_int(cls, value: int) -> int:
        if isinstance(value, bool):
            raise ValueError("El monto en centavos debe ser un entero valido.")
        return value

    @field_validator("phone_number")
    @classmethod
    def validate_phone(cls, value: Optional[str]) -> Optional[str]:
        if value is None or value.strip() == "":
            return None
        cleaned = re.sub(r"\s+", "", value)
        if not PHONE_RE.match(cleaned):
            raise ValueError("El numero celular debe tener exactamente 10 digitos numericos.")
        return cleaned


class OrderCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    concept: str = Field(default="Cobro en mostrador", min_length=1, max_length=40)
    total_cents: int = Field(..., ge=1, le=MAX_AMOUNT_CENTS)
    split_count: int = Field(default=1, ge=1, le=12)
    split_parts: Optional[list[SplitPartInput]] = Field(default=None)
    expiration_seconds: Optional[int] = Field(default=None, ge=360, le=86400)
    phone_number: Optional[str] = Field(default=None)
    idempotency_key: Optional[str] = Field(default=None, min_length=8, max_length=128)

    @field_validator("concept")
    @classmethod
    def clean_concept(cls, value: str) -> str:
        return sanitize_text_input(value, field_label="El concepto", max_len=40)

    @field_validator("total_cents")
    @classmethod
    def check_strict_int(cls, value: int) -> int:
        if isinstance(value, bool):
            raise ValueError("El monto en centavos debe ser un entero valido.")
        return value

    @field_validator("idempotency_key")
    @classmethod
    def clean_idempotency(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not re.match(r"^[a-zA-Z0-9_.:-]{8,128}$", cleaned):
            raise ValueError("Formato de Idempotency-Key no permitido.")
        return cleaned

    @field_validator("phone_number")
    @classmethod
    def validate_phone(cls, value: Optional[str]) -> Optional[str]:
        if value is None or value.strip() == "":
            return None
        cleaned = re.sub(r"\s+", "", value)
        if not PHONE_RE.match(cleaned):
            raise ValueError("El numero celular debe tener exactamente 10 digitos numericos.")
        return cleaned

    @model_validator(mode="after")
    def validate_split_consistency(self) -> "OrderCreateRequest":
        if self.split_parts is not None:
            if len(self.split_parts) != self.split_count:
                raise ValueError("La cantidad de partes personalizadas debe coincidir con split_count.")
            parts_sum = sum(part.amount_cents for part in self.split_parts)
            if parts_sum != self.total_cents:
                raise ValueError(
                    f"La suma de las partes ({parts_sum} centavos) no coincide con el total ({self.total_cents} centavos)."
                )
        elif self.split_count > 1:
            if self.total_cents // self.split_count < 1:
                raise ValueError("Cada parte dividida debe ser de al menos $0.01 MXN (1 centavo).")
        return self


class SendPushRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phone_number: str = Field(...)

    @field_validator("phone_number")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        cleaned = re.sub(r"\s+", "", value)
        if not PHONE_RE.match(cleaned):
            raise ValueError("El numero celular debe tener exactamente 10 digitos numericos.")
        return cleaned


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(..., min_length=3, max_length=32)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        cleaned = value.strip()
        if not USERNAME_RE.match(cleaned):
            raise ValueError("Formato de usuario no valido.")
        return cleaned


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=10, max_length=128)


class AuthSessionResponse(BaseModel):
    authenticated: bool
    username: Optional[str] = None
    csrf_token: str
    require_auth_for_pos: bool
    admin_configured: bool


class SecurityEventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    event_category: str
    severity: str
    client_ip: str
    path: str
    detail: str
    created_at: datetime

    @field_serializer("created_at")
    def serialize_dt(self, dt: datetime) -> str:
        return ensure_utc(dt).isoformat()


class PaymentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    order_id: UUID
    part_number: int
    label: str
    amount_cents: int
    num_ref: str
    pey_charge_id: Optional[str]
    pey_push_txn_id: Optional[str]
    pey_push_codi_id: Optional[str]
    push_phone_masked: Optional[str]
    qr_payload: str
    payment_url: str
    status: str
    external_folio: Optional[str]
    tracking_key: Optional[str]
    payer_bank_code: Optional[int]
    masked_clabe: Optional[str]
    duplicate_count: int
    created_at: datetime
    paid_at: Optional[datetime]

    @field_serializer("created_at", "paid_at")
    def serialize_dt(self, dt: Optional[datetime]) -> Optional[str]:
        normalized = ensure_utc(dt)
        return normalized.isoformat() if normalized else None


class OrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    folio: str
    concept: str
    total_cents: int
    paid_cents: int = 0
    split_count: int
    status: str
    idempotency_key: str
    verify_path: str = ""
    created_at: datetime
    expires_at: datetime
    paid_at: Optional[datetime]
    payments: list[PaymentResponse] = Field(default_factory=list)
    push_warnings: list[str] = Field(default_factory=list)

    @field_serializer("created_at", "expires_at", "paid_at")
    def serialize_dt(self, dt: Optional[datetime]) -> Optional[str]:
        normalized = ensure_utc(dt)
        return normalized.isoformat() if normalized else None


class PublicPaymentPayView(BaseModel):
    payment_id: UUID
    order_id: UUID
    folio: str
    concept: str
    label: str
    part_number: int
    split_count: int
    amount_cents: int
    num_ref: str
    qr_payload: str
    status: str
    order_status: str
    verify_path: Optional[str] = None
    expires_at: str
    paid_at: Optional[str]
    tracking_key: Optional[str]


class VerifyReceiptResponse(BaseModel):
    verified: bool
    folio: str
    concept: str
    total_cents: int
    paid_cents: int
    split_count: int
    status: str
    webhook_verified: bool
    link_expires_at: str
    created_at: str
    paid_at: Optional[str]
    payments: list[dict]


class WebhookLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    event_id: Optional[str]
    event_type: str
    pey_charge_id: Optional[str]
    transaction_id: Optional[str]
    signature_valid: bool
    is_duplicate_payment: bool
    http_status_returned: int
    processing_ms: int
    payload_json: str
    received_at: datetime

    @field_serializer("received_at")
    def serialize_dt(self, dt: datetime) -> str:
        return ensure_utc(dt).isoformat()


class DailyKPIResponse(BaseModel):
    today_paid_cents: int
    today_paid_count: int
    today_pending_count: int
    today_expired_count: int
    commission_saved_cents: int
    webhooks_verified_count: int
    pey_configured: bool
