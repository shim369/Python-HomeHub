"""API(5章)のテスト。API-01〜09、11〜14(API-10 は未実装)。"""

import asyncio
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app.clients.weather import WeatherClient
from app.config import Settings
from app.db.models import Device, Notification
from app.errors import AppError
from app.main import create_app
from app.routers.events import events
from tests.conftest import FakeClock

FORECAST = {
    "current": {"temperature_2m": 9.5, "weather_code": 3},
    "daily": {"temperature_2m_max": [13.0], "temperature_2m_min": [4.0]},
}


def make_app(db_url, weather_handler=None):
    """一時 DB を使い、シミュレータを止め、天気API を差し替えたアプリを作る。"""
    handler = weather_handler or (lambda request: httpx.Response(200, json=FORECAST))
    weather = WeatherClient(0, 0, transport=httpx.MockTransport(handler))
    return create_app(
        Settings(app_mode="demo", database_url=db_url),
        run_simulator=False,
        weather_client=weather,
    )


@pytest.fixture
def app(db_url):
    """テスト用のアプリを返す(demo モード)。"""
    return make_app(db_url)


@pytest.fixture
def client(app):
    """テスト用のアプリに API を送るクライアントを返す。起動時の処理(lifespan)も動く。"""
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


def set_offline(app, device_id):
    """指定した家電を DB 上でオフラインにする。"""
    with app.state.session_factory() as s:
        s.execute(update(Device).where(Device.device_id == device_id).values(online=False))
        s.commit()


def add_notifications(app):
    """既読1件・未読2件の通知を、1分ずつずらした時刻で登録する。"""
    clock = FakeClock()
    with app.state.session_factory() as s:
        for level, message, read in [
            ("info", "古い既読", True),
            ("warn", "未読", False),
            ("alert", "新しい未読", False),
        ]:
            clock.advance(60)
            s.add(Notification(level=level, message=message, read=read, created_at=clock()))
        s.commit()


def assert_error(res, status, code):
    """HTTP ステータスと code が期待どおりで、本文が 5.3 の共通形式であることを確かめる。"""
    assert res.status_code == status, res.text
    body = res.json()
    assert body["error"]["code"] == code
    assert set(body["error"]) == {"code", "message", "details"}


class TestRooms:
    def test_list(self, client):
        """API-01 部屋が並び順(リビング・寝室・書斎)で返る。"""
        res = client.get("/api/v1/rooms")
        assert res.status_code == 200
        assert res.json() == [
            {"id": "living", "name": "リビング"},
            {"id": "bedroom", "name": "寝室"},
            {"id": "study", "name": "書斎"},
        ]


class TestDevices:
    def test_list_all(self, client):
        """API-02 家電5台が並び順で返る。"""
        res = client.get("/api/v1/devices")
        assert res.status_code == 200
        assert [d["id"] for d in res.json()] == [
            "light-living",
            "ac-living",
            "curtain-bedroom",
            "doorbell-living",
            "pc-study",
        ]

    def test_filter_by_room(self, client):
        """API-02 room_id を指定すると、その部屋の家電だけが返る。"""
        res = client.get("/api/v1/devices", params={"room_id": "study"})
        assert [d["id"] for d in res.json()] == ["pc-study"]

    def test_filter_by_unknown_room_is_empty(self, client):
        """API-02 存在しない room_id は 404 ではなく空の一覧になる(#13)。"""
        assert client.get("/api/v1/devices", params={"room_id": "nope"}).json() == []

    def test_detail_matches_5_2_example_shape(self, client):
        """API-03 エアコンの詳細が 5.2 の例と同じ形で返る(capabilities はなく、日時は +09:00)。"""
        body = client.get("/api/v1/devices/ac-living").json()
        assert set(body) == {"id", "name", "type", "room_id", "online", "state", "updated_at"}
        assert body["type"] == "aircon"
        assert body["state"] == {
            "power": False,
            "mode": "cool",
            "target_temp": 26.0,
            "current_temp": 27.5,
        }
        assert body["updated_at"].endswith("+09:00")

    def test_pc_detail_has_capabilities(self, client):
        """API-03 PC の詳細には capabilities と PC の状態項目が入る。"""
        body = client.get("/api/v1/devices/pc-study").json()
        assert body["capabilities"] == ["volume", "slide", "app_launch", "sleep"]
        assert set(body["state"]) == {"volume", "muted", "cpu_percent", "memory_percent"}

    def test_offline_device(self, app, client):
        """API-03 オフラインの家電は online=false で返る。"""
        set_offline(app, "light-living")
        assert client.get("/api/v1/devices/light-living").json()["online"] is False

    def test_detail_not_found(self, client):
        """API-03 存在しない家電は 404 NOT_FOUND。"""
        assert_error(client.get("/api/v1/devices/nope"), 404, "NOT_FOUND")

    def test_detail_with_sql_like_id(self, client):
        """API-03 SQL の記号を含む ID でも、単に 404 になる(SEC-09)。"""
        assert_error(client.get("/api/v1/devices/x' OR '1'='1"), 404, "NOT_FOUND")

    def test_simulator_progress_is_visible(self, app, client):
        """シミュレータで1秒進めたカーテンの位置が、API-03 に反映される。"""
        client.post("/api/v1/scenes/movie/run")
        app.state.device_service.tick()
        assert client.get("/api/v1/devices/curtain-bedroom").json()["state"]["position"] == 90

    def test_update_device_state(self, client):
        """API-04 設定温度を変えると 200 で、変更後の値が返る。"""
        res = client.patch("/api/v1/devices/ac-living/state", json={"target_temp": 25.5})
        assert res.status_code == 200
        assert res.json()["state"]["target_temp"] == 25.5

    def test_update_device_state_not_found(self, client):
        """API-04 存在しない家電は 404 NOT_FOUND。"""
        # 手本(AI 作成)。エラーのテストは「準備 → 送る → assert_error で確かめる」の3段
        # 1. 準備:ここでは不要(存在しない ID を使うだけ)。409 ならカーテンを先に動かす、
        #    503 なら set_offline(app, ...) を呼ぶ(そのときは引数に app も足す)
        # 2. 送る:正常系と同じ PATCH。本文は正しい値にして、ID だけを誤りにする
        res = client.patch("/api/v1/devices/no-such-device/state", json={"power": True})
        # 3. 確かめる:HTTP ステータスと code の両方(5.3)
        assert_error(res, 404, "NOT_FOUND")

    def test_update_multiple_fields(self, client):
        """API-04 複数の項目(電源・モード・設定温度)を一度に変えられる。"""
        res = client.patch(
            "/api/v1/devices/ac-living/state",
            json={"power": True, "mode": "heat", "target_temp": 22.0},
        )
        assert res.status_code == 200
        state = res.json()["state"]
        assert (state["power"], state["mode"], state["target_temp"]) == (True, "heat", 22.0)

    def test_update_is_persisted(self, client):
        """API-04 変更が DB に保存され、API-03 で取り直しても同じ値になる。"""
        client.patch("/api/v1/devices/light-living/state", json={"power": True, "brightness": 60})
        state = client.get("/api/v1/devices/light-living").json()["state"]
        assert state == {"power": True, "brightness": 60}

    def test_update_publishes_only_changed_fields(self, app, client, monkeypatch):
        """API-04 SSE の device_state で、変わった項目だけが1件届く(#17)。"""
        published = []
        monkeypatch.setattr(app.state.broker, "publish", lambda e, d: published.append((e, d)))
        client.patch("/api/v1/devices/ac-living/state", json={"target_temp": 25.5})
        assert len(published) == 1
        event, data = published[0]
        assert event == "device_state"
        assert data["id"] == "ac-living"
        assert data["state"] == {"target_temp": 25.5}

    def test_update_without_change_publishes_nothing(self, app, client, monkeypatch):
        """API-04 値が変わらない変更は 200 で、SSE には何も送らない。"""
        published = []
        monkeypatch.setattr(app.state.broker, "publish", lambda e, d: published.append((e, d)))
        res = client.patch("/api/v1/devices/ac-living/state", json={"power": False})
        assert res.status_code == 200
        assert published == []

    @pytest.mark.parametrize(
        ("device_id", "body"),
        [
            ("ac-living", {"target_temp": 15.5}),  # 下限未満
            ("ac-living", {"target_temp": 30.5}),  # 上限超え
            ("ac-living", {"target_temp": 22.3}),  # 0.5刻みでない
            ("ac-living", {"mode": "turbo"}),  # 選択肢にない
            ("ac-living", {"power": 1}),  # 型違い(厳密)
            ("ac-living", {"target_temp": "25"}),  # 型違い
            ("ac-living", {"current_temp": 20.0}),  # 読み取りのみ
            ("ac-living", {"unknown": 1}),  # 未定義の項目
            ("ac-living", {"power": None}),  # null
            ("ac-living", {}),  # 変える項目なし
            ("light-living", {"brightness": 5}),
            ("light-living", {"brightness": 105}),
            ("light-living", {"brightness": 35}),  # 10刻みでない
            ("light-living", {"target_temp": 25.0}),  # 他の種類の項目
            ("curtain-bedroom", {"position": 101}),
            ("curtain-bedroom", {"position": -1}),
            ("pc-study", {"volume": 101}),
            ("pc-study", {"cpu_percent": 1}),  # 読み取りのみ
        ],
    )
    def test_update_invalid_is_400(self, client, device_id, body):
        """API-04 範囲外・刻み違い・型違い・読み取りのみ・未定義・null・空の変更は 400(SEC-08)。"""
        res = client.patch(f"/api/v1/devices/{device_id}/state", json=body)
        assert_error(res, 400, "VALIDATION_ERROR")

    def test_update_non_object_body_is_400(self, client):
        """API-04 本文が JSON のオブジェクトでないときは 400。"""
        res = client.patch("/api/v1/devices/ac-living/state", json=[1, 2])
        assert_error(res, 400, "VALIDATION_ERROR")

    def test_update_invalid_does_not_change_state(self, client):
        """API-04 一部の項目が誤りなら、正しい項目も含めて何も変わらない。"""
        client.patch("/api/v1/devices/ac-living/state", json={"power": True, "target_temp": 99})
        state = client.get("/api/v1/devices/ac-living").json()["state"]
        assert state["power"] is False and state["target_temp"] == 26.0

    @pytest.mark.parametrize("temp", [16.0, 30.0])
    def test_update_temp_boundary_ok(self, client, temp):
        """API-04 設定温度の下限 16.0℃・上限 30.0℃ は受け付ける。"""
        res = client.patch("/api/v1/devices/ac-living/state", json={"target_temp": temp})
        assert res.status_code == 200
        assert res.json()["state"]["target_temp"] == temp

    @pytest.mark.parametrize("position", [0, 100])
    def test_update_curtain_position_boundary_ok(self, client, position):
        """API-04 カーテンの開き具合の 0% と 100% は受け付ける。"""
        # 初期位置は100。100は変化なしで200、0は動き出して200
        res = client.patch("/api/v1/devices/curtain-bedroom/state", json={"position": position})
        assert res.status_code == 200

    def test_update_keeps_unsent_fields(self, client):
        """API-04 送っていない項目は元の値のまま変わらない(5.2)。"""
        before = client.get("/api/v1/devices/ac-living").json()["state"]
        client.patch("/api/v1/devices/ac-living/state", json={"power": True})
        after = client.get("/api/v1/devices/ac-living").json()["state"]
        assert after == {**before, "power": True}

    def test_update_doorbell_is_400(self, client):
        """API-04 ドアホンは操作できないので 400。"""
        res = client.patch("/api/v1/devices/doorbell-living/state", json={"power": True})
        assert_error(res, 400, "VALIDATION_ERROR")

    def test_update_offline_is_503(self, app, client):
        """API-04 オフラインの家電は 503 DEVICE_OFFLINE。"""
        set_offline(app, "light-living")
        res = client.patch("/api/v1/devices/light-living/state", json={"power": True})
        assert_error(res, 503, "DEVICE_OFFLINE")

    def test_update_offline_checked_before_validation(self, app, client):
        """API-04 オフラインの家電に誤った値を送ると、400 より先に 503 になる。"""
        set_offline(app, "light-living")
        res = client.patch("/api/v1/devices/light-living/state", json={"brightness": 999})
        assert_error(res, 503, "DEVICE_OFFLINE")

    def test_update_curtain_while_moving_is_409(self, client):
        """API-04 カーテンが動いている最中は 409 DEVICE_BUSY。"""
        client.post("/api/v1/scenes/movie/run")  # カーテンが動き出す
        res = client.patch("/api/v1/devices/curtain-bedroom/state", json={"position": 50})
        assert_error(res, 409, "DEVICE_BUSY")

    def test_update_with_sql_like_id_is_404(self, client):
        """API-04 SQL の記号を含む ID でも、単に 404 になる(SEC-09)。"""
        res = client.patch("/api/v1/devices/x' OR '1'='1/state", json={"power": True})
        assert_error(res, 404, "NOT_FOUND")


class TestApps:
    def test_list(self, client):
        """API-14 PC で起動を許可したアプリが並び順で返る(APP_NAME は含まない)。"""
        res = client.get("/api/v1/devices/pc-study/apps")
        assert res.status_code == 200
        assert res.json() == [
            {"id": "keynote", "name": "Keynote"},
            {"id": "powerpoint", "name": "PowerPoint"},
            {"id": "preview", "name": "プレビュー"},
        ]

    def test_not_pc(self, client):
        """API-14 PC 以外の家電は 404(#15)。"""
        assert_error(client.get("/api/v1/devices/ac-living/apps"), 404, "NOT_FOUND")

    def test_unknown_device(self, client):
        """API-14 存在しない家電は 404。"""
        assert_error(client.get("/api/v1/devices/nope/apps"), 404, "NOT_FOUND")


class TestScenes:
    def test_list(self, client):
        """API-05 シーン3つが、含まれる操作と一緒に返る。"""
        body = client.get("/api/v1/scenes").json()
        assert [s["name"] for s in body] == ["おやすみ", "外出", "映画モード"]
        assert body[2]["actions"][0] == {
            "device_id": "light-living",
            "changes": {"power": True, "brightness": 30},
        }

    def test_run_changes_devices(self, client):
        """API-06 映画モードを実行すると、照明とカーテンの状態が変わる。"""
        res = client.post("/api/v1/scenes/movie/run")
        assert res.status_code == 200
        assert res.json() == {"scene_id": "movie", "executed_actions": 2}
        light = client.get("/api/v1/devices/light-living").json()
        assert light["state"] == {"power": True, "brightness": 30}
        curtain = client.get("/api/v1/devices/curtain-bedroom").json()
        assert curtain["state"]["moving"] is True

    def test_run_publishes_events(self, app, client, monkeypatch):
        """API-06 変わった家電だけ device_state を送り、最後に scene_done を送る。"""
        published = []
        monkeypatch.setattr(app.state.broker, "publish", lambda e, d: published.append((e, d)))
        client.post("/api/v1/scenes/away/run")
        # 外出:照明とエアコンは初期状態で既にOFFなので変化なし。カーテンだけが動き出す
        assert [d["id"] for e, d in published if e == "device_state"] == ["curtain-bedroom"]
        assert published[-1] == ("scene_done", {"scene_id": "away"})

    def test_run_while_curtain_moving_is_409(self, client):
        """API-06 カーテンが動いている最中にシーンを実行すると 409(#18)。"""
        client.post("/api/v1/scenes/movie/run")  # カーテンが閉じ始める
        assert_error(client.post("/api/v1/scenes/good-night/run"), 409, "DEVICE_BUSY")

    def test_run_with_offline_device_is_503(self, app, client):
        """API-06 オフラインの家電を含むシーンは 503。"""
        set_offline(app, "light-living")
        assert_error(client.post("/api/v1/scenes/movie/run"), 503, "DEVICE_OFFLINE")

    def test_run_unknown(self, client):
        """API-06 存在しないシーンは 404。"""
        assert_error(client.post("/api/v1/scenes/nope/run"), 404, "NOT_FOUND")


class TestNotifications:
    def test_list_newest_first(self, app, client):
        """API-07 通知が新しい順に、決めた項目で返る(#16)。"""
        add_notifications(app)
        body = client.get("/api/v1/notifications").json()
        assert [n["message"] for n in body] == ["新しい未読", "未読", "古い既読"]
        assert set(body[0]) == {"id", "device_id", "level", "message", "read", "created_at"}

    def test_list_unread_only(self, app, client):
        """API-07 unread=true なら未読だけが返る。"""
        add_notifications(app)
        body = client.get("/api/v1/notifications", params={"unread": "true"}).json()
        assert [n["message"] for n in body] == ["新しい未読", "未読"]

    def test_mark_read(self, app, client):
        """API-08 既読にすると read=true になり、未読の一覧から消える。"""
        add_notifications(app)
        target = client.get("/api/v1/notifications", params={"unread": "true"}).json()[0]
        res = client.patch(f"/api/v1/notifications/{target['id']}", json={"read": True})
        assert res.status_code == 200
        assert res.json()["read"] is True
        unread = client.get("/api/v1/notifications", params={"unread": "true"}).json()
        assert target["id"] not in [n["id"] for n in unread]

    def test_mark_read_not_found(self, client):
        """API-08 存在しない通知は 404。"""
        res = client.patch("/api/v1/notifications/999", json={"read": True})
        assert_error(res, 404, "NOT_FOUND")

    @pytest.mark.parametrize("body", [{"read": False}, {}, {"read": 1}, {"read": True, "x": 1}])
    def test_mark_read_invalid_body(self, app, client, body):
        """API-08 read が true 以外・項目なし・未定義の項目は 400(#16)。"""
        add_notifications(app)
        res = client.patch("/api/v1/notifications/1", json=body)
        assert_error(res, 400, "VALIDATION_ERROR")

    def test_doorbell_notification_appears(self, app, client):
        """ドアホンが鳴ると、alert の通知が API-07 に出る。"""
        app.state.device_service.ring_doorbell("doorbell-living")
        [n] = client.get("/api/v1/notifications").json()
        assert n["level"] == "alert"
        assert n["device_id"] == "doorbell-living"


class TestWeather:
    def test_get(self, client):
        """API-09 天気が4区分・アイコン名・+09:00 の更新時刻つきで返る。"""
        res = client.get("/api/v1/weather")
        assert res.status_code == 200
        body = res.json()
        assert (body["condition"], body["icon"]) == ("曇り", "cloudy")
        assert body["temperature"] == 9.5
        assert body["updated_at"].endswith("+09:00")

    def test_external_failure_is_502(self, db_url):
        """API-09 天気API が失敗し、キャッシュもないときは 502 EXTERNAL_API_ERROR。"""
        app = make_app(db_url, weather_handler=lambda request: httpx.Response(503))
        with TestClient(app) as c:
            assert_error(c.get("/api/v1/weather"), 502, "EXTERNAL_API_ERROR")


class TestSettings:
    def test_get(self, client):
        """API-11 初期の表示設定が返る。"""
        assert client.get("/api/v1/settings").json() == {
            "font_size": "standard",
            "high_contrast": False,
            "reduce_motion": False,
        }

    def test_put(self, client):
        """API-11 表示設定を変えると保存され、取り直しても同じ値になる。"""
        new = {"font_size": "large", "high_contrast": True, "reduce_motion": True}
        res = client.put("/api/v1/settings", json=new)
        assert res.status_code == 200
        assert res.json() == new
        assert client.get("/api/v1/settings").json() == new

    @pytest.mark.parametrize(
        "body",
        [
            {"font_size": "huge", "high_contrast": True, "reduce_motion": True},
            {"font_size": "large", "high_contrast": True},
            {"font_size": "large", "high_contrast": 1, "reduce_motion": True},
            {"font_size": "large", "high_contrast": True, "reduce_motion": True, "x": 1},
        ],
    )
    def test_put_invalid(self, client, body):
        """API-11 選択肢にない値・項目の不足・型違い・未定義の項目は 400。"""
        assert_error(client.put("/api/v1/settings", json=body), 400, "VALIDATION_ERROR")


class TestEvents:
    def test_returns_event_stream(self, app, client):
        """API-12 text/event-stream を返し、接続直後に「connected」を送る。"""

        # SSE は終わらないストリームのため、TestClient では読まずにエンドポイント関数を直接呼ぶ。
        # 中身の配信は tests/test_events.py で確かめている
        class DisconnectedRequest:
            def __init__(self):
                self.app = app
                self.client = SimpleNamespace(host="192.168.1.10")

            async def is_disconnected(self):
                return True

        async def main():
            res = await events(DisconnectedRequest(), app.state.broker)
            assert res.media_type == "text/event-stream"
            assert res.headers["cache-control"] == "no-cache"
            assert app.state.sse_connections.total == 1
            assert [c async for c in res.body_iterator] == [": connected\n\n"]
            # 切れたら接続数を減らす(SEC-13)
            assert app.state.sse_connections.total == 0

        asyncio.run(main())

    def test_connection_limit_per_ip(self, app):
        """API-12 同じ IP からの4本目は 429、全体で 101本目も 429(SEC-13)。"""
        counter = app.state.sse_connections
        for _ in range(3):
            counter.acquire("192.168.1.10")
        with pytest.raises(AppError) as e:
            counter.acquire("192.168.1.10")
        assert e.value.code == "RATE_LIMITED"
        for i in range(97):
            counter.acquire(f"192.168.2.{i}")
        with pytest.raises(AppError):
            counter.acquire("192.168.3.1")
        counter.release("192.168.1.10")
        counter.acquire("192.168.3.1")


class TestHealth:
    def test_health(self, client):
        """API-13 {"status": "ok"} が返る。"""
        assert client.get("/api/v1/health").json() == {"status": "ok"}
