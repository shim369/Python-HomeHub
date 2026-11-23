"""API-01 部屋の一覧(設計書 5.1)。"""

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Room
from app.deps import get_session
from app.schemas.rooms import RoomOut

router = APIRouter(tags=["rooms"])


@router.get("/rooms", response_model=list[RoomOut], summary="API-01 部屋の一覧")
def list_rooms(session: Session = Depends(get_session)) -> list[RoomOut]:
    """API-01 部屋の一覧を並び順に返す。"""
    rooms = session.scalars(select(Room).order_by(Room.sort_no)).all()
    return [RoomOut(id=r.room_id, name=r.name) for r in rooms]
