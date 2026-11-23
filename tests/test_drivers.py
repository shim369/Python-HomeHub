"""家電シミュレータ・PCのシミュレーション(7.1・7.2)のテスト。"""

import random
from datetime import timedelta

import pytest

from app.drivers.base import DeviceDriver
from app.drivers.pc_simulated import CPU_RANGE, MEMORY_RANGE, PcSimulatedDriver
from app.drivers.simulator import (
    AIRCON_INITIAL_ROOM_TEMP,
    AirconSimulator,
    CurtainSimulator,
    DoorbellSimulator,
    LightSimulator,
)
from app.errors import AppError
from tests.conftest import FakeClock


def assert_app_error(exc_info, status: int, code: str) -> None:
    """AppError の HTTP ステータスと code が期待どおりかを確かめる。"""
    assert exc_info.value.status == status
    assert exc_info.value.code == code


class TestBase:
    def test_state_is_copy(self):
        """state を書き換えても、ドライバの中の状態は変わらない。"""
        d = LightSimulator("l", {"power": False, "brightness": 50})
        d.state["power"] = True
        assert d.state["power"] is False

    def test_default_capabilities_tick_and_command(self, clock):
        """既定では capabilities は空、tick は変化なし、コマンドは 503 PC_CONTROL_UNAVAILABLE。"""
        d = LightSimulator("l", {"power": False, "brightness": 50})
        assert d.capabilities() == []
        assert d.tick(clock()) == {}
        with pytest.raises(AppError) as e:
            d.run_command("sleep", {})
        assert_app_error(e, 503, "PC_CONTROL_UNAVAILABLE")

    def test_is_abstract(self):
        """DeviceDriver はそのままでは作れない(apply の実装が必要)。"""
        with pytest.raises(TypeError):
            DeviceDriver("x", {})  # type: ignore[abstract]


class TestLight:
    def test_apply_returns_only_changed_fields(self):
        """照明は、実際に変わった項目だけを返す。"""
        d = LightSimulator("l", {"power": False, "brightness": 50})
        assert d.apply({"power": True, "brightness": 50}) == {"power": True}
        assert d.apply({"power": True}) == {}


class TestAircon:
    STATE = {"power": True, "mode": "cool", "target_temp": 26.0, "current_temp": 27.5}

    def test_approaches_target_every_30_seconds(self, clock: FakeClock):
        """運転中は30秒ごとに0.5℃ずつ設定温度へ近づき、着いたら止まる。"""
        d = AirconSimulator("ac", self.STATE)
        assert d.tick(clock()) == {}  # 最初の tick は基準時刻を決めるだけ
        clock.advance(29)
        assert d.tick(clock()) == {}
        clock.advance(1)
        assert d.tick(clock()) == {"current_temp": 27.0}
        clock.advance(30)
        assert d.tick(clock()) == {"current_temp": 26.5}
        clock.advance(30)
        assert d.tick(clock()) == {"current_temp": 26.0}
        clock.advance(30)
        assert d.tick(clock()) == {}  # 到達したら変わらない

    def test_heating_moves_up(self, clock: FakeClock):
        """室温より設定温度が高いときは、室温が上がる。"""
        d = AirconSimulator("ac", {**self.STATE, "target_temp": 28.0})
        d.tick(clock())
        clock.advance(30)
        assert d.tick(clock()) == {"current_temp": 28.0}

    def test_stopped_returns_to_initial_room_temp(self, clock: FakeClock):
        """停止中は、室温の初期値(27.5℃)に向けて上がる。"""
        d = AirconSimulator("ac", {**self.STATE, "power": False, "current_temp": 26.5})
        d.tick(clock())
        clock.advance(30)
        assert d.tick(clock()) == {"current_temp": 27.0}
        clock.advance(30)
        assert d.tick(clock()) == {"current_temp": AIRCON_INITIAL_ROOM_TEMP}

    def test_stopped_cools_down_to_initial_room_temp(self, clock: FakeClock):
        """停止中は、室温の初期値に向けて下がる。"""
        d = AirconSimulator("ac", {**self.STATE, "power": False, "current_temp": 28.5})
        d.tick(clock())
        clock.advance(30)
        assert d.tick(clock()) == {"current_temp": 28.0}

    def test_apply(self):
        """変わった項目(設定温度)だけを返す。"""
        d = AirconSimulator("ac", self.STATE)
        assert d.apply({"target_temp": 25.5, "mode": "cool"}) == {"target_temp": 25.5}

    def test_current_temp_is_read_only(self):
        """室温(current_temp)は変えられない。"""
        with pytest.raises(AppError) as e:
            AirconSimulator("ac", self.STATE).apply({"current_temp": 20.0})
        assert_app_error(e, 400, "VALIDATION_ERROR")


class TestCurtain:
    def test_moves_10_percent_per_second(self, clock):
        """1秒に10%ずつ動き、着いたら moving=false になる。"""
        d = CurtainSimulator("c", {"position": 100, "moving": False})
        assert d.apply({"position": 75}) == {"moving": True}
        assert d.tick(clock()) == {"position": 90}
        assert d.tick(clock()) == {"position": 80}
        assert d.tick(clock()) == {"position": 75, "moving": False}
        assert d.tick(clock()) == {}

    def test_opens(self, clock):
        """閉じた状態から開ける方向にも動く。"""
        d = CurtainSimulator("c", {"position": 0, "moving": False})
        d.apply({"position": 10})
        assert d.tick(clock()) == {"position": 10, "moving": False}

    def test_busy_while_moving(self):
        """動いている最中の新しい命令は 409 DEVICE_BUSY。"""
        d = CurtainSimulator("c", {"position": 0, "moving": False})
        d.apply({"position": 100})
        with pytest.raises(AppError) as e:
            d.apply({"position": 50})
        assert_app_error(e, 409, "DEVICE_BUSY")

    def test_same_position_does_nothing(self):
        """今と同じ位置を指定しても動かない。"""
        d = CurtainSimulator("c", {"position": 50, "moving": False})
        assert d.apply({"position": 50}) == {}

    def test_moving_state_is_reset_on_load(self):
        """動作中のまま読み込んだ場合は、止まった状態から始める。"""
        assert CurtainSimulator("c", {"position": 30, "moving": True}).state["moving"] is False


class TestDoorbell:
    def test_cannot_be_operated(self):
        """ドアホンは操作できない(400)。"""
        with pytest.raises(AppError) as e:
            DoorbellSimulator("d", {"last_ring_at": None}).apply({"x": 1})
        assert_app_error(e, 400, "VALIDATION_ERROR")

    def test_ring(self, clock):
        """鳴らすと last_ring_at がその時刻(+09:00)になる。"""
        d = DoorbellSimulator("d", {"last_ring_at": None})
        assert d.ring(clock()) == {"last_ring_at": "2026-11-18T09:00:00+09:00"}

    def test_no_auto_ring_by_default(self, clock):
        """間隔を指定しなければ、時間が経っても自動では鳴らない(#25)。"""
        d = DoorbellSimulator("d", {"last_ring_at": None})
        clock.advance(3600)
        assert d.tick(clock()) == {}

    def test_auto_ring_interval(self, clock: FakeClock):
        """間隔を指定すると、その間隔ごとに鳴る。"""
        d = DoorbellSimulator("d", {"last_ring_at": None}, ring_interval=timedelta(seconds=60))
        assert d.tick(clock()) == {}
        clock.advance(59)
        assert d.tick(clock()) == {}
        clock.advance(1)
        assert "last_ring_at" in d.tick(clock())
        clock.advance(1)
        assert d.tick(clock()) == {}


class TestPcSimulated:
    STATE = {"volume": 40, "muted": False, "cpu_percent": 0.0, "memory_percent": 0.0}

    def test_capabilities(self):
        """シミュレーションではすべての操作が使える。"""
        assert PcSimulatedDriver("pc", self.STATE).capabilities() == [
            "volume",
            "slide",
            "app_launch",
            "sleep",
        ]

    def test_volume_and_mute(self):
        """音量とミュートを変えられる。"""
        d = PcSimulatedDriver("pc", self.STATE)
        assert d.apply({"volume": 55, "muted": True}) == {"volume": 55, "muted": True}

    def test_metrics_are_read_only(self):
        """CPU・メモリの使用率は変えられない。"""
        with pytest.raises(AppError) as e:
            PcSimulatedDriver("pc", self.STATE).apply({"cpu_percent": 1.0})
        assert_app_error(e, 400, "VALIDATION_ERROR")

    def test_metrics_fluctuate_every_2_seconds_within_range(self, clock: FakeClock):
        """CPU・メモリは2秒ごとに、決めた範囲の中で変わる。"""
        d = PcSimulatedDriver("pc", self.STATE, rng=random.Random(0))
        first = d.tick(clock())
        assert CPU_RANGE[0] <= first["cpu_percent"] <= CPU_RANGE[1]
        assert MEMORY_RANGE[0] <= first["memory_percent"] <= MEMORY_RANGE[1]
        clock.advance(1)
        assert d.tick(clock()) == {}
        clock.advance(1)
        assert d.tick(clock()) != {}

    def test_commands_are_accepted_and_do_nothing(self):
        """コマンドは記録されるだけで、状態は変わらない。"""
        d = PcSimulatedDriver("pc", self.STATE)
        d.run_command("app_launch", {"app_id": "keynote"})
        assert d.executed_commands == [("app_launch", {"app_id": "keynote"})]
        assert d.state == self.STATE

    def test_unknown_command_rejected(self):
        """未定義のコマンドは 400(SEC-05)。"""
        with pytest.raises(AppError) as e:
            PcSimulatedDriver("pc", self.STATE).run_command("rm -rf /", {})
        assert_app_error(e, 400, "VALIDATION_ERROR")
