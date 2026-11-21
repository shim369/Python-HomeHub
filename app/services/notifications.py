"""通知の作成(設計書 6.2 NOTIFICATIONS、5.2 SSE の notification)。"""

from datetime import datetime

from sqlalchemy.orm import Session

from app.db.models import Notification
from app.services.events import EventBroker


def notification_to_dict(n: Notification) -> dict:
    """API-07 と SSE の notification で返す形(Issue #16 で確定)。"""
    return {
        "id": n.notification_id,
        "device_id": n.device_id,
        "level": n.level,
        "message": n.message,
        "read": n.read,
        "created_at": n.created_at,
    }


def create_notification(
    session: Session,
    broker: EventBroker,
    *,
    device_id: str | None,
    level: str,
    message: str,
    now: datetime,
) -> Notification:
    """通知を保存し、SSE で画面に知らせる。"""
    n = Notification(device_id=device_id, level=level, message=message, read=False, created_at=now)
    session.add(n)
    session.commit()
    broker.publish("notification", notification_to_dict(n))
    return n
