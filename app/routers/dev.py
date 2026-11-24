"""開発用 API(設計書 7.2・SEC-10、Issue #41・#42)。demo モードでは登録しない。

- POST /api/v1/dev/doorbell/ring:ドアホンを鳴らす(alert の通知が届く)
- PUT  /api/v1/dev/devices/{device_id}/online:家電をオンライン・オフラインにする(7.2 障害の発生)
- POST /api/v1/dev/reset:すべてを初期状態に戻す(結合テストの前準備。docs/questions.md Q-IT-01)
"""

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.db import seed_data
from app.db.models import Device, PairedClient, Setting
from app.deps import get_device_service, get_session
from app.errors import not_found
from app.routers.devices import to_device_out
from app.schemas.devices import DeviceOut
from app.services.devices import DeviceService
from app.services.maintenance import reset_demo

router = APIRouter(prefix="/dev", tags=["dev"])


class OnlineIn(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    online: bool


@router.post("/doorbell/ring", response_model=DeviceOut, summary="開発用 ドアホンを鳴らす")
def ring(
    session: Session = Depends(get_session), service: DeviceService = Depends(get_device_service)
) -> DeviceOut:
    """最初のドアホンを鳴らす。alert の通知が作られ、SSE で画面に届く。"""
    doorbell = session.scalars(select(Device).where(Device.device_type == "doorbell")).first()
    if doorbell is None:
        raise not_found("doorbell not found")
    return to_device_out(service.ring_doorbell(doorbell.device_id), service)


@router.put(
    "/devices/{device_id}/online", response_model=DeviceOut, summary="開発用 家電をオフラインにする"
)
def set_online(
    device_id: str, body: OnlineIn, service: DeviceService = Depends(get_device_service)
) -> DeviceOut:
    """家電をオンライン・オフラインにする。オフラインの家電の操作は 503 DEVICE_OFFLINE。"""
    return to_device_out(service.set_online(device_id, body.online), service)


@router.post("/reset", status_code=204, summary="開発用 すべてを初期状態に戻す")
def reset(request: Request) -> Response:
    """家電・シーン・通知(demo の1時間ごとのリセットと同じ)に加えて、表示設定・接続中の端末・
    発行中の PIN・回数制限も初期状態に戻す。結合テスト(tests/e2e)が各テストの前に呼ぶ。"""
    state = request.app.state
    reset_demo(state.session_factory, state.device_service)
    with state.session_factory() as session:
        session.execute(delete(PairedClient))
        setting = session.get(Setting, seed_data.SETTINGS["SETTING_ID"])
        setting.font_size = seed_data.SETTINGS["FONT_SIZE_CD"]
        setting.high_contrast = seed_data.SETTINGS["HIGH_CONTRAST_FLG"]
        setting.reduce_motion = seed_data.SETTINGS["REDUCE_MOTION_FLG"]
        session.commit()
    state.pairing.clear_pin()
    for limiter in (state.update_limiter, state.pin_limiter, state.command_limiter):
        limiter.clear()
    return Response(status_code=204)
