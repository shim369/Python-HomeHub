"""API-12 状態変化・通知のプッシュ(SSE)(設計書 5.2・7.3・SEC-13)。

- 同時接続は全体で 100、IP ごとに 10 まで。超えたら 429 RATE_LIMITED
- イベントが 30 分届かない接続は切る(services/events.py の event_stream)
- トークンは ?token= で受け付ける(SSE はヘッダーを付けられないため。5.4。app/security.py)
"""

import threading
import time
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

from app.deps import get_broker
from app.errors import rate_limited
from app.security import AUTH_COOKIE, client_host
from app.services.events import EventBroker, event_stream

router = APIRouter(tags=["events"])

MAX_CONNECTIONS = 100
AUTH_CHECK_SEC = 15.0  # つないでいる間、接続がまだ有効かを DB で確かめる間隔(5.6)
MAX_CONNECTIONS_PER_IP = 10  # 家の中の画面は、公開先から見ると全部同じ IP になる


class ConnectionCounter:
    """SSE の接続数を数える(全体と IP ごと)。"""

    def __init__(self) -> None:
        """数を 0 から始める。"""
        self._lock = threading.Lock()
        self.total = 0
        self.per_ip: dict[str, int] = {}

    def acquire(self, ip: str) -> None:
        """1 本増やす。上限を超えるなら増やさずに 429。"""
        with self._lock:
            if self.total >= MAX_CONNECTIONS or self.per_ip.get(ip, 0) >= MAX_CONNECTIONS_PER_IP:
                raise rate_limited("too many event streams")
            self.total += 1
            self.per_ip[ip] = self.per_ip.get(ip, 0) + 1

    def release(self, ip: str) -> None:
        """1 本減らす。"""
        with self._lock:
            self.total -= 1
            self.per_ip[ip] -= 1
            if self.per_ip[ip] <= 0:
                del self.per_ip[ip]


async def counted(
    stream: AsyncIterator[str], counter: ConnectionCounter, ip: str
) -> AsyncIterator[str]:
    """ストリームが終わったら(切断・無通信の切断を含む)接続数を減らす。"""
    try:
        async for chunk in stream:
            yield chunk
    finally:
        counter.release(ip)


@router.get(
    "/events",
    summary="API-12 状態変化・通知のプッシュ(SSE)",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
)
async def events(request: Request, broker: EventBroker = Depends(get_broker)):
    """API-12 状態変化・通知を SSE(text/event-stream)で送り続ける。"""
    counter: ConnectionCounter = request.app.state.sse_connections
    ip = client_host(request) or "unknown"
    counter.acquire(ip)
    state = request.app.state
    checked_at = time.monotonic()  # 始めた時点では、ミドルウェアが確かめている

    async def is_closed() -> bool:
        """画面が閉じたか、cloud モードで接続の期限切れ・解除になったか(5.6)。"""
        nonlocal checked_at
        if await request.is_disconnected():
            return True
        if not state.settings.is_cloud or time.monotonic() - checked_at < AUTH_CHECK_SEC:
            return False
        checked_at = time.monotonic()
        token = request.cookies.get(AUTH_COOKIE)
        return await run_in_threadpool(state.pairing.verify, token) is None

    return StreamingResponse(
        counted(event_stream(broker, is_closed), counter, ip),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
