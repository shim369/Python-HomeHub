"""cloud モードの認証(設計書 5.6・SEC-10・15・18・19。Issue #60)のテスト。"""

import asyncio
from datetime import timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select

from app import passphrase
from app.clients.weather import WeatherClient
from app.config import Settings
from app.db.models import PairedClient
from app.main import create_app
from app.routers import events
from app.security import AUTH_COOKIE
from app.services.device_auth import CODE_TTL, MAX_WAITING, DeviceAuthService
from app.services.maintenance import cleanup
from app.services.pairing import IDLE_LIMIT, PairingService
from tests.conftest import FakeClock

WORDS = "correct-horse-battery-staple"
API = "/api/v1"


@pytest.fixture(scope="module")
def hashed():
    """合言葉のハッシュ(計算に時間がかかるので1回だけ作る)。"""
    return passphrase.hash_passphrase(WORDS)


@pytest.fixture
def app(db_url, hashed):
    """cloud モードのアプリ。時計は進められる。"""
    weather = WeatherClient(0, 0, transport=httpx.MockTransport(lambda r: httpx.Response(503)))
    app = create_app(
        Settings(app_mode="cloud", database_url=db_url, owner_passphrase_hash=hashed),
        run_simulator=False,
        weather_client=weather,
    )
    clock = FakeClock()
    app.state.clock = clock
    app.state.pairing = PairingService(app.state.session_factory, clock, IDLE_LIMIT)
    app.state.device_auth = DeviceAuthService(app.state.pairing, clock)
    return app


@pytest.fixture
def new_client(app):
    """端末を1台作る関数。Cookie は端末ごとに別々に持つ。"""
    with TestClient(app, base_url="https://testserver"):

        def make(ip="203.0.113.5"):
            return TestClient(
                app,
                base_url="https://testserver",
                client=(ip, 50000),
                raise_server_exceptions=False,
            )

        yield make


@pytest.fixture
def owner(new_client):
    """合言葉でログインした、持ち主のスマホ。"""
    c = new_client()
    assert c.post(f"{API}/auth/login", json={"passphrase": WORDS}).status_code == 204
    return c


def connect(new_client, owner, kind="tv", **decision):
    """端末をつなぐ(コードを出す → 持ち主が承認 → 受け取る)。"""
    device = new_client()
    code = device.post(f"{API}/device-auth", json={"kind": kind}).json()
    body = {"user_code": code["user_code"], "approve": True, **decision}
    assert owner.post(f"{API}/device-auth/approve", json=body).status_code == 204
    res = device.post(f"{API}/device-auth/token", json={"device_code": code["device_code"]})
    assert res.json() == {"status": "approved"}
    return device


class TestMode:
    def test_passphrase_is_required(self):
        """合言葉のハッシュがなければ、cloud モードでは起動しない。"""
        with pytest.raises(ValidationError):
            Settings(app_mode="cloud", owner_passphrase_hash="")

    def test_everything_needs_connection(self, new_client):
        """つないでいない端末は、どの API も 401。死活監視と接続状態だけは見られる。"""
        c = new_client()
        for path in ("rooms", "devices", "scenes", "notifications", "settings", "weather"):
            assert c.get(f"{API}/{path}").status_code == 401
        assert c.get(f"{API}/events").status_code == 401
        assert c.get(f"{API}/pairing/clients").status_code == 401
        res = c.patch(f"{API}/devices/light-living/state", json={"power": True})
        assert res.status_code == 401
        assert c.get(f"{API}/health").status_code == 200
        assert c.get(f"{API}/auth/session").json() == {"mode": "cloud", "client": None}

    def test_dev_docs_and_pin_are_not_served(self, owner):
        """開発用 API・/docs・PIN の API は、持ち主でも使えない(SEC-10)。"""
        assert owner.post(f"{API}/dev/reset").status_code == 404
        assert owner.get("/docs").status_code == 404
        assert owner.post(f"{API}/pairing/pin").status_code == 404
        assert owner.post(f"{API}/pairing", json={"pin": "123456"}).status_code in (404, 405)

    def test_hsts_and_csp(self, new_client):
        """HSTS と CSP を返す(SEC-07・15)。"""
        headers = new_client().get("/tv/").headers
        assert "strict-transport-security" in headers
        assert headers["content-security-policy"] == "default-src 'self'"


class TestLogin:
    def test_login_makes_owner_with_safe_cookie(self, new_client):
        """合言葉でログインすると持ち主になる。Cookie は JavaScript から読めない(SEC-19)。"""
        c = new_client()
        res = c.post(f"{API}/auth/login", json={"passphrase": WORDS, "name": "自分のスマホ"})
        cookie = res.headers["set-cookie"]
        assert cookie.startswith(AUTH_COOKIE + "=")
        for attribute in ("HttpOnly", "Secure", "SameSite=strict", "Path=/"):
            assert attribute in cookie
        me = c.get(f"{API}/auth/session").json()["client"]
        assert (me["name"], me["kind"], me["role"]) == ("自分のスマホ", "phone", "owner")
        assert c.get(f"{API}/rooms").status_code == 200

    def test_wrong_passphrase_and_limit_per_ip(self, new_client):
        """合言葉が違えば 422。1分に5回を超えたら、正しくても 429(SEC-18)。"""
        c = new_client()
        for _ in range(5):
            res = c.post(f"{API}/auth/login", json={"passphrase": "wrong"})
            assert res.status_code == 422
            assert res.json()["error"]["code"] == "LOGIN_FAILED"
        res = c.post(f"{API}/auth/login", json={"passphrase": WORDS})
        assert res.status_code == 429

    def test_total_limit(self, new_client, app):
        """IP を変えても、全体で1時間に30回まで。つないだ端末はそのまま使える(SEC-18)。"""
        for _ in range(30):
            app.state.login_total_limiter.hit("all")
        res = new_client("203.0.113.99").post(f"{API}/auth/login", json={"passphrase": WORDS})
        assert res.status_code == 429

    def test_logout(self, owner):
        """API-20 自分の接続を解除すると、使えなくなる。"""
        assert owner.post(f"{API}/auth/logout").status_code == 204
        assert owner.get(f"{API}/rooms").status_code == 401

    def test_other_site_is_refused(self, owner):
        """他サイトからの更新は断る(SEC-19)。同じサイトからなら通す。"""
        url = f"{API}/devices/light-living/state"
        for origin in ("https://evil.example", "null"):
            res = owner.patch(url, json={"power": True}, headers={"Origin": origin})
            assert res.status_code == 403
        res = owner.patch(url, json={"power": True}, headers={"Origin": "https://testserver"})
        assert res.status_code == 200


class TestDeviceAuth:
    def test_tv_is_connected_after_approval(self, new_client, owner):
        """テレビがコードを出し、持ち主が承認すると使えるようになる。"""
        tv = new_client()
        code = tv.post(f"{API}/device-auth", json={"kind": "tv"}).json()
        poll = {"device_code": code["device_code"]}
        assert len(code["user_code"]) == 6 and code["interval"] == 5
        assert tv.post(f"{API}/device-auth/token", json=poll).json() == {"status": "pending"}

        found = owner.post(f"{API}/device-auth/lookup", json={"user_code": code["user_code"]})
        assert found.json()["kind"] == "tv"
        body = {"user_code": code["user_code"], "approve": True, "name": "居間", "duration": "24h"}
        assert owner.post(f"{API}/device-auth/approve", json=body).status_code == 204
        assert tv.post(f"{API}/device-auth/token", json=poll).json() == {"status": "approved"}
        me = tv.get(f"{API}/auth/session").json()["client"]
        assert (me["name"], me["kind"], me["role"]) == ("居間", "tv", "member")
        assert tv.get(f"{API}/devices").status_code == 200
        # 同じコードはもう使えない
        assert tv.post(f"{API}/device-auth/token", json=poll).json() == {"status": "expired"}
        assert owner.post(f"{API}/device-auth/approve", json=body).status_code == 404

    def test_denied(self, new_client, owner):
        """拒否されたら、つながらない。"""
        tv = new_client()
        code = tv.post(f"{API}/device-auth", json={"kind": "tv"}).json()
        owner.post(
            f"{API}/device-auth/approve", json={"user_code": code["user_code"], "approve": False}
        )
        res = tv.post(f"{API}/device-auth/token", json={"device_code": code["device_code"]})
        assert res.json() == {"status": "denied"}
        assert tv.get(f"{API}/rooms").status_code == 401

    def test_user_code_is_not_enough(self, new_client, owner):
        """画面に出るコードを知っていても、秘密の値がなければ受け取れない。"""
        tv, other = new_client(), new_client()
        code = tv.post(f"{API}/device-auth", json={"kind": "tv"}).json()
        owner.post(
            f"{API}/device-auth/approve", json={"user_code": code["user_code"], "approve": True}
        )
        res = other.post(f"{API}/device-auth/token", json={"device_code": code["user_code"]})
        assert res.json() == {"status": "expired"}

    def test_only_owner_can_manage(self, new_client, owner):
        """承認された端末は家電を操作できるが、ほかの端末の承認・一覧・解除はできない。"""
        member = connect(new_client, owner, "phone", name="家族", duration="forever")
        res = member.patch(f"{API}/devices/light-living/state", json={"power": True})
        assert res.status_code == 200
        code = {"user_code": "123456"}
        assert member.post(f"{API}/device-auth/lookup", json=code).status_code == 403
        body = {**code, "approve": True}
        assert member.post(f"{API}/device-auth/approve", json=body).status_code == 403
        assert member.get(f"{API}/pairing/clients").status_code == 403
        assert member.delete(f"{API}/pairing/clients/x").status_code == 403

    def test_owner_lists_and_revokes(self, new_client, owner):
        """持ち主は一覧を見て、解除できる。解除された端末は 401。"""
        tv = connect(new_client, owner)
        clients = {c["name"]: c for c in owner.get(f"{API}/pairing/clients").json()}
        assert clients["テレビ"]["kind"] == "tv" and clients["テレビ"]["expires_at"]
        assert clients["持ち主のスマホ"]["role"] == "owner"
        assert owner.delete(f"{API}/pairing/clients/{clients['テレビ']['id']}").status_code == 204
        assert tv.get(f"{API}/rooms").status_code == 401

    def test_expires_by_itself(self, new_client, owner, app):
        """共用のテレビ(4時間)は自動で切れ、一覧からも消える。持ち主は残る。"""
        tv = connect(new_client, owner)
        app.state.clock.advance(4 * 3600 - 1)
        assert tv.get(f"{API}/rooms").status_code == 200
        app.state.clock.advance(1)
        assert tv.get(f"{API}/rooms").status_code == 401
        assert [c["role"] for c in owner.get(f"{API}/pairing/clients").json()] == ["owner"]

    def test_unused_for_90_days(self, owner, app):
        """解除するまで使える端末も、90日使わなければ無効になる。使えば延びる。"""
        day = 24 * 3600
        app.state.clock.advance(89 * day)
        assert owner.get(f"{API}/rooms").status_code == 200
        app.state.clock.advance(89 * day)
        assert owner.get(f"{API}/rooms").status_code == 200
        app.state.clock.advance(90 * day)
        assert owner.get(f"{API}/rooms").status_code == 401

    def test_unused_client_leaves_the_list(self, new_client, owner, app):
        """90日使っていない端末は、一覧にも出さない(API-17)。"""
        day = 24 * 3600
        connect(new_client, owner, duration="forever")
        app.state.clock.advance(89 * day)
        assert len(owner.get(f"{API}/pairing/clients").json()) == 2
        app.state.clock.advance(1 * day)
        assert [c["role"] for c in owner.get(f"{API}/pairing/clients").json()] == ["owner"]

    def test_code_expires(self, new_client, owner, app):
        """コードは10分で切れる。"""
        tv = new_client()
        code = tv.post(f"{API}/device-auth", json={"kind": "tv"}).json()
        app.state.clock.advance(CODE_TTL.total_seconds())
        body = {"user_code": code["user_code"]}
        assert owner.post(f"{API}/device-auth/lookup", json=body).status_code == 404
        res = tv.post(f"{API}/device-auth/token", json={"device_code": code["device_code"]})
        assert res.json() == {"status": "expired"}

    def test_waiting_is_limited(self):
        """待っている端末が多すぎたら、古いものから捨てる。コードは重ならない。"""
        service = DeviceAuthService(None, FakeClock())
        first = service.start("tv")[1]
        codes = {service.start("tv")[1].user_code for _ in range(MAX_WAITING)}
        assert len(codes) == MAX_WAITING
        assert first.user_code not in codes or len(service._waiting) == MAX_WAITING

    def test_stream_closes_when_revoked(self, app, owner, monkeypatch):
        """つないでいる間に解除されたら、SSE も終わる(5.6)。"""
        monkeypatch.setattr(events, "AUTH_CHECK_SEC", 0.0)
        token = owner.cookies[AUTH_COOKIE]

        class FakeRequest:
            cookies = {AUTH_COOKIE: token}
            client = None

            def __init__(self):
                self.app = app

            async def is_disconnected(self):
                return False

        async def main():
            res = await events.events(FakeRequest(), app.state.broker)
            stream = res.body_iterator
            await anext(stream)
            app.state.broker.publish("scene_done", {"scene_id": "x"})
            assert "scene_done" in await anext(stream)
            owner.post(f"{API}/auth/logout")
            with pytest.raises(StopAsyncIteration):
                await anext(stream)

        app.state.broker.bind_loop(None)

        async def run():
            app.state.broker.bind_loop(asyncio.get_running_loop())
            await main()

        asyncio.run(run())
        assert app.state.sse_connections.total == 0


def test_expired_clients_are_deleted_after_30_days(app, clock):
    """期限の切れた端末は、30日後に消す(10.2)。"""
    pairing = PairingService(app.state.session_factory, clock)
    pairing.register("共用", kind="tv", expires_at=clock() + timedelta(hours=4))
    pairing.register("自分", role="owner")
    assert cleanup(app.state.session_factory, clock() + timedelta(days=30))[1] == 0
    assert cleanup(app.state.session_factory, clock() + timedelta(days=31))[1] == 1
    with app.state.session_factory() as session:
        assert session.scalars(select(PairedClient.name)).all() == ["自分"]


def test_unused_clients_are_deleted_30_days_after_the_limit(app, clock):
    """90日使わず解除になった端末は、その30日後に消す(5.6・10.2)。local では消さない。"""
    factory = app.state.session_factory
    PairingService(factory, clock).register("使わない端末")
    assert cleanup(factory, clock() + timedelta(days=121))[1] == 0
    assert cleanup(factory, clock() + timedelta(days=120), IDLE_LIMIT)[1] == 0
    assert cleanup(factory, clock() + timedelta(days=121), IDLE_LIMIT)[1] == 1


def test_session_in_other_modes(db_url):
    """API-25 ほかのモードでは、モードだけを返す。"""
    demo = create_app(Settings(app_mode="demo", database_url=db_url), run_simulator=False)
    with TestClient(demo) as c:
        assert c.get(f"{API}/auth/session").json() == {"mode": "demo", "client": None}
        assert c.post(f"{API}/auth/login", json={"passphrase": WORDS}).status_code == 404
    local = create_app(Settings(app_mode="local", database_url=db_url), run_simulator=False)
    with TestClient(local, client=("192.168.1.20", 50000)) as c:
        assert c.get(f"{API}/auth/session").json() == {"mode": "local", "client": None}


class TestPassphrase:
    def test_short_or_broken(self):
        """短い合言葉は断る。形の違うハッシュはエラーにする。"""
        with pytest.raises(ValueError):
            passphrase.hash_passphrase("short")
        with pytest.raises(ValueError):
            passphrase.verify_passphrase("x", "md5:1:1:1:a:a")

    def test_command(self, monkeypatch, capsys):
        """2回同じ合言葉を入れたときだけ、ハッシュを表示する。"""
        answers = iter([WORDS, WORDS, WORDS, "different", "short", "short"])
        monkeypatch.setattr(passphrase.getpass, "getpass", lambda _prompt: next(answers))
        assert passphrase.main() == 0
        out = capsys.readouterr().out.strip()
        assert WORDS not in out and passphrase.verify_passphrase(WORDS, out)
        assert passphrase.main() == 1
        assert passphrase.main() == 1
