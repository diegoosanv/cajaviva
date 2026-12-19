import re
import secrets
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"
_EPHEMERAL_DEV_SECRET = secrets.token_hex(32)


class Settings(BaseSettings):
    environment: str = "development"  # development | production | test
    force_https: bool = False
    database_require_ssl: bool = False
    trusted_proxy_hops: int = 0

    pey_api_key: str = ""
    pey_webhook_secret: str = ""
    pey_api_base_url: str = "https://api.pey.mx"
    pey_bank_account_id: str = ""

    database_url: str = "sqlite:///./cajaviva.db"
    public_base_url: str = "http://localhost:5173"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,http://localhost:8000,http://127.0.0.1:8000"

    session_secret: str = ""
    admin_username: str = "admin"
    admin_password_hash: str = ""
    admin_force_reset_from_env: bool = False
    require_auth_for_pos: bool = False
    session_ttl_seconds: int = 28800
    verify_link_ttl_seconds: int = 86400

    rate_limit_per_minute: int = 20
    default_qr_expiration_seconds: int = 600
    max_request_bytes: int = 65536

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_ENV), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @model_validator(mode="after")
    def validate_environment_variables(self) -> "Settings":
        env_norm = self.environment.strip().lower()
        if env_norm not in ("development", "production", "test"):
            raise ValueError("ENVIRONMENT debe ser development, production o test.")
        self.environment = env_norm

        if self.trusted_proxy_hops < 0 or self.trusted_proxy_hops > 5:
            raise ValueError("TRUSTED_PROXY_HOPS debe estar entre 0 y 5.")

        if not self.pey_api_base_url.strip().startswith("https://"):
            raise ValueError("PEY_API_BASE_URL debe utilizar https:// obligatoriamente.")

        if self.default_qr_expiration_seconds != 0 and self.default_qr_expiration_seconds < 360:
            raise ValueError("DEFAULT_QR_EXPIRATION_SECONDS debe ser al menos 360 segundos.")

        if self.max_request_bytes < 4096 or self.max_request_bytes > 1_048_576:
            raise ValueError("MAX_REQUEST_BYTES fuera de rango seguro (4 KB a 1 MB).")

        if self.verify_link_ttl_seconds < 60:
            raise ValueError("VERIFY_LINK_TTL_SECONDS debe ser de al menos 60 segundos.")

        if not re.match(r"^[a-zA-Z0-9_.-]{3,32}$", self.admin_username.strip()):
            raise ValueError("ADMIN_USERNAME contiene caracteres no permitidos.")

        if self.is_production:
            if len(self.session_secret.strip()) < 32:
                raise ValueError(
                    "En produccion SESSION_SECRET es obligatorio y debe tener al menos 32 caracteres."
                )
            if not self.public_base_url.strip().startswith("https://"):
                raise ValueError("En produccion PUBLIC_BASE_URL debe iniciar con https://.")
            if "*" in self.cors_origins:
                raise ValueError("En produccion CORS_ORIGINS no puede contener comodin '*'.")
        return self

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def should_force_https(self) -> bool:
        return self.force_https or self.is_production

    @property
    def effective_session_secret(self) -> str:
        cleaned = self.session_secret.strip()
        return cleaned if len(cleaned) >= 32 else _EPHEMERAL_DEV_SECRET

    @property
    def normalized_public_url(self) -> str:
        return self.public_base_url.strip().rstrip("/")

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [
            item.strip().rstrip("/")
            for item in self.cors_origins.split(",")
            if item.strip() and item.strip() != "*"
        ]
        if self.normalized_public_url and self.normalized_public_url not in origins:
            origins.append(self.normalized_public_url)
        return origins

    @property
    def allowed_hosts(self) -> set[str]:
        hosts: set[str] = set()
        for url in [self.normalized_public_url, *self.cors_origin_list]:
            parsed = urlsplit(url)
            if parsed.hostname:
                hosts.add(parsed.hostname.lower())
        if not self.is_production:
            hosts.update({"localhost", "127.0.0.1", "testserver"})
        return hosts

    @property
    def has_pey_credentials(self) -> bool:
        return bool(self.pey_api_key.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
