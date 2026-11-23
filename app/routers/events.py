"""API-12 状態変化・通知のプッシュ(SSE)(設計書 5.2・7.3)。

SEC-13(同時接続数の上限・無通信の切断)は今回の範囲外で、まだ実装していない。
"""

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from app.deps import get_broker
from app.services.events import EventBroker, event_stream

router = APIRouter(tags=["events"])


@router.get(
    "/events",
    summary="API-12 状態変化・通知のプッシュ(SSE)",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
)
async def events(request: Request, broker: EventBroker = Depends(get_broker)):
    """API-12 状態変化・通知を SSE(text/event-stream)で送り続ける。"""
    return StreamingResponse(
        event_stream(broker, request.is_disconnected),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
