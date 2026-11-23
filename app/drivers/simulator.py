"""照明・エアコン・カーテン・ドアホンのシミュレータ(設計書 7.1・7.2)。"""

from datetime import datetime, timedelta
from typing import Any

from app.drivers.base import DeviceDriver
from app.errors import device_busy, validation_error

# 7.2「停止中は室温の初期値に戻っていく」の初期値。
# 5.2 の例と初期データの current_temp に合わせて 27.5℃(Issue #24 で確定)
AIRCON_INITIAL_ROOM_TEMP = 27.5
AIRCON_STEP_TEMP = 0.5  # 7.2 0.5℃ずつ
AIRCON_STEP_INTERVAL = timedelta(seconds=30)  # 7.2 30秒で
CURTAIN_STEP = 10  # 7.2 1秒に10%ずつ


class LightSimulator(DeviceDriver):
    """照明。power / brightness。時間で変化する項目はない。"""

    device_type = "light"

    def apply(self, changes: dict[str, Any]) -> dict[str, Any]:
        """電源・明るさを、送られた値に変える。"""
        return self._update(changes)


class AirconSimulator(DeviceDriver):
    """エアコン。運転中は current_temp が target_temp に向けて30秒で0.5℃ずつ近づく。

    停止中は室温の初期値に向けて同じ速さで戻っていく。
    """

    device_type = "aircon"

    def __init__(self, device_id: str, state: dict[str, Any]):
        """室温を最後に動かした時刻(30秒ごとの判定に使う)を用意する。"""
        super().__init__(device_id, state)
        self._last_step_at: datetime | None = None

    def apply(self, changes: dict[str, Any]) -> dict[str, Any]:
        """電源・モード・設定温度を変える。室温は読み取りのみなので 400 にする。"""
        # current_temp は読み取りのみ。入力検査で弾いているが、念のためここでも受け付けない
        if "current_temp" in changes:
            raise validation_error("current_temp is read-only")
        return self._update(changes)

    def tick(self, now: datetime) -> dict[str, Any]:
        """30秒ごとに室温を0.5℃動かす。

        運転中は設定温度に向けて、停止中は室温の初期値に向けて近づける。
        """
        if self._last_step_at is None:
            self._last_step_at = now
            return {}
        if now - self._last_step_at < AIRCON_STEP_INTERVAL:
            return {}
        self._last_step_at = now

        goal = self._state["target_temp"] if self._state["power"] else AIRCON_INITIAL_ROOM_TEMP
        current = self._state["current_temp"]
        if current == goal:
            return {}
        if current < goal:
            new = min(current + AIRCON_STEP_TEMP, goal)
        else:
            new = max(current - AIRCON_STEP_TEMP, goal)
        return self._update({"current_temp": new})


class CurtainSimulator(DeviceDriver):
    """カーテン。1秒に10%ずつ動き、動いている間は新しい命令を 409 DEVICE_BUSY で断る。"""

    device_type = "curtain"

    def __init__(self, device_id: str, state: dict[str, Any]):
        """動作中のまま再起動した場合は、その位置で止まったものとして始める。"""
        super().__init__(device_id, {**state, "moving": False})
        self._target: int = self._state["position"]

    def apply(self, changes: dict[str, Any]) -> dict[str, Any]:
        """目標の開き具合を受け取り、動き始める(moving=true)。

        動いている最中は 409 DEVICE_BUSY。今と同じ位置なら何もしない。
        """
        if self._state["moving"]:
            raise device_busy(f"device {self.device_id} is moving")
        target = changes["position"]
        if target == self._state["position"]:
            return {}
        self._target = target
        return self._update({"moving": True})

    def tick(self, now: datetime) -> dict[str, Any]:
        """動いている間、1秒ごとに10%ずつ目標に近づけ、着いたら止める。"""
        if not self._state["moving"]:
            return {}
        position = self._state["position"]
        if position < self._target:
            position = min(position + CURTAIN_STEP, self._target)
        else:
            position = max(position - CURTAIN_STEP, self._target)
        return self._update({"position": position, "moving": position != self._target})


class DoorbellSimulator(DeviceDriver):
    """ドアホン。操作はできず、鳴ると last_ring_at が更新される。

    鳴らす方法は 7.2 の「開発用API」か「一定間隔」。開発用API はまだ作っていない。
    既定では自動では鳴らさない(Issue #25 で確定。間隔は ring_interval で渡せる)。
    """

    device_type = "doorbell"

    def __init__(
        self,
        device_id: str,
        state: dict[str, Any],
        ring_interval: timedelta | None = None,
    ):
        """自動で鳴らす間隔を受け取る。None なら自動では鳴らさない。"""
        super().__init__(device_id, state)
        self._ring_interval = ring_interval
        self._next_ring_at: datetime | None = None

    def apply(self, changes: dict[str, Any]) -> dict[str, Any]:
        """ドアホンは操作できないので、常に 400 にする。"""
        raise validation_error("doorbell has no writable fields")

    def ring(self, now: datetime) -> dict[str, Any]:
        """ドアホンを鳴らす。通知の作成は DeviceService が行う。"""
        return self._update({"last_ring_at": now.isoformat()})

    def tick(self, now: datetime) -> dict[str, Any]:
        """間隔が決まっていれば、その間隔ごとにドアホンを鳴らす。"""
        if self._ring_interval is None:
            return {}
        if self._next_ring_at is None:
            self._next_ring_at = now + self._ring_interval
            return {}
        if now < self._next_ring_at:
            return {}
        self._next_ring_at = now + self._ring_interval
        return self.ring(now)
