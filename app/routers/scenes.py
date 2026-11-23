"""API-05・06 シーン(設計書 5.1)。"""

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Scene
from app.deps import get_broker, get_device_service, get_session
from app.schemas.common import ErrorOut
from app.schemas.scenes import SceneActionOut, SceneOut, SceneRunOut
from app.services.devices import DeviceService
from app.services.events import EventBroker
from app.services.scenes import run_scene

router = APIRouter(tags=["scenes"])


@router.get("/scenes", response_model=list[SceneOut], summary="API-05 シーンの一覧")
def list_scenes(session: Session = Depends(get_session)) -> list[SceneOut]:
    """API-05 シーンの一覧を、含まれる操作と一緒に返す。"""
    scenes = session.scalars(select(Scene).order_by(Scene.sort_no)).all()
    return [
        SceneOut(
            id=s.scene_id,
            name=s.name,
            actions=[SceneActionOut(device_id=a.device_id, changes=a.action) for a in s.actions],
        )
        for s in scenes
    ]


@router.post(
    "/scenes/{scene_id}/run",
    response_model=SceneRunOut,
    responses={404: {"model": ErrorOut}, 409: {"model": ErrorOut}, 503: {"model": ErrorOut}},
    summary="API-06 シーンを実行",
)
def run(
    scene_id: str,
    session: Session = Depends(get_session),
    service: DeviceService = Depends(get_device_service),
    broker: EventBroker = Depends(get_broker),
) -> SceneRunOut:
    """API-06 シーンを実行し、実行した操作の数を返す。"""
    count = run_scene(session, service, broker, scene_id)
    return SceneRunOut(scene_id=scene_id, executed_actions=count)
