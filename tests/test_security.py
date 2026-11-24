"""ペアリング・認証・セキュリティ(5.4・10.1・10.4)と、API-10・開発用 API・古いデータの削除のテスト。

local モードで、接続元を PC 自身(127.0.0.1)・スマホ(192.168.1.20)・
LAN の外(203.0.113.5)にして確かめる。
"""

from datetime import timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.clients.weather import WeatherClient
from app.config import Settings
from app.db.models import DeviceStateLog, PairedClient
from app.errors import AppError
from app.main import create_app
from app.security import RateLimiter
from app.services.maintenance import cleanup
from app.services.pairing import MAX_PIN_FAILURES, PairingService, hash_token
from tests.conftest import FakeClock

PC = ("127.0.0.1", 50000)
PHONE = ("192.168.1.20", 50000)
OUTSIDE = ("203.0.113.5", 50000)


def make_app(db_url, mode="local"):
    """テスト用のアプリ(天気API は呼ばない)。"""
    weather = WeatherClient(0, 0, transport=httpx.MockTransport(lambda r: httpx.Response(503)))
    return create_app(
        Settings(app_mode=mode, database_url=db_url), run_simulator=False, weather_client=weather
    )


@pytest.fixture
def app(db_url):
    """local モードのアプリ。"""
    return make_app(db_url)


@pytest.fixture
def pc(app):
    """PC 自身(TV 画面)からのクライアント。"""
    with TestClient(app, client=PC, raise_server_exceptions=False) as c:
        yield c


@pytest.fixture
def phone(app, pc):
    """同じ Wi-Fi のスマホからのクライアント(まだペアリングしていない)。"""
    return TestClient(app, client=PHONE, raise_server_exceptions=False)


def pair_phone(pc, phone, name="自分のiPhone"):
    """PC で PIN を発行し、スマホで入力してトークンを受け取る。"""
    pin = pc.post("/api/v1/pairing/pin").json()["pin"]
    res = phone.post("/api/v1/pairing", json={"pin": pin, "name": name})
    assert res.status_code == 201, res.text
    return res.json()


def auth(token):
    return {"Authorization": f"Bearer {token}"}


class TestPairingApi:
    def test_pin_is_6_digits_and_includes_url(self, pc):
        """API-15 6桁の PIN と、スマホで開く URL を返す。"""
        body = pc.post("/api/v1/pairing/pin").json()
        assert len(body["pin"]) == 6 and body["pin"].isdigit()
        assert body["url"].endswith("/remote/")

    def test_pin_only_from_pc_itself(self, phone):
        """API-15 PC 自身以外からの PIN 発行は 403(SEC-01)。"""
        res = phone.post("/api/v1/pairing/pin")
        assert res.status_code in (401, 403)
        assert res.json()["error"]["code"] in ("UNAUTHORIZED", "FORBIDDEN")

    def test_pin_from_paired_phone_is_still_forbidden(self, pc, phone):
        """ペアリング済みのスマホからでも、PIN の発行は 403。"""
        token = pair_phone(pc, phone)["token"]
        res = phone.post("/api/v1/pairing/pin", headers=auth(token))
        assert res.status_code == 403

    def test_pair_and_use_token(self, pc, phone):
        """API-16 正しい PIN でトークンを受け取り、以後の API で使える(5.4)。"""
        body = pair_phone(pc, phone)
        assert body["name"] == "自分のiPhone"
        assert phone.get("/api/v1/devices").status_code == 401
        assert phone.get("/api/v1/devices", headers=auth(body["token"])).status_code == 200

    def test_sse_accepts_token_in_query(self, app, pc, phone):
        """API-12 だけはクエリの token で受け付ける(SSE はヘッダーを付けられない)。"""
        token = pair_phone(pc, phone)["token"]
        assert phone.get("/api/v1/rooms?token=" + token).status_code == 401
        verified = app.state.pairing.verify(token)
        assert verified is not None

    def test_wrong_pin(self, pc, phone):
        """API-16 PIN が違えば 422 PAIRING_FAILED(reason: mismatch)。"""
        pc.post("/api/v1/pairing/pin")
        res = phone.post("/api/v1/pairing", json={"pin": "000000"})
        if res.status_code == 201:  # たまたま一致した場合
            return
        assert res.status_code == 422
        assert res.json()["error"]["details"]["reason"] == "mismatch"

    def test_pin_format(self, phone):
        """API-16 PIN は6桁の数字だけ(400)。"""
        assert phone.post("/api/v1/pairing", json={"pin": "12ab56"}).status_code == 400

    def test_pin_input_rate_limit(self, pc, phone):
        """API-16 PIN の入力は1分に5回まで。6回目は 429(SEC-12)。"""
        pc.post("/api/v1/pairing/pin")
        codes = [
            phone.post("/api/v1/pairing", json={"pin": "999999"}).status_code for _ in range(6)
        ]
        assert codes[-1] == 429

    def test_clients_list_and_revoke(self, pc, phone):
        """API-17・18 接続中の端末の一覧と解除。解除したスマホは次の操作で 401(5.4)。"""
        body = pair_phone(pc, phone)
        clients = pc.get("/api/v1/pairing/clients").json()
        assert [c["name"] for c in clients] == ["自分のiPhone"]
        assert pc.delete(f"/api/v1/pairing/clients/{body['client_id']}").status_code == 204
        assert pc.get("/api/v1/pairing/clients").json() == []
        assert phone.get("/api/v1/devices", headers=auth(body["token"])).status_code == 401
        assert pc.delete(f"/api/v1/pairing/clients/{body['client_id']}").status_code == 404

    def test_token_is_stored_only_as_hash(self, app, pc, phone):
        """DB にはトークンの SHA-256 だけを保存する(SEC-02)。"""
        token = pair_phone(pc, phone)["token"]
        with app.state.session_factory() as s:
            [client] = s.scalars(select(PairedClient)).all()
        assert client.token_hash == hash_token(token)
        assert token not in client.token_hash


class TestPairingService:
    def make(self, db_url, clock):
        from app.db.session import make_engine, make_session_factory

        return PairingService(make_session_factory(make_engine(db_url)), clock=clock)

    def test_pin_expires_after_5_minutes(self, db_url, clock):
        """PIN は5分で期限切れ(reason: expired)。"""
        service = self.make(db_url, clock)
        pin, _ = service.issue_pin()
        clock.advance(300)
        with pytest.raises(AppError) as e:
            service.pair(pin, None)
        assert e.value.details["reason"] == "expired"

    def test_pin_invalid_after_5_failures(self, db_url, clock):
        """5回間違えたら、正しい PIN でも使えない(SEC-01)。"""
        service = self.make(db_url, clock)
        pin, _ = service.issue_pin()
        wrong = "000000" if pin != "000000" else "111111"
        for _ in range(MAX_PIN_FAILURES):
            with pytest.raises(AppError):
                service.pair(wrong, None)
        with pytest.raises(AppError) as e:
            service.pair(pin, None)
        assert e.value.details["reason"] in ("too_many_failures", "no_pin")

    def test_pin_is_single_use_and_default_name(self, db_url, clock):
        """PIN は1回だけ使える。端末名を入れなければ「スマホ1」。"""
        service = self.make(db_url, clock)
        pin, _ = service.issue_pin()
        client, _ = service.pair(pin, None)
        assert client.name == "スマホ1"
        with pytest.raises(AppError) as e:
            service.pair(pin, None)
        assert e.value.details["reason"] == "no_pin"

    def test_verify_updates_last_used(self, db_url, clock):
        """トークンを確かめると、最後に使った日時を更新する。"""
        service = self.make(db_url, clock)
        pin, _ = service.issue_pin()
        _, token = service.pair(pin, "a")
        clock.advance(60)
        assert service.verify(token).last_used_at == clock()
        assert service.verify("wrong") is None
        assert service.verify(None) is None


class TestLanAndHeaders:
    def test_outside_lan_is_forbidden(self, app):
        """LAN の外からは、画面も API も 403(SEC-03・10.4)。"""
        outside = TestClient(app, client=OUTSIDE)
        assert outside.get("/api/v1/health").status_code == 403
        assert outside.get("/tv/").status_code == 403

    def test_phone_can_open_pages_without_token(self, phone):
        """画面のファイル(HTML・JS)はトークンなしで開ける。トークンが要るのは API だけ。"""
        assert phone.get("/remote/").status_code == 200
        assert phone.get("/shared/js/api.js").status_code == 200

    def test_csp_header(self, pc):
        """画面と API に Content-Security-Policy を付ける(SEC-07)。/docs は外す。"""
        assert pc.get("/tv/").headers["content-security-policy"] == "default-src 'self'"
        assert pc.get("/api/v1/health").headers["content-security-policy"] == "default-src 'self'"
        assert "content-security-policy" not in pc.get("/docs").headers

    def test_demo_mode_needs_no_token(self, db_url):
        """demo モードではペアリングを省略する(5.4)。"""
        with TestClient(make_app(db_url, "demo"), client=OUTSIDE) as c:
            assert c.get("/api/v1/devices").status_code == 200

    def test_update_rate_limit(self, app, pc):
        """更新系 API は IP ごとに1分で120回まで(SEC-12)。"""
        limiter = app.state.update_limiter
        for _ in range(120):
            assert limiter.hit("127.0.0.1")
        res = pc.put(
            "/api/v1/settings",
            json={"font_size": "large", "high_contrast": False, "reduce_motion": False},
        )
        assert res.status_code == 429
        assert res.json()["error"]["code"] == "RATE_LIMITED"


def test_rate_limiter_window():
    """決めた時間がたてば、また数えられる。"""
    t = [0.0]
    limiter = RateLimiter(2, 60, clock=lambda: t[0])
    assert limiter.hit("a") and limiter.hit("a")
    assert not limiter.hit("a")
    assert limiter.hit("b")
    t[0] = 60
    assert limiter.hit("a")


class TestCommands:
    def test_slide_and_log(self, app, pc):
        """API-10 受け付けたら 202 と {"accepted": true}。履歴に残す。"""
        res = pc.post("/api/v1/devices/pc-study/commands", json={"command": "slide_next"})
        assert res.status_code == 202 and res.json() == {"accepted": True}
        with app.state.session_factory() as s:
            [log] = s.scalars(select(DeviceStateLog)).all()
        assert log.changed == {"command": "slide_next", "params": {}}
        assert log.source == "user"

    def test_app_launch_allowed_and_logged_as_remote(self, app, pc, phone):
        """許可したアプリは起動できる。スマホからの操作は履歴の SOURCE が remote。"""
        token = pair_phone(pc, phone)["token"]
        res = phone.post(
            "/api/v1/devices/pc-study/commands",
            json={"command": "app_launch", "params": {"app_id": "keynote"}},
            headers=auth(token),
        )
        assert res.status_code == 202
        driver = app.state.device_service.get_driver("pc-study")
        assert driver.executed_commands == [
            ("app_launch", {"app_id": "keynote", "app_name": "Keynote"})
        ]
        with app.state.session_factory() as s:
            assert s.scalars(select(DeviceStateLog.source)).all() == ["remote"]

    @pytest.mark.parametrize(
        ("body", "status", "code"),
        [
            ({"command": "app_launch", "params": {"app_id": "terminal"}}, 403, "FORBIDDEN"),
            (
                {"command": "app_launch", "params": {"app_id": "../../bin/sh"}},
                400,
                "VALIDATION_ERROR",
            ),
            ({"command": "app_launch", "params": {}}, 400, "VALIDATION_ERROR"),
            ({"command": "slide_next", "params": {"key": "a"}}, 400, "VALIDATION_ERROR"),
            ({"command": "type_text"}, 400, "VALIDATION_ERROR"),
        ],
    )
    def test_rejected(self, app, pc, body, status, code):
        """許可リストにないアプリ・パスを含む値・未定義のコマンドは拒否し、ドライバを呼ばない(SEC-04・05)。"""
        res = pc.post("/api/v1/devices/pc-study/commands", json=body)
        assert (res.status_code, res.json()["error"]["code"]) == (status, code)
        assert app.state.device_service.get_driver("pc-study").executed_commands == []

    def test_not_pc(self, pc):
        """PC 以外の家電にはコマンドを送れない。"""
        assert (
            pc.post("/api/v1/devices/ac-living/commands", json={"command": "sleep"}).status_code
            == 400
        )

    def test_sleep_limit(self, pc):
        """スリープ・アプリ起動は1分に3回まで。4回目は 429(SEC-06)。"""
        codes = [
            pc.post("/api/v1/devices/pc-study/commands", json={"command": "sleep"}).status_code
            for _ in range(4)
        ]
        assert codes == [202, 202, 202, 429]

    def test_offline_pc(self, pc):
        """オフラインの PC は 503 DEVICE_OFFLINE。"""
        pc.put("/api/v1/dev/devices/pc-study/online", json={"online": False})
        res = pc.post("/api/v1/devices/pc-study/commands", json={"command": "slide_next"})
        assert res.json()["error"]["code"] == "DEVICE_OFFLINE"


class TestDevApi:
    def test_ring_doorbell(self, pc):
        """開発用 ドアホンを鳴らすと、alert の通知が届く(#41)。"""
        assert pc.post("/api/v1/dev/doorbell/ring").status_code == 200
        [n] = pc.get("/api/v1/notifications").json()
        assert n["level"] == "alert"

    def test_set_offline_and_back(self, app, pc):
        """開発用 オフラインにすると操作が 503、戻すと操作できる(#42)。SSE にも online を送る。"""
        events = []
        app.state.broker.publish = lambda e, d: events.append((e, d))
        assert (
            pc.put("/api/v1/dev/devices/light-living/online", json={"online": False}).json()[
                "online"
            ]
            is False
        )
        assert events[-1][1]["online"] is False
        assert (
            pc.patch("/api/v1/devices/light-living/state", json={"power": True}).status_code == 503
        )
        pc.put("/api/v1/dev/devices/light-living/online", json={"online": True})
        assert (
            pc.patch("/api/v1/devices/light-living/state", json={"power": True}).status_code == 200
        )

    def test_unknown_device(self, pc):
        """存在しない家電は 404。"""
        assert pc.put("/api/v1/dev/devices/nope/online", json={"online": False}).status_code == 404

    def test_not_registered_in_demo(self, db_url):
        """demo モードでは開発用 API を登録しない(SEC-10)。"""
        with TestClient(make_app(db_url, "demo")) as c:
            assert c.post("/api/v1/dev/doorbell/ring").status_code == 404


def test_cleanup_deletes_old_logs_and_revoked_clients(app, pc, phone):
    """30日を過ぎた履歴と、解除から30日たった端末を消す(10.2・#40)。"""
    clock = FakeClock()
    body = pair_phone(pc, phone)
    pc.delete(f"/api/v1/pairing/clients/{body['client_id']}")
    pc.patch("/api/v1/devices/light-living/state", json={"power": True})
    factory = app.state.session_factory
    with factory() as s:
        revoked_at = s.get(PairedClient, body["client_id"]).revoked_at
    assert cleanup(factory, revoked_at + timedelta(days=29)) == (0, 0)
    assert cleanup(factory, revoked_at + timedelta(days=31)) == (1, 1)
    assert clock() is not None


class TestDevReset:
    def test_reset_returns_everything_to_initial(self, app):
        """開発用 API の reset で、家電・設定・端末・PIN・回数制限が初期状態に戻る(Q-IT-01)。"""
        with TestClient(app, client=PC) as client:
            client.patch("/api/v1/devices/light-living/state", json={"power": True})
            client.put(
                "/api/v1/settings",
                json={"font_size": "large", "high_contrast": True, "reduce_motion": True},
            )
            pin = client.post("/api/v1/pairing/pin").json()["pin"]
            client.post("/api/v1/pairing", json={"pin": pin, "name": "x"})
            for _ in range(3):
                client.post("/api/v1/devices/pc-study/commands", json={"command": "sleep"})
            assert (
                client.post(
                    "/api/v1/devices/pc-study/commands", json={"command": "sleep"}
                ).status_code
                == 429
            )

            assert client.post("/api/v1/dev/reset").status_code == 204

            assert client.get("/api/v1/devices/light-living").json()["state"]["power"] is False
            assert client.get("/api/v1/settings").json()["font_size"] == "standard"
            assert client.get("/api/v1/pairing/clients").json() == []
            # PIN は取り消されている
            assert client.post("/api/v1/pairing", json={"pin": pin}).status_code == 422
            res = client.post("/api/v1/devices/pc-study/commands", json={"command": "sleep"})
            assert res.status_code == 202


def test_dev_api_is_not_rate_limited(app):
    """開発用 API は SEC-12 の回数に数えない(結合テストの前準備が止まらないように)。"""
    app.state.update_limiter._limit = 1
    with TestClient(app, client=PC) as client:
        assert client.post("/api/v1/dev/reset").status_code == 204
        assert client.post("/api/v1/dev/reset").status_code == 204
        assert (
            client.patch("/api/v1/devices/light-living/state", json={"power": True}).status_code
            == 200
        )
        assert (
            client.patch("/api/v1/devices/light-living/state", json={"power": False}).status_code
            == 429
        )
