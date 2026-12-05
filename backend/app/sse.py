import asyncio
import json
from collections import defaultdict
from collections.abc import AsyncGenerator
from typing import Any


class SSEBroker:
    """
    Broker en memoria (proceso unico: uvicorn --workers 1) para distribuir eventos:
    - Por orden completa (caja / split-bill)
    - Por pago individual publico (/pay/:id, sin exponer datos de otros comensales)
    - Al monitor administrativo de webhooks
    """

    def __init__(self) -> None:
        self._order_subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._payment_subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._monitor_subscribers: set[asyncio.Queue[dict[str, Any]]] = set()

    async def publish_order_event(self, order_id: str, event_name: str, data: dict[str, Any]) -> None:
        message = {"event": event_name, "data": data}
        for queue in list(self._order_subscribers.get(str(order_id), set())):
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                pass

    async def publish_payment_event(self, payment_id: str, event_name: str, data: dict[str, Any]) -> None:
        message = {"event": event_name, "data": data}
        for queue in list(self._payment_subscribers.get(str(payment_id), set())):
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                pass

    async def publish_monitor_event(self, event_name: str, data: dict[str, Any]) -> None:
        message = {"event": event_name, "data": data}
        for queue in list(self._monitor_subscribers):
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                pass

    async def stream_order(
        self,
        order_id: str,
        initial_payload: dict[str, Any],
    ) -> AsyncGenerator[str, None]:
        key = str(order_id)
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=64)
        self._order_subscribers[key].add(queue)
        try:
            yield _format_sse("order_snapshot", initial_payload)
            while True:
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield _format_sse(msg["event"], msg["data"])
                except asyncio.TimeoutError:
                    yield ": latido\n\n"
        finally:
            self._order_subscribers[key].discard(queue)
            if not self._order_subscribers[key]:
                self._order_subscribers.pop(key, None)

    async def stream_payment(
        self,
        payment_id: str,
        initial_payload: dict[str, Any],
    ) -> AsyncGenerator[str, None]:
        key = str(payment_id)
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=32)
        self._payment_subscribers[key].add(queue)
        try:
            yield _format_sse("payment_snapshot", initial_payload)
            while True:
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield _format_sse(msg["event"], msg["data"])
                except asyncio.TimeoutError:
                    yield ": latido\n\n"
        finally:
            self._payment_subscribers[key].discard(queue)
            if not self._payment_subscribers[key]:
                self._payment_subscribers.pop(key, None)

    async def stream_monitor(self) -> AsyncGenerator[str, None]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=64)
        self._monitor_subscribers.add(queue)
        try:
            yield _format_sse("monitor_connected", {"connected": True})
            while True:
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield _format_sse(msg["event"], msg["data"])
                except asyncio.TimeoutError:
                    yield ": latido\n\n"
        finally:
            self._monitor_subscribers.discard(queue)


def _format_sse(event_name: str, data: dict[str, Any]) -> str:
    serialized = json.dumps(data, ensure_ascii=False, default=str)
    return f"event: {event_name}\ndata: {serialized}\n\n"


sse_broker = SSEBroker()
