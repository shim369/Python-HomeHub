"""API-02・03・04・10・14 家電(設計書 5.1・5.2)。"""

from typing import Any

from fastapi import APIRouter, Body, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import AppShortcut, Device
from app.deps import get_device_service, get_session
from app.errors import not_found
from app.schemas.commands import CommandIn, CommandOut
from app.schemas.common import ErrorOut
from app.schemas.devices import AppOut, DeviceOut
from app.security import client_host
from app.services.devices import DeviceService

router = APIRouter(tags=["devices"])

ERRORS = {404: {"model": ErrorOut}}


def to_device_out(device: Device, service: DeviceService) -> DeviceOut:
    """DB の家電を、API で返す形(DeviceOut)に変える。PC のときだけ capabilities を付ける。"""
    return DeviceOut(
        id=device.device_id,
        name=device.name,
        type=device.device_type,
        room_id=device.room_id,
        online=device.online,
        state=device.state,
        capabilities=service.capabilities(device.device_id) if device.device_type == "pc" else None,
        updated_at=device.updated_at,
    )


def get_device_or_404(session: Session, device_id: str) -> Device:
    """家電を DB から取り出す。なければ 404 NOT_FOUND。"""
    device = session.get(Device, device_id)
    if device is None:
        raise not_found(f"device {device_id} not found")
    return device


@router.get(
    "/devices",
    response_model=list[DeviceOut],
    summary="API-02 家電の一覧と現在の状態",
)
def list_devices(
    room_id: str | None = None,
    session: Session = Depends(get_session),
    service: DeviceService = Depends(get_device_service),
) -> list[DeviceOut]:
    """API-02 家電の一覧と現在の状態を返す。room_id を指定するとその部屋だけ。"""
    query = select(Device).order_by(Device.sort_no)
    if room_id is not None:
        # 存在しない部屋IDは空の一覧を返す(Issue #13 で確定)
        query = query.where(Device.room_id == room_id)
    return [to_device_out(d, service) for d in session.scalars(query).all()]


@router.get(
    "/devices/{device_id}",
    response_model=DeviceOut,
    responses=ERRORS,
    summary="API-03 家電1台の詳細と状態",
)
def get_device(
    device_id: str,
    session: Session = Depends(get_session),
    service: DeviceService = Depends(get_device_service),
) -> DeviceOut:
    """API-03 家電1台の詳細と現在の状態を返す。"""
    return to_device_out(get_device_or_404(session, device_id), service)


@router.patch(
    "/devices/{device_id}/state",
    response_model=DeviceOut,
    status_code=200,
    summary="API-04 家電の状態を変更",
)
def update_device_state(
    device_id: str,
    request: Request,
    changes: dict[str, Any] = Body(...),
    service: DeviceService = Depends(get_device_service),
) -> DeviceOut:
    """API-04 家電の状態を変更する。変える項目だけを受け取り、変更後の家電全体を返す。

    履歴の SOURCE は、TV(PC 自身)からなら user、ペアリングしたスマホからなら remote(6.2)。
    """
    device = service.apply_changes(device_id, changes, source=request.state.source)
    return to_device_out(device, service)


# スリープ・アプリ起動は 1 分に 3 回まで(SEC-06)
LIMITED_COMMANDS = {"sleep", "app_launch"}


@router.post(
    "/devices/{device_id}/commands",
    response_model=CommandOut,
    status_code=202,
    responses={
        400: {"model": ErrorOut},
        403: {"model": ErrorOut},
        429: {"model": ErrorOut},
        503: {"model": ErrorOut},
    },
    summary="API-10 コマンドの実行(スライド送り・アプリ起動・スリープ)",
)
def run_command(
    device_id: str,
    body: CommandIn,
    request: Request,
    service: DeviceService = Depends(get_device_service),
) -> CommandOut:
    """API-10 PC にコマンドを送る。受け付けたら 202 と {"accepted": true} を返す。"""
    if body.command in LIMITED_COMMANDS:
        request.app.state.command_limiter.check(
            client_host(request) or "unknown", "too many commands"
        )
    service.run_command(device_id, body.command, body.params, source=request.state.source)
    return CommandOut(accepted=True)


@router.get(
    "/devices/{device_id}/apps",
    response_model=list[AppOut],
    responses=ERRORS,
    summary="API-14 起動を許可したアプリの一覧(PCのみ)",
)
def list_apps(device_id: str, session: Session = Depends(get_session)) -> list[AppOut]:
    """API-14 PC で起動を許可したアプリの一覧を返す。PC 以外は 404。"""
    device = get_device_or_404(session, device_id)
    if device.device_type != "pc":
        # PC 以外は 404(Issue #15 で確定)
        raise not_found(f"device {device_id} is not a pc")
    apps = session.scalars(
        select(AppShortcut).where(AppShortcut.device_id == device_id).order_by(AppShortcut.sort_no)
    ).all()
    return [AppOut(id=a.app_id, name=a.name) for a in apps]
