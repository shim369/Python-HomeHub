"""DeviceDriver インターフェース(設計書 2.1・7章)。

家電の操作はすべてこのインターフェースを通して行う。シミュレータ(simulator.py)、
PCのシミュレーション(pc_simulated.py)、PC操作ドライバ(pc_macos.py、後のフェーズ)が
これを実装し、画面とAPIはどのドライバかを意識しない。

ドライバはメモリ上に家電の現在の状態を持つ。DBへの保存とSSEでの通知は
services/devices.py の DeviceService が行い、ドライバは状態の計算だけを受け持つ。
"""

from abc import ABC, abstractmethod
from datetime import datetime
from typing import Any, ClassVar

from app.errors import pc_control_unavailable


class DeviceDriver(ABC):
    #: DEVICES.DEVICE_TYPE の値(light / aircon / curtain / doorbell / pc)
    device_type: ClassVar[str]

    def __init__(self, device_id: str, state: dict[str, Any]):
        """家電の ID と、DB から読んだ現在の状態を受け取る。"""
        self.device_id = device_id
        self._state: dict[str, Any] = dict(state)

    @property
    def state(self) -> dict[str, Any]:
        """現在の状態のコピー。"""
        return dict(self._state)

    def capabilities(self) -> list[str]:
        """使える操作の一覧(5.2)。PC以外は空。"""
        return []

    @abstractmethod
    def apply(self, changes: dict[str, Any]) -> dict[str, Any]:
        """状態を変更する。

        changes は schemas/device_state.py で検査済みの値(変える項目だけ)。
        実際に変わった項目だけを返す。変化がなければ空の dict。
        """

    def tick(self, now: datetime) -> dict[str, Any]:
        """1秒ごとに呼ばれ、状態を進める(7.2)。変わった項目だけを返す。"""
        return {}

    def run_command(self, command: str, params: dict[str, Any]) -> None:
        """コマンド(API-10)を実行する。既定ではどのコマンドも実行できない。"""
        raise pc_control_unavailable(f"{self.device_type} does not support commands")

    def _update(self, values: dict[str, Any]) -> dict[str, Any]:
        """状態を更新し、実際に値が変わった項目だけを返す。"""
        diff = {k: v for k, v in values.items() if self._state.get(k) != v}
        self._state.update(diff)
        return diff
