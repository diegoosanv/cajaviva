import hashlib
import secrets
from datetime import timedelta
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlmodel import Session, desc, select

from .config import Settings, get_settings
from .database import get_session
from .models import AdminSession, AdminUser, SecurityEvent, utc_now
from .rate_limit import rate_limiter
from .schemas import (
    AuthSessionResponse,
    ChangePasswordRequest,
    LoginRequest,
    SecurityEventResponse,
    ensure_utc,
)
from .security import (
    CSRF_COOKIE_NAME,
    clear_secure_session_cookie,
    ensure_admin_user_seeded,
    extract_client_ip,
    generate_anonymous_csrf_pair,
    get_active_admin_session,
    hash_password,
    record_security_event,
    require_admin_session,
    set_csrf_cookie,
    set_secure_session_cookie,
    sign_csrf_nonce,
    verify_csrf_protection,
    verify_password,
)


router = APIRouter(tags=["autenticacion_y_seguridad"])

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 15
DUMMY_HASH = "pbkdf2_sha256$600000$" + "00" * 16 + "$" + "11" * 32
GENERIC_AUTH_ERROR = "Credenciales incorrectas o cuenta temporalmente restringida."


@router.get("/api/auth/session", response_model=AuthSessionResponse)
def get_auth_session_state(
    request: Request,
    response: Response,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    ensure_admin_user_seeded(session, settings)
    admin_exists = session.exec(select(AdminUser)).first() is not None

    active = get_active_admin_session(request, session)
    if active:
        db_sess, user = active
        return AuthSessionResponse(
            authenticated=True,
            username=user.username,
            csrf_token=db_sess.csrf_token,
            require_auth_for_pos=settings.require_auth_for_pos,
            admin_configured=admin_exists,
        )

    existing_nonce = request.cookies.get(CSRF_COOKIE_NAME, "").strip()
    if existing_nonce and len(existing_nonce) >= 16:
        return AuthSessionResponse(
            authenticated=False,
            username=None,
            csrf_token=sign_csrf_nonce(existing_nonce, settings),
            require_auth_for_pos=settings.require_auth_for_pos,
            admin_configured=admin_exists,
        )

    nonce, token = generate_anonymous_csrf_pair(settings)
    set_csrf_cookie(response, nonce, settings)
    return AuthSessionResponse(
        authenticated=False,
        username=None,
        csrf_token=token,
        require_auth_for_pos=settings.require_auth_for_pos,
        admin_configured=admin_exists,
    )


@router.post("/api/auth/login", response_model=AuthSessionResponse)
def admin_login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    _csrf: None = Depends(verify_csrf_protection),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    rate_limiter.check(request, bucket="auth")
    ensure_admin_user_seeded(session, settings)

    user = session.exec(
        select(AdminUser).where(AdminUser.username == payload.username)
    ).first()

    now = utc_now()
    if not user:
        verify_password(payload.password, DUMMY_HASH)
        record_security_event(
            "login_fallido",
            f"Intento sobre usuario inexistente: {payload.username}",
            severity="WARN",
            request=request,
            session=session,
        )
        raise HTTPException(status_code=401, detail=GENERIC_AUTH_ERROR)

    locked_until = ensure_utc(user.locked_until)
    if locked_until:
        if now < locked_until:
            # Ejecuta PBKDF2 igualmente para no revelar por tiempo ni codigo HTTP que el usuario existe
            verify_password(payload.password, user.password_hash)
            record_security_event(
                "intento_cuenta_bloqueada",
                f"Intento durante bloqueo temporal en usuario '{user.username}'.",
                severity="HIGH",
                request=request,
                session=session,
            )
            raise HTTPException(status_code=401, detail=GENERIC_AUTH_ERROR)
        # El periodo de bloqueo ya vencio: reiniciar contador para no re-bloquear al primer fallo
        user.failed_attempts = 0
        user.locked_until = None
        session.add(user)
        session.commit()

    if not verify_password(payload.password, user.password_hash):
        user.failed_attempts += 1
        if user.failed_attempts >= MAX_FAILED_ATTEMPTS:
            user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
            session.add(user)
            session.commit()
            record_security_event(
                "bloqueo_fuerza_bruta",
                f"Cuenta '{user.username}' bloqueada por {LOCKOUT_MINUTES} minutos tras {user.failed_attempts} fallos.",
                severity="HIGH",
                request=request,
                session=session,
            )
            raise HTTPException(status_code=401, detail=GENERIC_AUTH_ERROR)

        session.add(user)
        session.commit()
        record_security_event(
            "login_fallido",
            f"Contrasena incorrecta para '{user.username}' (intento {user.failed_attempts}/{MAX_FAILED_ATTEMPTS}).",
            severity="WARN",
            request=request,
            session=session,
        )
        raise HTTPException(status_code=401, detail=GENERIC_AUTH_ERROR)

    user.failed_attempts = 0
    user.locked_until = None
    session.add(user)

    raw_session_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_session_token.encode("utf-8")).hexdigest()
    csrf_token = secrets.token_urlsafe(32)

    db_sess = AdminSession(
        user_id=user.id,
        token_sha256=token_hash,
        csrf_token=csrf_token,
        client_ip=extract_client_ip(request, settings),
        user_agent=request.headers.get("user-agent", "")[:160],
        created_at=now,
        expires_at=now + timedelta(seconds=settings.session_ttl_seconds),
        revoked=False,
    )
    session.add(db_sess)
    session.commit()

    set_secure_session_cookie(response, raw_session_token, settings)
    record_security_event(
        "inicio_sesion_admin",
        f"Inicio de sesion exitoso para '{user.username}'.",
        severity="INFO",
        request=request,
        session=session,
    )

    return AuthSessionResponse(
        authenticated=True,
        username=user.username,
        csrf_token=csrf_token,
        require_auth_for_pos=settings.require_auth_for_pos,
        admin_configured=True,
    )


@router.post("/api/auth/logout")
def admin_logout(
    request: Request,
    response: Response,
    _csrf: None = Depends(verify_csrf_protection),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    active = get_active_admin_session(request, session)
    if active:
        db_sess, user = active
        db_sess.revoked = True
        session.add(db_sess)
        session.commit()
        record_security_event(
            "cierre_sesion_admin",
            f"Sesion cerrada por '{user.username}'.",
            severity="INFO",
            request=request,
            session=session,
        )

    clear_secure_session_cookie(response, settings)
    nonce, token = generate_anonymous_csrf_pair(settings)
    set_csrf_cookie(response, nonce, settings)
    return {"authenticated": False, "csrf_token": token}


@router.post("/api/auth/change-password")
def change_admin_password(
    payload: ChangePasswordRequest,
    request: Request,
    _csrf: None = Depends(verify_csrf_protection),
    current_user: AdminUser = Depends(require_admin_session),
    session: Session = Depends(get_session),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        record_security_event(
            "cambio_clave_rechazado",
            f"Contrasena actual invalida al intentar rotar clave de '{current_user.username}'.",
            severity="WARN",
            request=request,
            session=session,
        )
        raise HTTPException(status_code=400, detail="La contrasena actual no es correcta.")

    try:
        new_hash = hash_password(payload.new_password)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    current_user.password_hash = new_hash
    current_user.updated_at = utc_now()
    session.add(current_user)

    active = get_active_admin_session(request, session)
    current_sess_id = active[0].id if active else None
    other_sessions = session.exec(
        select(AdminSession).where(
            AdminSession.user_id == current_user.id,
            AdminSession.revoked == False,  # noqa: E712
        )
    ).all()
    for item in other_sessions:
        if item.id != current_sess_id:
            item.revoked = True
            session.add(item)

    session.commit()
    record_security_event(
        "cambio_contrasena_admin",
        f"Contrasena actualizada y otras sesiones revocadas para '{current_user.username}'.",
        severity="INFO",
        request=request,
        session=session,
    )
    return {"updated": True}


@router.get("/api/admin/security-events", response_model=list[SecurityEventResponse])
def list_security_events(
    limit: int = 80,
    _admin: AdminUser = Depends(require_admin_session),
    session: Session = Depends(get_session),
):
    safe_limit = max(1, min(limit, 200))
    rows = session.exec(
        select(SecurityEvent).order_by(desc(SecurityEvent.created_at)).limit(safe_limit)
    ).all()
    return [SecurityEventResponse.model_validate(r) for r in rows]
