import time
from collections import deque
from typing import Optional
from fastapi import HTTPException, Request

from .security import extract_client_ip, record_security_event, resolve_request_settings


BUCKET_MULTIPLIERS = {
    "auth": 0.35,
    "orders": 1.0,
    "push": 0.5,
    "reconcile": 0.8,
    "verify": 1.5,
    "webhooks": 4.0,
}

MAX_TRACKED_KEYS = 10_000


class SlidingWindowRateLimiter:
    """Limitador en memoria por IP y categoria con poda automatica contra fugas de RAM."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = {}
        self._last_prune: float = 0.0

    def _prune_stale(self, window_start: float, now: float) -> None:
        if now - self._last_prune < 30.0 and len(self._hits) < MAX_TRACKED_KEYS:
            return
        self._last_prune = now
        empty_keys = []
        for k, dq in self._hits.items():
            while dq and dq[0] < window_start:
                dq.popleft()
            if not dq:
                empty_keys.append(k)
        for k in empty_keys:
            self._hits.pop(k, None)

        if len(self._hits) >= MAX_TRACKED_KEYS:
            oldest_key = next(iter(self._hits))
            self._hits.pop(oldest_key, None)

    def check(
        self,
        request: Request,
        bucket: str = "orders",
        override_limit: Optional[int] = None,
    ) -> None:
        settings = resolve_request_settings(request)
        base_limit = settings.rate_limit_per_minute
        if base_limit <= 0 and override_limit is None:
            return

        factor = BUCKET_MULTIPLIERS.get(bucket, 1.0)
        limit = override_limit if override_limit is not None else max(3, int(base_limit * factor))

        client_ip = extract_client_ip(request, settings)
        key = f"{bucket}:{client_ip}"

        now = time.monotonic()
        window_start = now - 60.0
        self._prune_stale(window_start, now)

        timestamps = self._hits.get(key)
        if timestamps is None:
            timestamps = deque()
            self._hits[key] = timestamps

        while timestamps and timestamps[0] < window_start:
            timestamps.popleft()

        if len(timestamps) >= limit:
            record_security_event(
                "limite_peticiones_excedido",
                f"Se supero el limite de {limit}/min en bucket '{bucket}'.",
                severity="WARN",
                request=request,
                client_ip=client_ip,
            )
            raise HTTPException(
                status_code=429,
                detail="Demasiadas solicitudes seguidas desde esta direccion. Espera un minuto antes de reintentar.",
            )

        timestamps.append(now)

    def reset(self) -> None:
        self._hits.clear()
        self._last_prune = 0.0


rate_limiter = SlidingWindowRateLimiter()
