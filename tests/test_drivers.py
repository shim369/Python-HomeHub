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
    assert exc_info.value.status == status
    assert exc_info.value.code == code


class TestBase:
    def test_state_is_copy(self):
        d = LightSimulator("l", {"power": False, "brightness": 50})
        d.state["power"] = True
        assert d.state["power"] is False

    def test_default_capabilities_tick_and_command(self, clock):
        d = LightSimulator("l", {"power": False, "brightness": 50})
        assert d.capabilities() == []
        assert d.tick(clock()) == {}
        with pytest.raises(AppError) as e:
            d.run_command("sleep", {})
        assert_app_error(e, 503, "PC_CONTROL_UNAVAILABLE")

    def test_is_abstract(self):
        with pytest.raises(TypeError):
            DeviceDriver("x", {})  # type: ignore[abstract]


class TestLight:
    def test_apply_returns_only_changed_fields(self):
        d = LightSimulator("l", {"power": False, "brightness": 50})
        assert d.apply({"power": True, "brightness": 50}) == {"power": True}
        assert d.apply({"power": True}) == {}


class TestAircon:
    STATE = {"power": True, "mode": "cool", "target_temp": 26.0, "current_temp": 27.5}

    def test_approaches_target_every_30_seconds(self, clock: FakeClock):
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
        d = AirconSimulator("ac", {**self.STATE, "target_temp": 28.0})
        d.tick(clock())
        clock.advance(30)
        assert d.tick(clock()) == {"current_temp": 28.0}

    def test_stopped_returns_to_initial_room_temp(self, clock: FakeClock):
        d = AirconSimulator("ac", {**self.STATE, "power": False, "current_temp": 26.5})
        d.tick(clock())
        clock.advance(30)
        assert d.tick(clock()) == {"current_temp": 27.0}
        clock.advance(30)
        assert d.tick(clock()) == {"current_temp": AIRCON_INITIAL_ROOM_TEMP}

    def test_stopped_cools_down_to_initial_room_temp(self, clock: FakeClock):
        d = AirconSimulator("ac", {**self.STATE, "power": False, "current_temp": 28.5})
        d.tick(clock())
        clock.advance(30)
        assert d.tick(clock()) == {"current_temp": 28.0}

    def test_apply(self):
        d = AirconSimulator("ac", self.STATE)
        assert d.apply({"target_temp": 25.5, "mode": "cool"}) == {"target_temp": 25.5}

    def test_current_temp_is_read_only(self):
        with pytest.raises(AppError) as e:
            AirconSimulator("ac", self.STATE).apply({"current_temp": 20.0})
        assert_app_error(e, 400, "VALIDATION_ERROR")


class TestCurtain:
    def test_moves_10_percent_per_second(self, clock):
        d = CurtainSimulator("c", {"position": 100, "moving": False})
        assert d.apply({"position": 75}) == {"moving": True}
        assert d.tick(clock()) == {"position": 90}
        assert d.tick(clock()) == {"position": 80}
        assert d.tick(clock()) == {"position": 75, "moving": False}
        assert d.tick(clock()) == {}

    def test_opens(self, clock):
        d = CurtainSimulator("c", {"position": 0, "moving": False})
        d.apply({"position": 10})
        assert d.tick(clock()) == {"position": 10, "moving": False}

    def test_busy_while_moving(self):
        d = CurtainSimulator("c", {"position": 0, "moving": False})
        d.apply({"position": 100})
        with pytest.raises(AppError) as e:
            d.apply({"position": 50})
        assert_app_error(e, 409, "DEVICE_BUSY")

    def test_same_position_does_nothing(self):
        d = CurtainSimulator("c", {"position": 50, "moving": False})
        assert d.apply({"position": 50}) == {}

    def test_moving_state_is_reset_on_load(self):
        assert CurtainSimulator("c", {"position": 30, "moving": True}).state["moving"] is False


class TestDoorbell:
    def test_cannot_be_operated(self):
        with pytest.raises(AppError) as e:
            DoorbellSimulator("d", {"last_ring_at": None}).apply({"x": 1})
        assert_app_error(e, 400, "VALIDATION_ERROR")

    def test_ring(self, clock):
        d = DoorbellSimulator("d", {"last_ring_at": None})
        assert d.ring(clock()) == {"last_ring_at": "2026-11-18T09:00:00+09:00"}

    def test_no_auto_ring_by_default(self, clock):
        d = DoorbellSimulator("d", {"last_ring_at": None})
        clock.advance(3600)
        assert d.tick(clock()) == {}

    def test_auto_ring_interval(self, clock: FakeClock):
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
        assert PcSimulatedDriver("pc", self.STATE).capabilities() == [
            "volume",
            "slide",
            "app_launch",
            "sleep",
        ]

    def test_volume_and_mute(self):
        d = PcSimulatedDriver("pc", self.STATE)
        assert d.apply({"volume": 55, "muted": True}) == {"volume": 55, "muted": True}

    def test_metrics_are_read_only(self):
        with pytest.raises(AppError) as e:
            PcSimulatedDriver("pc", self.STATE).apply({"cpu_percent": 1.0})
        assert_app_error(e, 400, "VALIDATION_ERROR")

    def test_metrics_fluctuate_every_2_seconds_within_range(self, clock: FakeClock):
        d = PcSimulatedDriver("pc", self.STATE, rng=random.Random(0))
        first = d.tick(clock())
        assert CPU_RANGE[0] <= first["cpu_percent"] <= CPU_RANGE[1]
        assert MEMORY_RANGE[0] <= first["memory_percent"] <= MEMORY_RANGE[1]
        clock.advance(1)
        assert d.tick(clock()) == {}
        clock.advance(1)
        assert d.tick(clock()) != {}

    def test_commands_are_accepted_and_do_nothing(self):
        d = PcSimulatedDriver("pc", self.STATE)
        d.run_command("app_launch", {"app_id": "keynote"})
        assert d.executed_commands == [("app_launch", {"app_id": "keynote"})]
        assert d.state == self.STATE

    def test_unknown_command_rejected(self):
        with pytest.raises(AppError) as e:
            PcSimulatedDriver("pc", self.STATE).run_command("rm -rf /", {})
        assert_app_error(e, 400, "VALIDATION_ERROR")
