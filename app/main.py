"""FastAPI の起動、静的ファイル配信、APP_MODE の切替(設計書 2.3)。

起動: uv run uvicorn app.main:app --reload
"""

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from app.config import BASE_DIR, Settings, get_settings
from app.errors import register_error_handlers
from app.logging_config import register_access_log, setup_logging
from app.routers import health

API_PREFIX = "/api/v1"
WEB_DIR = BASE_DIR / "web"


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    setup_logging()

    # SEC-10: demo モードでは /docs(OpenAPI)を登録しない
    docs_kwargs = (
        {"docs_url": None, "redoc_url": None, "openapi_url": None} if settings.is_demo else {}
    )
    app = FastAPI(title="Python-HomeHub", version="0.1.0", **docs_kwargs)
    app.state.settings = settings

    register_error_handlers(app)
    register_access_log(app)

    app.include_router(health.router, prefix=API_PREFIX)

    # 画面とAPIを同じオリジンから配信する(SEC-14)
    app.mount("/tv", StaticFiles(directory=WEB_DIR / "tv", html=True), name="tv")
    app.mount("/remote", StaticFiles(directory=WEB_DIR / "remote", html=True), name="remote")
    return app


app = create_app()
