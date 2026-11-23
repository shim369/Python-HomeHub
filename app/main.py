"""FastAPI の起動、静的ファイル配信、APP_MODE の切替(設計書 2.3)。

起動: uv run uvicorn app.main:app --reload
事前に uv run alembic upgrade head で DB を作っておく。
"""

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from app.clients.weather import WeatherClient
from app.config import BASE_DIR, Settings, get_settings
from app.db.session import make_engine, make_session_factory
from app.errors import register_error_handlers
from app.logging_config import register_access_log, setup_logging
from app.routers import devices, events, health, notifications, rooms, scenes, weather
from app.routers import settings as settings_router
from app.services.devices import DeviceService, running_simulator
from app.services.events import EventBroker

API_PREFIX = "/api/v1"
WEB_DIR = BASE_DIR / "web"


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

    session_factory = make_session_factory(make_engine(settings.database_url))
    broker = EventBroker()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        """サーバの起動時と終了時の処理。

        起動時に DB から家電を読み込み、シミュレータの1秒ごとの更新を始める。終了時に止める。
        """
        broker.bind_loop(asyncio.get_running_loop())
        app.state.device_service = DeviceService.load(session_factory, broker, settings.app_mode)
        async with running_simulator(app.state.device_service, enabled=run_simulator):
            yield

    # SEC-10: demo モードでは /docs(OpenAPI)を登録しない
    docs_kwargs = (
        {"docs_url": None, "redoc_url": None, "openapi_url": None} if settings.is_demo else {}
    )
    app = FastAPI(title="Python-HomeHub", version="0.1.0", lifespan=lifespan, **docs_kwargs)
    app.state.settings = settings
    app.state.session_factory = session_factory
    app.state.broker = broker
    app.state.weather_client = weather_client or WeatherClient(
        settings.weather_latitude, settings.weather_longitude
    )

    register_error_handlers(app)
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
    ):
        app.include_router(module.router, prefix=API_PREFIX)

    # 画面とAPIを同じオリジンから配信する(SEC-14)
    app.mount("/tv", StaticFiles(directory=WEB_DIR / "tv", html=True), name="tv")
    app.mount("/remote", StaticFiles(directory=WEB_DIR / "remote", html=True), name="remote")
    # TV 画面とスマホ画面の両方で使う api.js・store.js(2.3、Issue #43)
    app.mount("/shared", StaticFiles(directory=WEB_DIR / "shared"), name="shared")
    return app


app = create_app()
