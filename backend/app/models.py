from datetime import datetime, timezone
from typing import Optional
from uuid import UUID, uuid4
from sqlmodel import Field, Relationship, SQLModel


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Order(SQLModel, table=True):
    __tablename__ = "orders"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    folio: str = Field(index=True, unique=True, max_length=20)
    concept: str = Field(max_length=40)
    total_cents: int = Field(gt=0)
    split_count: int = Field(default=1, ge=1, le=12)
    status: str = Field(default="PENDING", index=True, max_length=16)
    idempotency_key: str = Field(index=True, unique=True, max_length=128)
    created_at: datetime = Field(default_factory=utc_now, index=True)
    expires_at: datetime
    paid_at: Optional[datetime] = Field(default=None)

    payments: list["Payment"] = Relationship(
        back_populates="order",
        sa_relationship_kwargs={"cascade": "all, delete-orphan", "order_by": "Payment.part_number"},
    )


class Payment(SQLModel, table=True):
    __tablename__ = "payments"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    order_id: UUID = Field(foreign_key="orders.id", index=True)
    part_number: int = Field(default=1, ge=1, le=12)
    label: str = Field(default="Cobro unico", max_length=40)
    amount_cents: int = Field(gt=0)
    num_ref: str = Field(max_length=7)

    pey_charge_id: Optional[str] = Field(default=None, index=True, unique=True, max_length=64)
    pey_push_txn_id: Optional[str] = Field(default=None, index=True, max_length=64)
    pey_push_history: str = Field(default="", max_length=512)
    pey_push_codi_id: Optional[str] = Field(default=None, max_length=64)
    push_phone_masked: Optional[str] = Field(default=None, max_length=20)
    push_send_count: int = Field(default=0, ge=0)

    qr_payload: str = Field(default="")
    payment_url: str = Field(default="")
    status: str = Field(default="PENDING", index=True, max_length=16)

    external_folio: Optional[str] = Field(default=None, index=True, max_length=64)
    tracking_key: Optional[str] = Field(default=None, max_length=64)
    payer_bank_code: Optional[int] = Field(default=None)
    masked_clabe: Optional[str] = Field(default=None, max_length=24)
    duplicate_count: int = Field(default=0, ge=0)

    last_reconciled_at: Optional[datetime] = Field(default=None)
    created_at: datetime = Field(default_factory=utc_now)
    paid_at: Optional[datetime] = Field(default=None)

    order: Optional[Order] = Relationship(back_populates="payments")


class WebhookLog(SQLModel, table=True):
    __tablename__ = "webhook_logs"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    event_id: Optional[str] = Field(default=None, index=True, unique=True, max_length=128)
    event_type: str = Field(default="desconocido", max_length=64)
    pey_charge_id: Optional[str] = Field(default=None, index=True, max_length=64)
    transaction_id: Optional[str] = Field(default=None, index=True, max_length=64)
    signature_valid: bool = Field(default=False)
    is_duplicate_payment: bool = Field(default=False)
    http_status_returned: int = Field(default=200)
    processing_ms: int = Field(default=0)
    payload_json: str = Field(default="{}")
    received_at: datetime = Field(default_factory=utc_now, index=True)


class AdminUser(SQLModel, table=True):
    __tablename__ = "admin_users"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    username: str = Field(index=True, unique=True, max_length=32)
    password_hash: str = Field(max_length=256)
    failed_attempts: int = Field(default=0, ge=0)
    locked_until: Optional[datetime] = Field(default=None)
    created_at: datetime = Field(default_factory=utc_now)
    updated_at: datetime = Field(default_factory=utc_now)


class AdminSession(SQLModel, table=True):
    __tablename__ = "admin_sessions"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: UUID = Field(foreign_key="admin_users.id", index=True)
    token_sha256: str = Field(index=True, unique=True, max_length=64)
    csrf_token: str = Field(max_length=64)
    client_ip: str = Field(default="", max_length=64)
    user_agent: str = Field(default="", max_length=160)
    created_at: datetime = Field(default_factory=utc_now)
    expires_at: datetime = Field(index=True)
    revoked: bool = Field(default=False, index=True)


class SecurityEvent(SQLModel, table=True):
    __tablename__ = "security_events"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    event_category: str = Field(index=True, max_length=48)
    severity: str = Field(default="WARN", index=True, max_length=16)
    client_ip: str = Field(default="", max_length=64)
    path: str = Field(default="", max_length=160)
    detail: str = Field(default="", max_length=400)
    created_at: datetime = Field(default_factory=utc_now, index=True)
