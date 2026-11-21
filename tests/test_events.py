"""SSE の配信(API-12・7.3)のテスト。"""

import asyncio
import threading
from datetime import datetime

import pytest

from app.config import APP_TZ
from app.services.events import EventBroker, event_stream, format_sse


def test_format_sse():
    dt = datetime(2026, 11, 18, 9, 0, 5, tzinfo=APP_TZ)
    text = format_sse("device_state", {"id": "ac-living", "state": {"power": True}, "at": dt})
    assert text == (
        "event: device_state\n"
        'data: {"id":"ac-living","state":{"power":true},"at":"2026-11-18T09:00:05+09:00"}\n\n'
    )


def test_format_sse_rejects_unknown_types():
    with pytest.raises(TypeError):
        format_sse("device_state", {"x": object()})


def test_publish_without_loop_is_ignored():
    EventBroker().publish("scene_done", {"scene_id": "x"})


def test_publish_in_loop_and_from_other_thread():
    async def main():
        broker = EventBroker()
        broker.bind_loop(asyncio.get_running_loop())
        q = broker.subscribe()
        broker.publish("scene_done", {"scene_id": "a"})
        t = threading.Thread(target=broker.publish, args=("scene_done", {"scene_id": "b"}))
        t.start()
        t.join()
        first = await asyncio.wait_for(q.get(), 1)
        second = await asyncio.wait_for(q.get(), 1)
        assert '"a"' in first and '"b"' in second
        assert broker.subscriber_count == 1
        broker.unsubscribe(q)
        assert broker.subscriber_count == 0

    asyncio.run(main())


def test_full_queue_drops_event():
    async def main():
        broker = EventBroker(queue_size=1)
        broker.bind_loop(asyncio.get_running_loop())
        q = broker.subscribe()
        broker.publish("scene_done", {"scene_id": "1"})
        broker.publish("scene_done", {"scene_id": "2"})
        assert q.qsize() == 1

    asyncio.run(main())


def test_publish_after_loop_closed():
    loop = asyncio.new_event_loop()
    broker = EventBroker()
    broker.bind_loop(loop)
    loop.close()
    broker.publish("scene_done", {"scene_id": "x"})  # 例外にならない


def test_event_stream_sends_events_pings_and_unsubscribes():
    async def main():
        broker = EventBroker()
        broker.bind_loop(asyncio.get_running_loop())
        state = {"disconnected": False}

        async def is_disconnected():
            return state["disconnected"]

        stream = event_stream(broker, is_disconnected, ping_interval=0.05)
        assert await anext(stream) == ": connected\n\n"
        assert broker.subscriber_count == 1
        broker.publish("scene_done", {"scene_id": "movie"})
        assert await anext(stream) == 'event: scene_done\ndata: {"scene_id":"movie"}\n\n'
        assert await anext(stream) == ": ping\n\n"
        state["disconnected"] = True
        with pytest.raises(StopAsyncIteration):
            await anext(stream)
        assert broker.subscriber_count == 0

    asyncio.run(main())
