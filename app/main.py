"""FastAPI の起動、静的ファイル配信、APP_MODE の切替(設計書 2.3)。

起動: uv run uvicorn app.main:app --reload
事前に uv run alembic upgrade head で DB を作っておく。
"""

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Response
from fastapi.staticfiles import StaticFiles

from app.clients.weather import WeatherClient
from app.config import BASE_DIR, Settings, get_settings
from app.db.session import engine_from_settings, make_session_factory
from app.errors import register_error_handlers
from app.logging_config import register_access_log, setup_logging
from app.routers import (
    auth,
    dev,
    devices,
    events,
    health,
    notifications,
    pairing,
    rooms,
    scenes,
    weather,
)
from app.routers import settings as settings_router
from app.routers.events import ConnectionCounter
from app.routers.pairing import PIN_INPUT_LIMIT_PER_MINUTE
from app.security import RateLimiter, register_security
from app.services.device_auth import DeviceAuthService
from app.services.devices import DeviceService, running_simulator
from app.services.events import EventBroker
from app.services.maintenance import running_cleanup, running_demo_reset
from app.services.pairing import IDLE_LIMIT, PairingService

API_PREFIX = "/api/v1"
WEB_DIR = BASE_DIR / "web"


class ScreenFiles(StaticFiles):
    """画面のファイルの配信。使う前に毎回、新しい版がないかをブラウザに確かめさせる(2.3)。

    この指定がないと、更新のあとに古い JS と新しい HTML が混ざり、画面が動かないことがある。
    変わっていなければ 304 で済むので、送る量はほとんど増えない。
    """

    def file_response(self, *args, **kwargs) -> Response:
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


def create_app(
    settings: Settings | None = None,
    *,
    run_simulator: bool = True,
    weather_client: WeatherClient | None = None,
) -> FastAPI:
    """アプリを作る。

    run_simulator: シミュレータの1秒ごとの更新を動かすか(テストでは止めて手動で進める)
    weather_client: テストで外部APIを呼ばないよう差し替えるためのもの
    """
    settings = settings or get_settings()
    setup_logging()

    session_factory = make_session_factory(engine_from_settings(settings))
    broker = EventBroker()
    idle_limit = IDLE_LIMIT if settings.is_cloud else None  # 5.6 使わない端末の解除

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        """サーバの起動時と終了時の処理。

        起動時に DB から家電を読み込み、シミュレータの1秒ごとの更新を始める。終了時に止める。
        """
        broker.bind_loop(asyncio.get_running_loop())
        app.state.device_service = DeviceService.load(session_factory, broker)
        async with (
            running_simulator(app.state.device_service, enabled=run_simulator),
            # 10.2 古いデータの削除
            running_cleanup(session_factory, enabled=run_simulator, idle_limit=idle_limit),
            # SEC-11:demo モードでは 1 時間ごとに家電・シーン・通知を初期状態に戻す
            running_demo_reset(
                session_factory,
                app.state.device_service,
                enabled=run_simulator and settings.is_demo,
            ),
        ):
            yield

    # SEC-10: 公開するモードでは /docs(OpenAPI)を登録しない
    docs_kwargs = (
        {"docs_url": None, "redoc_url": None, "openapi_url": None} if settings.is_public else {}
    )
    app = FastAPI(title="Python-HomeHub", version="0.1.0", lifespan=lifespan, **docs_kwargs)
    app.state.settings = settings
    app.state.session_factory = session_factory
    app.state.broker = broker
    app.state.weather_client = weather_client or WeatherClient(
        settings.weather_latitude, settings.weather_longitude
    )
    app.state.pairing = PairingService(session_factory, idle_limit=idle_limit)  # 5.4・5.6
    app.state.device_auth = DeviceAuthService(app.state.pairing)  # 5.6
    app.state.login_limiter = RateLimiter(auth.LOGIN_LIMIT_PER_MINUTE)  # SEC-18
    app.state.login_total_limiter = RateLimiter(auth.LOGIN_LIMIT_PER_HOUR, window_sec=3600)
    app.state.code_limiter = RateLimiter(auth.START_LIMIT_PER_MINUTE)
    app.state.poll_limiter = RateLimiter(auth.POLL_LIMIT_PER_MINUTE)
    app.state.pin_limiter = RateLimiter(PIN_INPUT_LIMIT_PER_MINUTE)  # SEC-12 PIN の入力
    app.state.sse_connections = ConnectionCounter()  # SEC-13

    register_error_handlers(app)
    # 後に登録したミドルウェアほど外側で動く。アクセスログを一番外にして、拒否した要求も記録する
    register_security(app, settings)
    register_access_log(app)

    for module in (
        rooms,
        devices,
        scenes,
        notifications,
        weather,
        settings_router,
        events,
        health,
        pairing,
    ):
        app.include_router(module.router, prefix=API_PREFIX)
    app.include_router(auth.session_router, prefix=API_PREFIX)
    # 認証は、cloud では端末の承認(5.6)、ほかでは PIN のペアリング(5.4)
    app.include_router(auth.router if settings.is_cloud else pairing.pin_router, prefix=API_PREFIX)
    # SEC-10:開発用 API(/api/v1/dev/*)は公開するモードでは登録しない
    if not settings.is_public:
        app.include_router(dev.router, prefix=API_PREFIX)

    # 画面とAPIを同じオリジンから配信する(SEC-14)
    app.mount("/tv", ScreenFiles(directory=WEB_DIR / "tv", html=True), name="tv")
    app.mount("/remote", ScreenFiles(directory=WEB_DIR / "remote", html=True), name="remote")
    # TV 画面とスマホ画面の両方で使う api.js・store.js(2.3、Issue #43)
    app.mount("/shared", ScreenFiles(directory=WEB_DIR / "shared"), name="shared")
    return app


app = create_app()
