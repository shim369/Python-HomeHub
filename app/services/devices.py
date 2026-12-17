"""家電の状態管理(設計書 7章)。

ドライバ(drivers/)が計算した状態の変化を、DB に保存し(DEVICES・DEVICE_STATE_LOGS)、
SSE で画面に知らせる(7.3)。シミュレータの1秒ごとの更新(tick)もここから呼ぶ。

    API / シーン ──apply_changes──▶ DeviceService ──▶ DeviceDriver.apply
    シミュレータ ──────tick────────▶ DeviceService ──▶ DeviceDriver.tick
                                          │
                                          ├─▶ DB(STATE_JSON・UPDATED_AT・履歴)
                                          └─▶ EventBroker(SSE の device_state)
"""

import asyncio
import contextlib
import logging
import threading
from collections.abc import Callable
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.clock import now_jst
from app.db.models import Device, DeviceStateLog
from app.drivers.base import DeviceDriver
from app.drivers.simulator import (
    AirconSimulator,
    CurtainSimulator,
    DoorbellSimulator,
    LightSimulator,
)
from app.errors import device_offline, not_found
from app.schemas.device_state import validate_state_change
from app.services.events import EventBroker
from app.services.notifications import create_notification

logger = logging.getLogger("app.devices")

TICK_INTERVAL_SEC = 1.0  # 7.2 1秒ごと

# ドアホンが鳴ったときの通知(7.2 alert)。文言は Issue #28 で確定
DOORBELL_MESSAGE = "ドアホンが鳴りました"

SIMULATORS: dict[str, type[DeviceDriver]] = {
    "light": LightSimulator,
    "aircon": AirconSimulator,
    "curtain": CurtainSimulator,
    "doorbell": DoorbellSimulator,
}


def create_driver(device: Device) -> DeviceDriver:
    """家電の種類からドライバを選ぶ(7章冒頭)。"""
    if device.device_type not in SIMULATORS:
        raise ValueError(f"unknown device type: {device.device_type}")
    return SIMULATORS[device.device_type](device.device_id, device.state)


class DeviceService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        broker: EventBroker,
        drivers: dict[str, DeviceDriver],
        clock: Callable[[], datetime] = now_jst,
    ):
        """DB のセッション、イベントの配信先、家電ごとのドライバ、時計を受け取る。"""
        self._session_factory = session_factory
        self._broker = broker
        self._drivers = drivers
        self._clock = clock
        # API のスレッドとシミュレータが同時に同じ家電を変えないようにする
        self._lock = threading.RLock()

    @classmethod
    def load(
        cls,
        session_factory: sessionmaker[Session],
        broker: EventBroker,
        clock: Callable[[], datetime] = now_jst,
    ) -> "DeviceService":
        """DB の家電ごとにドライバを作る。"""
        with session_factory() as session:
            devices = session.scalars(select(Device)).all()
            drivers = {d.device_id: create_driver(d) for d in devices}
        return cls(session_factory, broker, drivers, clock)

    def get_driver(self, device_id: str) -> DeviceDriver:
        """家電のドライバを返す。なければ 404 NOT_FOUND。"""
        try:
            return self._drivers[device_id]
        except KeyError:
            raise not_found(f"device {device_id} not found") from None

    def apply_changes(self, device_id: str, changes: Any, source: str) -> Device:
        """家電の状態を変更する。変更後の家電を返す。

        source は DEVICE_STATE_LOGS.SOURCE(user / scene / remote)。
        エラー: 404 NOT_FOUND / 503 DEVICE_OFFLINE / 400 VALIDATION_ERROR / 409 DEVICE_BUSY
        """
        with self._lock, self._session_factory() as session:
            device = session.get(Device, device_id)
            if device is None:
                raise not_found(f"device {device_id} not found")
            if not device.online:
                raise device_offline(f"device {device_id} is offline")
            validated = validate_state_change(device.device_type, changes)
            diff = self.get_driver(device_id).apply(validated)
            if diff:
                self._save(session, device, diff, source)
            return device

    def ring_doorbell(self, device_id: str) -> Device:
        """ドアホンを鳴らす(7.2 の開発用API から使う予定)。"""
        with self._lock, self._session_factory() as session:
            device = session.get(Device, device_id)
            driver = self._drivers.get(device_id)
            if device is None or not isinstance(driver, DoorbellSimulator):
                raise not_found(f"doorbell {device_id} not found")
            diff = driver.ring(self._clock())
            self._save(session, device, diff, "simulator")
            return device

    def set_online(self, device_id: str, online: bool) -> Device:
        """家電をオンライン・オフラインにする(7.2「障害を発生させる」。開発用API #42)。

        SSE の device_state に online を入れて画面に知らせる(5.2 に online を足した。Q-UI-04)。
        """
        with self._lock, self._session_factory() as session:
            device = session.get(Device, device_id)
            if device is None:
                raise not_found(f"device {device_id} not found")
            now = self._clock()
            device.online = online
            device.updated_at = now
            session.commit()
            self._broker.publish(
                "device_state",
                {"id": device_id, "online": online, "state": {}, "updated_at": now},
            )
            return device

    def reset_states(self, initial: dict[str, dict[str, Any]]) -> None:
        """家電の状態を初期状態に戻し、オンラインにする(SEC-11 demo の1時間ごとのリセット)。

        ドライバも初期状態で作り直す(動作中のカーテンも止まる)。変わった家電は SSE で知らせる。
        履歴には残さない(利用者の操作ではないため)。
        """
        now = self._clock()
        with self._lock, self._session_factory() as session:
            for device_id, state in initial.items():
                device = session.get(Device, device_id)
                driver = self._drivers.get(device_id)
                if device is None or driver is None:
                    continue
                self._drivers[device_id] = type(driver)(device_id, state)
                if device.state == state and device.online:
                    continue
                device.state = dict(state)
                device.online = True
                device.updated_at = now
                self._broker.publish(
                    "device_state",
                    {"id": device_id, "online": True, "state": dict(state), "updated_at": now},
                )
            session.commit()

    def tick(self) -> None:
        """全家電の状態を1秒分進める(7.2)。"""
        now = self._clock()
        with self._lock, self._session_factory() as session:
            for device_id, driver in self._drivers.items():
                diff = driver.tick(now)
                if not diff:
                    continue
                device = session.get(Device, device_id)
                if device is not None:
                    self._save(session, device, diff, "simulator")

    def _save(self, session: Session, device: Device, diff: dict[str, Any], source: str) -> None:
        """ドライバの状態を DB に保存し、履歴を残して、SSE で画面に知らせる。

        ドアホンが鳴ったときは alert の通知も作る。
        """
        now = self._clock()
        device.state = self._drivers[device.device_id].state
        device.updated_at = now
        session.add(
            DeviceStateLog(device_id=device.device_id, changed=diff, source=source, created_at=now)
        )
        session.commit()
        # 5.2 の例に合わせ、state には変わった項目だけを入れる(Issue #17 で確定)
        self._broker.publish(
            "device_state", {"id": device.device_id, "state": diff, "updated_at": now}
        )
        if device.device_type == "doorbell" and "last_ring_at" in diff:
            create_notification(
                session,
                self._broker,
                device_id=device.device_id,
                level="alert",
                message=DOORBELL_MESSAGE,
                now=now,
            )

    async def run_forever(self, interval: float = TICK_INTERVAL_SEC) -> None:
        """シミュレータの定期更新。サーバの起動中ずっと動かす。"""
        while True:
            await asyncio.sleep(interval)
            try:
                await asyncio.to_thread(self.tick)
            except Exception:
                logger.exception("simulator tick failed")


@contextlib.asynccontextmanager
async def running_simulator(service: DeviceService, enabled: bool = True):
    """シミュレータの定期更新をバックグラウンドで動かし、終了時に止める。"""
    task = asyncio.create_task(service.run_forever()) if enabled else None
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
