"""DeviceService(7章:DBへの保存・履歴・SSE通知・1秒ごとの更新)のテスト。"""

import asyncio

import pytest
from sqlalchemy import select, update

from app.db.models import Device, DeviceStateLog, Notification
from app.db.session import make_engine, make_session_factory
from app.drivers.pc_simulated import PcSimulatedDriver
from app.drivers.simulator import CurtainSimulator, LightSimulator
from app.errors import AppError
from app.services.devices import (
    DOORBELL_MESSAGE,
    DeviceService,
    create_driver,
    running_simulator,
)


@pytest.fixture
def factory(db_url):
    """マイグレーション済みの一時 DB のセッションを作る関数を返す。"""
    return make_session_factory(make_engine(db_url))


@pytest.fixture
def service(factory, broker, clock):
    """demo モードで、記録するだけのブローカーと進められる時計を使う DeviceService を返す。"""
    return DeviceService.load(factory, broker, "demo", clock=clock)


def logs(factory, device_id=None):
    """DEVICE_STATE_LOGS を記録順に返す。家電 ID を渡すとその家電だけ。"""
    with factory() as s:
        q = select(DeviceStateLog).order_by(DeviceStateLog.log_id)
        if device_id:
            q = q.where(DeviceStateLog.device_id == device_id)
        return s.scalars(q).all()


class TestCreateDriver:
    def test_simulators_by_type(self, factory):
        """照明・カーテンには、それぞれのシミュレータが選ばれる。"""
        with factory() as s:
            assert isinstance(create_driver(s.get(Device, "light-living"), "demo"), LightSimulator)
            assert isinstance(
                create_driver(s.get(Device, "curtain-bedroom"), "demo"), CurtainSimulator
            )

    @pytest.mark.parametrize(
        ("mode", "platform"), [("demo", "darwin"), ("local", "linux"), ("demo", "linux")]
    )
    def test_pc_uses_simulation_unless_local_macos(self, factory, mode, platform):
        """PC は local モードの macOS 以外ではシミュレーション(demo では使わない。SEC-10)。"""
        with factory() as s:
            driver = create_driver(s.get(Device, "pc-study"), mode, platform)
        assert isinstance(driver, PcSimulatedDriver)

    def test_pc_uses_macos_driver_in_local_mode_on_macos(self, factory, monkeypatch):
        """local モードの macOS では、実際に操作する PC 操作ドライバ(7.5)。"""
        import app.drivers.pc_macos as pc_macos

        monkeypatch.setattr(pc_macos, "accessibility_trusted", lambda: True)
        with factory() as s:
            driver = create_driver(s.get(Device, "pc-study"), "local", "darwin")
        assert isinstance(driver, pc_macos.PcMacDriver)

    def test_unknown_type(self):
        """知らない種類の家電は ValueError。"""
        device = Device(device_id="x", device_type="robot", state={})
        with pytest.raises(ValueError):
            create_driver(device, "demo")


class TestApplyChanges:
    def test_saves_state_logs_and_publishes(self, service, factory, broker, clock):
        """状態変更が DB に保存され、履歴が残り、device_state が送られる。"""
        device = service.apply_changes("ac-living", {"target_temp": 25.5}, source="scene")
        assert device.state["target_temp"] == 25.5
        assert device.updated_at == clock()
        with factory() as s:
            assert s.get(Device, "ac-living").state["target_temp"] == 25.5
        [log] = logs(factory)
        assert (log.device_id, log.changed, log.source) == (
            "ac-living",
            {"target_temp": 25.5},
            "scene",
        )
        assert broker.of("device_state") == [
            {"id": "ac-living", "state": {"target_temp": 25.5}, "updated_at": clock()}
        ]

    def test_no_change_no_log_no_event(self, service, factory, broker):
        """値が変わらなければ、履歴も残さずイベントも送らない。"""
        service.apply_changes("light-living", {"power": False}, source="user")
        assert logs(factory) == []
        assert broker.events == []

    def test_not_found(self, service):
        """存在しない家電は NOT_FOUND。"""
        with pytest.raises(AppError) as e:
            service.apply_changes("nope", {"power": True}, source="user")
        assert e.value.code == "NOT_FOUND"

    def test_offline(self, service, factory):
        """オフラインの家電は 503 DEVICE_OFFLINE。"""
        with factory() as s:
            s.execute(update(Device).where(Device.device_id == "light-living").values(online=False))
            s.commit()
        with pytest.raises(AppError) as e:
            service.apply_changes("light-living", {"power": True}, source="user")
        assert (e.value.status, e.value.code) == (503, "DEVICE_OFFLINE")

    def test_validation(self, service, broker):
        """範囲外の値は VALIDATION_ERROR で、イベントも送らない。"""
        with pytest.raises(AppError) as e:
            service.apply_changes("light-living", {"brightness": 5}, source="user")
        assert e.value.code == "VALIDATION_ERROR"
        assert broker.events == []

    def test_busy(self, service):
        """カーテンが動いている最中は DEVICE_BUSY。"""
        service.apply_changes("curtain-bedroom", {"position": 0}, source="user")
        with pytest.raises(AppError) as e:
            service.apply_changes("curtain-bedroom", {"position": 50}, source="user")
        assert e.value.code == "DEVICE_BUSY"


class TestTick:
    def test_curtain_progress_is_saved_and_logged_as_simulator(self, service, factory, broker):
        """カーテンの動きが1秒ごとに保存され、SOURCE=simulator で履歴に残る。"""
        service.apply_changes("curtain-bedroom", {"position": 80}, source="user")
        service.tick()
        service.tick()
        with factory() as s:
            assert s.get(Device, "curtain-bedroom").state == {"position": 80, "moving": False}
        sources = [(log.source, log.changed) for log in logs(factory, "curtain-bedroom")]
        assert sources == [
            ("user", {"moving": True}),
            ("simulator", {"position": 90}),
            ("simulator", {"position": 80, "moving": False}),
        ]
        states = [d["state"] for d in broker.of("device_state") if d["id"] == "curtain-bedroom"]
        assert states[-1] == {"position": 80, "moving": False}

    def test_pc_metrics_are_saved_but_not_logged(self, service, factory, broker):
        """CPU・メモリの変化は DB に保存するが、履歴には残さない(6.2)。"""
        service.tick()
        with factory() as s:
            assert s.get(Device, "pc-study").state["cpu_percent"] > 0
        assert logs(factory, "pc-study") == []
        assert any(d["id"] == "pc-study" for d in broker.of("device_state"))

    def test_skips_driver_without_db_row(self, factory, broker, clock):
        """DB にない家電のドライバは、変化があっても保存もイベントもしない。"""
        drivers = {"ghost": PcSimulatedDriver("ghost", {"volume": 1, "muted": False})}
        DeviceService(factory, broker, drivers, clock).tick()
        assert broker.events == []


class TestDoorbell:
    def test_ring_creates_alert_notification(self, service, factory, broker, clock):
        """ドアホンが鳴ると、alert の通知が保存され、SSE でも送られる。"""
        device = service.ring_doorbell("doorbell-living")
        assert device.state["last_ring_at"] == clock().isoformat()
        with factory() as s:
            [n] = s.scalars(select(Notification)).all()
        assert (n.device_id, n.level, n.message, n.read) == (
            "doorbell-living",
            "alert",
            DOORBELL_MESSAGE,
            False,
        )
        [event] = broker.of("notification")
        assert event["id"] == n.notification_id and event["level"] == "alert"

    def test_ring_unknown_or_non_doorbell(self, service):
        """存在しない家電やドアホン以外を鳴らそうとすると NOT_FOUND。"""
        for device_id in ("nope", "light-living"):
            with pytest.raises(AppError) as e:
                service.ring_doorbell(device_id)
            assert e.value.code == "NOT_FOUND"


def test_get_driver_and_capabilities(service):
    """capabilities は PC だけにあり、ない家電のドライバは NOT_FOUND。"""
    assert service.capabilities("pc-study") == ["volume", "slide", "app_launch", "sleep"]
    assert service.capabilities("light-living") == []
    assert service.capabilities("nope") == []
    with pytest.raises(AppError):
        service.get_driver("nope")


def test_background_loop_ticks_and_survives_errors(service, monkeypatch):
    """定期更新は tick で例外が起きても止まらずに続く。"""
    calls = []

    def fake_tick():
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("boom")

    monkeypatch.setattr(service, "tick", fake_tick)

    async def main():
        task = asyncio.create_task(service.run_forever(interval=0.01))
        while len(calls) < 3:
            await asyncio.sleep(0.01)
        task.cancel()

    asyncio.run(main())
    assert len(calls) >= 3


def test_running_simulator_starts_and_stops(service, monkeypatch):
    """enabled=True なら定期更新が動き、False なら動かない。"""
    calls = []
    monkeypatch.setattr(service, "tick", lambda: calls.append(1))

    async def main(enabled):
        async with running_simulator(service, enabled=enabled):
            await asyncio.sleep(1.1)

    asyncio.run(main(enabled=True))
    assert calls
    calls.clear()
    asyncio.run(main(enabled=False))
    assert calls == []
