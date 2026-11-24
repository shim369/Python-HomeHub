"""PCのシミュレーション(設計書 7.2「PC(demoモード)」、テスト用)。

- 音量とミュートは値だけを保持する
- CPU・メモリは一定の範囲でゆらがせる(取得間隔は 7.5 の実機と同じ2秒)
- ネットワークは常につながっている(network=true。Issue #51)
- コマンドは受け付けるだけで何もしない(履歴への記録は API-10 を作るときに DeviceService で行う)
"""

import random
from datetime import datetime, timedelta
from typing import Any

from app.drivers.base import DeviceDriver
from app.errors import validation_error

# 5.2 の例にある capabilities。シミュレーションではすべて使える
CAPABILITIES = ["volume", "slide", "app_launch", "sleep"]

# 5.2 API-10 で受け付けるコマンド
COMMANDS = {"slide_next", "slide_prev", "slide_end", "app_launch", "sleep"}

# ゆらがせる範囲(Issue #26 で確定)
CPU_RANGE = (5.0, 30.0)
MEMORY_RANGE = (50.0, 70.0)
METRICS_INTERVAL = timedelta(seconds=2)  # 7.5 2秒ごと


class PcSimulatedDriver(DeviceDriver):
    device_type = "pc"

    def __init__(self, device_id: str, state: dict[str, Any], rng: random.Random | None = None):
        """乱数(テストで固定するため差し替えられる)とコマンドの記録を用意する。"""
        super().__init__(device_id, state)
        self._rng = rng or random.Random()
        self._last_metrics_at: datetime | None = None
        self.executed_commands: list[tuple[str, dict[str, Any]]] = []

    def capabilities(self) -> list[str]:
        """使える操作の一覧を返す。シミュレーションではすべて使える。"""
        return list(CAPABILITIES)

    def apply(self, changes: dict[str, Any]) -> dict[str, Any]:
        """音量・ミュートを変える。CPU・メモリは読み取りのみなので 400 にする。"""
        # cpu_percent・memory_percent・network は読み取りのみ(7.1)
        if {"cpu_percent", "memory_percent", "network"} & changes.keys():
            raise validation_error("cpu_percent, memory_percent and network are read-only")
        return self._update(changes)

    def tick(self, now: datetime) -> dict[str, Any]:
        """2秒ごとに、CPU・メモリの使用率を決めた範囲の中でゆらがせる。"""
        if self._last_metrics_at is not None and now - self._last_metrics_at < METRICS_INTERVAL:
            return {}
        self._last_metrics_at = now
        return self._update(
            {
                "cpu_percent": round(self._rng.uniform(*CPU_RANGE), 1),
                "memory_percent": round(self._rng.uniform(*MEMORY_RANGE), 1),
                "network": True,
            }
        )

    def run_command(self, command: str, params: dict[str, Any]) -> None:
        """コマンドを受け付けて記録するだけで、何もしない。未定義のコマンドは 400。"""
        if command not in COMMANDS:
            raise validation_error(f"unknown command: {command}")
        self.executed_commands.append((command, dict(params)))
