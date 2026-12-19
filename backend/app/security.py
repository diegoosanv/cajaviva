import getpass
import hashlib
import hmac
import logging
import re
import secrets
import sys
import time
from contextlib import contextmanager
from datetime import timezone
from typing import Optional
from urllib.parse import unquote_plus

from fastapi import Depends, HTTPException, Request, Response
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse, RedirectResponse
from sqlmodel import Session, select

from .config import Settings, get_settings
from .database import engine, get_session
from .models import AdminSession, AdminUser, SecurityEvent, utc_now


logger = logging.getLogger("cajaviva.security")

PBKDF2_ITERATIONS = 600_000
SESSION_COOKIE_NAME = "cajaviva_sid"
CSRF_COOKIE_NAME = "cajaviva_csrf"

SUSPICIOUS_PATTERN = re.compile(
    r"(\.\./|<script\b|javascript:|onerror\s*=|onload\s*=|\bunion\s+select\b|\bdrop\s+table\b|\x00)",
    re.IGNORECASE,
)


def resolve_request_settings(request: Optional[Request] = None) -> Settings:
    if request is not None:
        provider = request.app.dependency_overrides.get(get_settings, get_settings)
        return provider()
    return get_settings()


@contextmanager
def _open_audit_session(request: Optional[Request] = None):
    if request is not None and get_session in request.app.dependency_overrides:
        gen = request.app.dependency_overrides[get_session]()
        sess = next(gen)
        try:
            yield sess
        finally:
            try:
                next(gen)
            except StopIteration:
                pass
        return

    with Session(engine) as sess:
        yield sess


def extract_client_ip(request: Request, settings: Optional[Settings] = None) -> str:
    """
    Extrae la IP real del cliente evitando spoofing de X-Forwarded-For.
    Solo lee X-Forwarded-For cuando trusted_proxy_hops > 0 y toma el salto confiable desde la derecha.
    """
    cfg = settings or resolve_request_settings(request)
    if cfg.trusted_proxy_hops > 0:
        forwarded = request.headers.get("x-forwarded-for", "")
        hops = [part.strip() for part in forwarded.split(",") if part.strip()]
        if hops:
            idx = max(0, len(hops) - cfg.trusted_proxy_hops)
            return hops[idx][:64]

    if request.client and request.client.host:
        return request.client.host[:64]
    return "local"


def sanitize_text_input(value: str, field_label: str = "Campo", max_len: int = 40) -> str:
    """Elimina caracteres de control y bloquea etiquetas HTML o vectores XSS."""
    if value is None:
        raise ValueError(f"{field_label} es obligatorio.")
    cleaned = "".join(ch for ch in str(value) if ch >= " " and ch != "\x7f")
    cleaned = " ".join(cleaned.strip().split())
    if not cleaned:
        raise ValueError(f"{field_label} no puede estar vacio.")
    if "<" in cleaned or ">" in cleaned or "javascript:" in cleaned.lower():
        raise ValueError(f"{field_label} contiene caracteres no permitidos por seguridad.")
    if len(cleaned) > max_len:
        raise ValueError(f"{field_label} excede el maximo de {max_len} caracteres.")
    return cleaned


def hash_password(plain_password: str, iterations: int = PBKDF2_ITERATIONS) -> str:
    if len(plain_password) < 10:
        raise ValueError("La contrasena debe tener al menos 10 caracteres.")
    salt = secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac(
        "sha256",
        plain_password.encode("utf-8"),
        salt,
        iterations,
    )
    return f"pbkdf2_sha256${iterations}${salt.hex()}${derived.hex()}"


def verify_password(plain_password: str, stored_hash: str) -> bool:
    if not plain_password or not stored_hash:
        return False
    try:
        algo, iter_str, salt_hex, hash_hex = stored_hash.strip().split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        if iterations < 100_000 or iterations > 2_000_000:
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
        candidate = hashlib.pbkdf2_hmac(
            "sha256",
            plain_password.encode("utf-8"),
            salt,
            iterations,
        )
        return hmac.compare_digest(candidate, expected)
    except Exception:
        return False


def record_security_event(
    event_category: str,
    detail: str,
    *,
    severity: str = "WARN",
    request: Optional[Request] = None,
    client_ip: str = "",
    path: str = "",
    session: Optional[Session] = None,
) -> None:
    cfg = resolve_request_settings(request)
    resolved_ip = client_ip or (extract_client_ip(request, cfg) if request else "sistema")
    resolved_path = path or (request.url.path[:160] if request else "")
    safe_detail = "".join(ch for ch in detail if ch >= " ")[:400]

    logger.warning(
        "SEGURIDAD [%s] (%s) ip=%s ruta=%s detalle=%s",
        severity,
        event_category,
        resolved_ip,
        resolved_path,
        safe_detail,
    )

    try:
        if session is not None:
            session.add(
                SecurityEvent(
                    event_category=event_category[:48],
                    severity=severity[:16],
                    client_ip=resolved_ip[:64],
                    path=resolved_path[:160],
                    detail=safe_detail,
                )
            )
            session.commit()
        else:
            with _open_audit_session(request) as audit_sess:
                audit_sess.add(
                    SecurityEvent(
                        event_category=event_category[:48],
                        severity=severity[:16],
                        client_ip=resolved_ip[:64],
                        path=resolved_path[:160],
                        detail=safe_detail,
                    )
                )
                audit_sess.commit()
    except Exception:
        pass


def create_signed_verify_params(folio: str, settings: Optional[Settings] = None) -> tuple[int, str]:
    cfg = settings or get_settings()
    exp_ts = int(time.time()) + cfg.verify_link_ttl_seconds
    normalized_folio = folio.strip().upper()
    msg = f"verify:{normalized_folio}:{exp_ts}".encode("utf-8")
    sig = hmac.new(
        cfg.effective_session_secret.encode("utf-8"),
        msg,
        hashlib.sha256,
    ).hexdigest()
    return exp_ts, sig


def build_signed_verify_path(folio: str, settings: Optional[Settings] = None) -> str:
    exp_ts, sig = create_signed_verify_params(folio, settings)
    return f"/verificar/{folio.strip().upper()}?exp={exp_ts}&sig={sig}"


def verify_signed_link(
    folio: str,
    exp: Optional[int],
    sig: Optional[str],
    settings: Optional[Settings] = None,
) -> tuple[bool, str]:
    cfg = settings or get_settings()
    if exp is None or not sig:
        return False, "El enlace de verificacion requiere firma criptografica y marca de vigencia."

    normalized_folio = folio.strip().upper()
    expected_msg = f"verify:{normalized_folio}:{int(exp)}".encode("utf-8")
    expected_sig = hmac.new(
        cfg.effective_session_secret.encode("utf-8"),
        expected_msg,
        hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(expected_sig, sig.strip().lower()):
        return False, "La firma del enlace de verificacion es invalida o fue alterada."

    if int(time.time()) > int(exp):
        return False, "Este enlace temporal de verificacion ya caduco. Solicita un comprobante vigente."

    return True, "ok"


def sign_csrf_nonce(nonce: str, settings: Settings) -> str:
    mac = hmac.new(
        settings.effective_session_secret.encode("utf-8"),
        f"csrf:{nonce}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"{nonce}.{mac}"


def generate_anonymous_csrf_pair(settings: Settings) -> tuple[str, str]:
    nonce = secrets.token_urlsafe(24)
    return nonce, sign_csrf_nonce(nonce, settings)


def verify_anonymous_csrf(cookie_nonce: str, header_token: str, settings: Settings) -> bool:
    if not cookie_nonce or not header_token or "." not in header_token:
        return False
    nonce_part, mac_part = header_token.split(".", 1)
    if not hmac.compare_digest(cookie_nonce, nonce_part):
        return False
    expected = sign_csrf_nonce(nonce_part, settings).split(".", 1)[1]
    return hmac.compare_digest(expected, mac_part)


def ensure_admin_user_seeded(
    session: Session,
    settings: Settings,
    *,
    allow_env_reset: bool = False,
) -> None:
    target_hash = settings.admin_password_hash.strip()
    if not target_hash:
        return
    username = settings.admin_username.strip()
    existing = session.exec(select(AdminUser).where(AdminUser.username == username)).first()
    if not existing:
        admin = AdminUser(
            username=username,
            password_hash=target_hash,
        )
        session.add(admin)
        session.commit()
        return

    if allow_env_reset and settings.admin_force_reset_from_env and existing.password_hash != target_hash:
        existing.password_hash = target_hash
        existing.failed_attempts = 0
        existing.locked_until = None
        existing.updated_at = utc_now()
        session.add(existing)
        active_sessions = session.exec(
            select(AdminSession).where(
                AdminSession.user_id == existing.id,
                AdminSession.revoked == False,  # noqa: E712
            )
        ).all()
        for item in active_sessions:
            item.revoked = True
            session.add(item)
        session.commit()


def get_active_admin_session(
    request: Request,
    session: Session,
) -> Optional[tuple[AdminSession, AdminUser]]:
    raw_token = request.cookies.get(SESSION_COOKIE_NAME, "").strip()
    if not raw_token:
        return None
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    db_sess = session.exec(
        select(AdminSession).where(
            AdminSession.token_sha256 == token_hash,
            AdminSession.revoked == False,  # noqa: E712
        )
    ).first()
    if not db_sess:
        return None

    now = utc_now()
    exp = db_sess.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if now >= exp:
        db_sess.revoked = True
        session.add(db_sess)
        session.commit()
        return None

    user = session.get(AdminUser, db_sess.user_id)
    if not user:
        return None
    return db_sess, user


def set_secure_session_cookie(response: Response, raw_token: str, settings: Settings) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_token,
        max_age=settings.session_ttl_seconds,
        httponly=True,
        secure=settings.should_force_https,
        samesite="strict",
        path="/",
    )


def clear_secure_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        secure=settings.should_force_https,
        httponly=True,
        samesite="strict",
    )


def set_csrf_cookie(response: Response, nonce: str, settings: Settings) -> None:
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=nonce,
        max_age=settings.session_ttl_seconds,
        httponly=True,
        secure=settings.should_force_https,
        samesite="strict",
        path="/",
    )


def require_admin_session(
    request: Request,
    session: Session = Depends(get_session),
) -> AdminUser:
    active = get_active_admin_session(request, session)
    if not active:
        record_security_event(
            "acceso_admin_no_autorizado",
            "Intento de acceso a ruta protegida sin sesion valida.",
            severity="WARN",
            request=request,
            session=session,
        )
        raise HTTPException(
            status_code=401,
            detail="Se requiere iniciar sesion de administrador para acceder a esta funcion.",
        )
    return active[1]


def require_pos_access_if_configured(
    request: Request,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> Optional[AdminUser]:
    if not settings.require_auth_for_pos:
        return None
    return require_admin_session(request, session)


def verify_csrf_protection(
    request: Request,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> None:
    if request.method not in ("POST", "PUT", "PATCH", "DELETE"):
        return

    origin = request.headers.get("origin", "").strip().rstrip("/")
    if origin and settings.cors_origin_list and origin not in settings.cors_origin_list:
        record_security_event(
            "origen_csrf_rechazado",
            f"Origen no autorizado en mutacion: {origin}",
            severity="HIGH",
            request=request,
            session=session,
        )
        raise HTTPException(status_code=403, detail="Origen de solicitud no autorizado.")

    header_token = request.headers.get("x-csrf-token", "").strip()
    active = get_active_admin_session(request, session)
    if active:
        db_sess, _ = active
        if not header_token or not hmac.compare_digest(db_sess.csrf_token, header_token):
            record_security_event(
                "csrf_invalido_sesion",
                "Fallo de validacion X-CSRF-Token en sesion autenticada.",
                severity="HIGH",
                request=request,
                session=session,
            )
            raise HTTPException(
                status_code=403,
                detail="Token CSRF invalido o faltante. Recarga la pagina e intenta de nuevo.",
            )
        return

    cookie_nonce = request.cookies.get(CSRF_COOKIE_NAME, "").strip()
    if not verify_anonymous_csrf(cookie_nonce, header_token, settings):
        record_security_event(
            "csrf_invalido_publico",
            "Solicitud POST sin token CSRF valido.",
            severity="WARN",
            request=request,
            session=session,
        )
        raise HTTPException(
            status_code=403,
            detail="Solicitud bloqueada por proteccion CSRF. Recarga la aplicacion.",
        )


def apply_security_headers(response: Response, settings: Settings, path: str) -> None:
    if not settings.is_production and path in ("/docs", "/openapi.json"):
        csp = (
            "default-src 'self'; "
            "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
            "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
            "img-src 'self' data: https://fastapi.tiangolo.com; "
            "connect-src 'self'; object-src 'none'; frame-ancestors 'none'"
        )
    else:
        csp = (
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "img-src 'self' data: blob:; "
            "font-src 'self' data: https://fonts.gstatic.com; "
            "connect-src 'self'; "
            "object-src 'none'; "
            "base-uri 'self'; "
            "frame-ancestors 'none'; "
            "form-action 'self'"
        )
    response.headers["Content-Security-Policy"] = csp
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"

    if settings.should_force_https:
        response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload"

    if path.startswith("/api/auth") or path.startswith("/api/admin") or path.startswith("/api/webhooks"):
        response.headers["Cache-Control"] = "no-store, max-age=0"
    elif path.startswith("/assets/"):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    elif path in ("/", "/index.html", "/sw.js", "/registerSW.js", "/manifest.webmanifest") or (
        not path.startswith("/api/")
        and not path.startswith("/brand/")
        and not path.endswith((".svg", ".png", ".ico", ".js", ".css"))
    ):
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"


class SecurityShieldMiddleware(BaseHTTPMiddleware):
    """
    Middleware central de defensa:
    1. Validacion de cabecera Host contra dominios autorizados (evita Host Injection / Open Redirect).
    2. Redireccion canonica a HTTPS cuando esta activa.
    3. Deteccion de patrones maliciosos decodificando URL (%xx).
    4. Lectura por chunks con corte inmediato en RAM a max_request_bytes y rechazo de cargas binarias.
    5. Inyeccion uniforme de cabeceras de seguridad.
    """

    async def dispatch(self, request: Request, call_next):
        settings = resolve_request_settings(request)
        path = request.url.path
        query = request.url.query

        raw_host_hdr = request.headers.get("host", "").split(":", 1)[0].strip().lower()
        is_internal_health = path == "/api/health" and (
            raw_host_hdr in ("127.0.0.1", "localhost", "", "healthcheck.railway.app")
            or raw_host_hdr.endswith(".internal")
        )

        # 1. Validar Host contra lista permitida
        allowed_hosts = settings.allowed_hosts
        if raw_host_hdr and allowed_hosts and not is_internal_health and raw_host_hdr not in allowed_hosts:
            record_security_event(
                "host_no_autorizado",
                f"Cabecera Host rechazada: {raw_host_hdr[:80]}",
                severity="WARN",
                request=request,
            )
            resp = JSONResponse(status_code=400, content={"detail": "Cabecera Host no autorizada."})
            apply_security_headers(resp, settings, path)
            return resp

        # 2. Forzar HTTPS usando exclusivamente la base canonica configurada
        if settings.should_force_https and not is_internal_health:
            if settings.trusted_proxy_hops > 0:
                proto_hdr = request.headers.get("x-forwarded-proto", "")
                hops = [p.strip().lower() for p in proto_hdr.split(",") if p.strip()]
                proto = hops[max(0, len(hops) - settings.trusted_proxy_hops)] if hops else request.url.scheme
            else:
                proto = request.url.scheme

            if proto != "https":
                canonical_base = settings.normalized_public_url
                if canonical_base.startswith("http://"):
                    canonical_base = canonical_base.replace("http://", "https://", 1)
                target = f"{canonical_base}{path}" + (f"?{query}" if query else "")
                redirect = RedirectResponse(url=target, status_code=308)
                apply_security_headers(redirect, settings, path)
                return redirect

        # 3. Vigilancia de patrones maliciosos decodificando %xx (hasta doble codificacion)
        raw_target = f"{path}?{query}" if query else path
        decoded_once = unquote_plus(raw_target)
        decoded_twice = unquote_plus(decoded_once)
        if SUSPICIOUS_PATTERN.search(raw_target) or SUSPICIOUS_PATTERN.search(decoded_twice):
            record_security_event(
                "patron_url_sospechoso",
                f"Solicitud bloqueada por patron malicioso en URL: {decoded_twice[:160]}",
                severity="HIGH",
                request=request,
            )
            resp = JSONResponse(
                status_code=400,
                content={"detail": "Solicitud rechazada por filtro de seguridad."},
            )
            apply_security_headers(resp, settings, path)
            return resp

        # 4. Bloqueo de subida de archivos y lectura por chunks acotada en RAM
        if request.method in ("POST", "PUT", "PATCH"):
            ctype = request.headers.get("content-type", "").lower()
            if "multipart/form-data" in ctype or "application/octet-stream" in ctype:
                record_security_event(
                    "subida_archivo_bloqueada",
                    f"Intento de subir archivo ({ctype[:60]}) bloqueado.",
                    severity="WARN",
                    request=request,
                )
                resp = JSONResponse(
                    status_code=415,
                    content={"detail": "No se admite la subida de archivos en el servidor."},
                )
                apply_security_headers(resp, settings, path)
                return resp

            cl_header = request.headers.get("content-length")
            if cl_header:
                try:
                    if int(cl_header) > settings.max_request_bytes:
                        record_security_event(
                            "cuerpo_excesivo",
                            f"Content-Length ({cl_header}) supera limite ({settings.max_request_bytes}).",
                            severity="WARN",
                            request=request,
                        )
                        resp = JSONResponse(
                            status_code=413,
                            content={"detail": "El tamano de la solicitud excede el limite permitido."},
                        )
                        apply_security_headers(resp, settings, path)
                        return resp
                except ValueError:
                    resp = JSONResponse(status_code=400, content={"detail": "Cabecera Content-Length invalida."})
                    apply_security_headers(resp, settings, path)
                    return resp

            # Lectura incremental para cortar streams chunked sin llenar la RAM
            accumulated = bytearray()
            async for chunk in request.stream():
                accumulated.extend(chunk)
                if len(accumulated) > settings.max_request_bytes:
                    record_security_event(
                        "cuerpo_excesivo",
                        f"Stream chunked supero el limite de {settings.max_request_bytes} bytes.",
                        severity="WARN",
                        request=request,
                    )
                    resp = JSONResponse(
                        status_code=413,
                        content={"detail": "El tamano de la solicitud excede el limite permitido."},
                    )
                    apply_security_headers(resp, settings, path)
                    return resp
            request._body = bytes(accumulated)

        response = await call_next(request)
        apply_security_headers(response, settings, path)
        return response


def _cli_main() -> None:
    print("Generador de hash seguro PBKDF2-HMAC-SHA256 para CajaViva")
    pw1 = getpass.getpass("Nueva contrasena de administrador (minimo 10 caracteres): ")
    pw2 = getpass.getpass("Confirmar contrasena: ")
    if pw1 != pw2:
        print("Error: las contrasenas no coinciden.", file=sys.stderr)
        sys.exit(1)
    try:
        digest = hash_password(pw1)
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)
    print("\nCopia esta linea en tu archivo .env:")
    print(f"ADMIN_PASSWORD_HASH={digest}")


if __name__ == "__main__":
    _cli_main()
