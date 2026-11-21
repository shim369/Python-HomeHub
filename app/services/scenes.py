"""シーンの実行(設計書 5.1 API-06、6.2 SCENE_ACTIONS)。"""

from sqlalchemy.orm import Session

from app.db.models import Scene
from app.errors import not_found
from app.services.devices import DeviceService
from app.services.events import EventBroker


def run_scene(
    session: Session, device_service: DeviceService, broker: EventBroker, scene_id: str
) -> int:
    """シーンに含まれる操作を SEQ_NO の順に実行し、実行した操作の数を返す。

    途中で失敗したら(オフライン・動作中など)、そこで止めてエラーを返す。
    それまでに実行した操作は元に戻さない(Issue #18 で確定)。
    """
    scene = session.get(Scene, scene_id)
    if scene is None:
        raise not_found(f"scene {scene_id} not found")
    for action in scene.actions:
        device_service.apply_changes(action.device_id, action.action, source="scene")
    broker.publish("scene_done", {"scene_id": scene_id})
    return len(scene.actions)
