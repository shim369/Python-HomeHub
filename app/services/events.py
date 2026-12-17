"""状態変化の通知(SSE)の配信(設計書 5.2 API-12、7.3)。

状態を変える処理(API のスレッドやシミュレータ)から publish すると、SSE で接続中の
すべての画面に同じイベントを届ける。イベントの種類は 5.2 の3種類。
"""

import asyncio
import json
import logging
import threading
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import datetime
from typing import Any, Literal

logger = logging.getLogger("app.events")

EventName = Literal["device_state", "notification", "scene_done"]


def _json_default(value: Any) -> str:
    """JSON にできない値のうち、日時を ISO 8601 の文字列にする。"""
    if isinstance(value, datetime):
        return value.isoformat()
    raise TypeError(f"not JSON serializable: {type(value).__name__}")


def format_sse(event: str, data: dict[str, Any]) -> str:
    """SSE の1件分の文字列。"""
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"), default=_json_default)
    return f"event: {event}\ndata: {body}\n\n"


class EventBroker:
    """接続中の画面ごとにキューを持ち、イベントを配る。

    キューは asyncio のイベントループの中で使う。publish は別スレッドからも呼べる。
    """

    def __init__(self, queue_size: int = 100):
        """画面ごとのキューの最大の長さを受け取る。"""
        self._queue_size = queue_size
        self._subscribers: set[asyncio.Queue[str]] = set()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._lock = threading.Lock()

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        """イベントを届ける asyncio のイベントループを覚える(起動時に呼ぶ)。"""
        self._loop = loop

    @property
    def subscriber_count(self) -> int:
        """SSE で接続中の画面の数を返す。"""
        return len(self._subscribers)

    def subscribe(self) -> asyncio.Queue[str]:
        """画面1つ分のキューを作って登録し、返す。"""
        queue: asyncio.Queue[str] = asyncio.Queue(maxsize=self._queue_size)
        with self._lock:
            self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[str]) -> None:
        """画面の接続が切れたときに、キューの登録を外す。"""
        with self._lock:
            self._subscribers.discard(queue)

    def publish(self, event: EventName, data: dict[str, Any]) -> None:
        """イベントを、接続中のすべての画面に届ける。

        API のスレッドやシミュレータなど、イベントループの外からも呼べる。
        """
        message = format_sse(event, data)
        loop = self._loop
        if loop is None:
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is loop:
            self._deliver(message)
            return
        try:
            loop.call_soon_threadsafe(self._deliver, message)
        except RuntimeError:
            # サーバの停止後(ループが閉じている)
            logger.info("event loop is closed; event dropped")

    def _deliver(self, message: str) -> None:
        """全画面のキューにイベントを入れる。いっぱいのキューには入れずに捨てる。"""
        with self._lock:
            subscribers = list(self._subscribers)
        for queue in subscribers:
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                # 受け取りが追いつかない画面には送らない。再接続後に API-02 で取り直す(7.3)
                logger.warning("subscriber queue is full; event dropped")


# つながっていることを知らせる ping を送る間隔(7.3)。画面は40秒何も届かなければ切れたとみなす
PING_INTERVAL_SEC = 15.0
PING_MESSAGE = "event: ping\ndata: {}\n\n"


# イベントが届かないまま、この時間がたった接続は切る(SEC-13)
IDLE_TIMEOUT_SEC = 30 * 60


async def event_stream(
    broker: EventBroker,
    is_disconnected: Callable[[], Awaitable[bool]],
    ping_interval: float = PING_INTERVAL_SEC,
    idle_timeout: float = IDLE_TIMEOUT_SEC,
    monotonic: Callable[[], float] = time.monotonic,
) -> AsyncIterator[str]:
    """SSE で1つの画面に送る文字列を順に返す。切断されたら購読をやめる。

    イベントが idle_timeout 秒届かなかったら終える(ping は数えない。SEC-13)。
    ブラウザは自動で再接続する。
    """
    queue = broker.subscribe()
    last_event = monotonic()
    try:
        yield ": connected\n\n"
        while not await is_disconnected():
            try:
                yield await asyncio.wait_for(queue.get(), timeout=ping_interval)
                last_event = monotonic()
            except TimeoutError:
                if monotonic() - last_event >= idle_timeout:
                    break
                yield PING_MESSAGE
    finally:
        broker.unsubscribe(queue)
