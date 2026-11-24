"""demo モード(公開デモ)のテスト:SEC-11 の1時間ごとのリセット、SEC-15 の HSTS、
SEC-10 の開発用 API、5.4 のペアリングの省略。"""

import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update

from app.clients.weather import WeatherClient
from app.config import Settings
from app.db.models import Device, DeviceStateLog, Notification, Scene, SceneAction
from app.db.session import make_engine, make_session_factory
from app.drivers.simulator import CurtainSimulator
from app.main import create_app
from app.security import HSTS
from app.services.devices import DeviceService
from app.services.maintenance import (
    initial_device_states,
    reset_demo,
    run_demo_reset_forever,
    running_demo_reset,
)

OUTSIDE = ("203.0.113.5", 50000)  # インターネットのどこか


@pytest.fixture
def factory(db_url):
    return make_session_factory(make_engine(db_url))


@pytest.fixture
def service(factory, broker, clock):
    return DeviceService.load(factory, broker, "demo", clock=clock)


def make_client(db_url, mode="demo"):
    weather = WeatherClient(0, 0, transport=httpx.MockTransport(lambda r: httpx.Response(503)))
    app = create_app(
        Settings(app_mode=mode, database_url=db_url), run_simulator=False, weather_client=weather
    )
    return TestClient(app, client=OUTSIDE)


class TestResetDemo:
    def test_devices_scenes_notifications_go_back(self, service, factory, broker):
        """家電は初期状態・オンラインに、シーンは作り直し、通知は消える(SEC-11)。"""
        service.apply_changes("light-living", {"power": True, "brightness": 30}, "user")
        service.apply_changes("curtain-bedroom", {"position": 0}, "user")  # 動き始める
        service.ring_doorbell("doorbell-living")  # 通知が1件できる
        with factory() as s:
            s.execute(update(Device).where(Device.device_id == "ac-living").values(online=False))
            s.execute(update(Scene).where(Scene.scene_id == "movie").values(name="いたずら"))
            s.commit()
        logs_before = len(service._session_factory().scalars(select(DeviceStateLog)).all())
        broker.events.clear()

        reset_demo(factory, service)

        initial = initial_device_states()
        with factory() as s:
            for device in s.scalars(select(Device)):
                assert device.state == initial[device.device_id]
                assert device.online is True
            assert s.scalar(select(func.count()).select_from(Notification)) == 0
            assert s.get(Scene, "movie").name == "映画モード"
            assert s.scalar(select(func.count()).select_from(SceneAction)) == 7
            # 利用者の操作ではないので履歴には残さない
            assert len(s.scalars(select(DeviceStateLog)).all()) == logs_before
        # 動いていたカーテンは止まり、もう進まない
        assert isinstance(service.get_driver("curtain-bedroom"), CurtainSimulator)
        assert service.get_driver("curtain-bedroom").state == initial["curtain-bedroom"]
        # 変わった家電だけ SSE で知らせる(online も入れる)
        changed = {e["id"]: e for e in broker.of("device_state")}
        assert set(changed) == {"light-living", "curtain-bedroom", "doorbell-living", "ac-living"}
        assert changed["ac-living"]["online"] is True
        assert changed["light-living"]["state"] == initial["light-living"]

    def test_unknown_device_is_skipped(self, service):
        """初期データにあってもドライバのない家電は飛ばす。"""
        service.reset_states({"nothing": {"power": False}})

    def test_runs_every_interval_and_keeps_running_after_error(self, monkeypatch):
        """interval ごとに動き、失敗しても止まらない。"""
        calls = []

        def fake_reset(factory, svc):
            calls.append(1)
            if len(calls) == 1:
                raise RuntimeError("boom")

        monkeypatch.setattr("app.services.maintenance.reset_demo", fake_reset)

        async def main():
            task = asyncio.create_task(run_demo_reset_forever(None, None, interval=0.01))
            while len(calls) < 2:
                await asyncio.sleep(0.01)
            task.cancel()

        asyncio.run(main())
        assert len(calls) >= 2

    def test_running_context(self, monkeypatch):
        """enabled のときだけ動かし、終わるときに止める。"""
        started = []

        async def fake_forever(factory, svc):
            started.append(1)
            await asyncio.sleep(3600)

        monkeypatch.setattr("app.services.maintenance.run_demo_reset_forever", fake_forever)

        async def main():
            async with running_demo_reset(None, None, enabled=False):
                await asyncio.sleep(0)
            async with running_demo_reset(None, None, enabled=True):
                await asyncio.sleep(0)

        asyncio.run(main())
        assert started == [1]


class TestDemoApp:
    def test_open_to_anyone_without_token(self, db_url):
        """demo ではペアリングを省き、LAN の外からもトークンなしで操作できる(5.4)。"""
        with make_client(db_url) as client:  # with で起動時の処理(家電の読み込み)を動かす
            assert client.get("/api/v1/rooms").status_code == 200
            res = client.patch("/api/v1/devices/light-living/state", json={"power": True})
            assert res.status_code == 200

    def test_hsts_only_in_demo(self, db_url):
        """demo は HSTS を返す(SEC-15)。local は返さない。"""
        assert (
            make_client(db_url).get("/api/v1/health").headers["strict-transport-security"] == HSTS
        )
        local = make_client(db_url, "local")
        local_res = TestClient(local.app, client=("127.0.0.1", 50000)).get("/api/v1/health")
        assert "strict-transport-security" not in local_res.headers

    def test_dev_api_not_registered(self, db_url):
        """開発用 API は demo では 404(SEC-10)。"""
        assert make_client(db_url).post("/api/v1/dev/doorbell/ring").status_code == 404
