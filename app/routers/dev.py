"""開発用 API(設計書 7.2・SEC-10、Issue #41・#42)。demo モードでは登録しない。

- POST /api/v1/dev/doorbell/ring:ドアホンを鳴らす(alert の通知が届く)
- PUT  /api/v1/dev/devices/{device_id}/online:家電をオンライン・オフラインにする(7.2 障害の発生)
"""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Device
from app.deps import get_device_service, get_session
from app.errors import not_found
from app.routers.devices import to_device_out
from app.schemas.devices import DeviceOut
from app.services.devices import DeviceService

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
