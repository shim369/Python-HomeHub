"""API-07・08 通知(設計書 5.1)。"""

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Notification
from app.deps import get_session
from app.errors import not_found
from app.schemas.common import ErrorOut
from app.schemas.notifications import NotificationOut, NotificationPatch
from app.services.notifications import notification_to_dict

router = APIRouter(tags=["notifications"])


@router.get("/notifications", response_model=list[NotificationOut], summary="API-07 通知の一覧")
def list_notifications(
    unread: bool = False, session: Session = Depends(get_session)
) -> list[NotificationOut]:
    """API-07 通知の一覧を新しい順に返す。unread=true なら未読だけ。"""
    # SC-04 に合わせて新しい順。unread=true なら未読だけ(Issue #16 で確定)
    query = select(Notification).order_by(
        Notification.created_at.desc(), Notification.notification_id.desc()
    )
    if unread:
        # Oracle の NUMBER(1) は「IS 0」と比べられないので = で比べる(Flag 型が 1/0 に変える)
        query = query.where(Notification.read == False)  # noqa: E712
    return [NotificationOut(**notification_to_dict(n)) for n in session.scalars(query).all()]


@router.patch(
    "/notifications/{notification_id}",
    response_model=NotificationOut,
    responses={404: {"model": ErrorOut}},
    summary="API-08 通知を既読にする",
)
def mark_read(
    notification_id: int, body: NotificationPatch, session: Session = Depends(get_session)
) -> NotificationOut:
    """API-08 通知を既読にし、更新後の通知を返す。"""
    n = session.get(Notification, notification_id)
    if n is None:
        raise not_found(f"notification {notification_id} not found")
    n.read = body.read
    session.commit()
    return NotificationOut(**notification_to_dict(n))
