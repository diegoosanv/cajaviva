import os
from collections.abc import Generator
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from sqlalchemy import event
from sqlmodel import Session, SQLModel, create_engine

from .config import get_settings


def normalize_database_url(raw_url: str, require_ssl: bool = False, prefer_ssl: bool = False) -> str:
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg://", 1)
    elif url.startswith("postgresql://") and "+psycopg" not in url:
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)

    if (require_ssl or prefer_ssl) and url.startswith("postgresql"):
        parts = urlsplit(url)
        query = dict(parse_qsl(parts.query))
        query.setdefault("sslmode", "require" if require_ssl else "prefer")
        url = urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))
    return url


def _restrict_sqlite_permissions(sqlite_url: str) -> None:
    if not sqlite_url.startswith("sqlite:///") or sqlite_url == "sqlite://":
        return
    raw_path = sqlite_url.replace("sqlite:///", "", 1)
    if not raw_path or raw_path == ":memory:":
        return
    db_file = Path(raw_path)
    if db_file.exists():
        try:
            os.chmod(db_file, 0o600)
        except OSError:
            pass


settings = get_settings()
db_url = normalize_database_url(
    settings.database_url,
    require_ssl=settings.database_require_ssl,
    prefer_ssl=settings.is_production,
)

is_sqlite = db_url.startswith("sqlite")
connect_args = {"check_same_thread": False} if is_sqlite else {}
engine_kwargs: dict = {"connect_args": connect_args}
if not is_sqlite:
    engine_kwargs["pool_pre_ping"] = True
    engine_kwargs["pool_recycle"] = 1800
    engine_kwargs["pool_size"] = 5
    engine_kwargs["max_overflow"] = 10

engine = create_engine(db_url, **engine_kwargs)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.execute("PRAGMA foreign_keys=ON;")
        try:
            cursor.execute("PRAGMA trusted_schema=OFF;")
        except Exception:
            pass
        cursor.close()


def init_db() -> None:
    SQLModel.metadata.create_all(engine)
    if is_sqlite:
        _restrict_sqlite_permissions(db_url)


def get_session() -> Generator[Session, None, None]:
    with Session(engine) as session:
        yield session
