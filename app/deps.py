"""FastAPI の依存性。create_app で app.state に置いたものを取り出す。"""

from collections.abc import Iterator

from fastapi import Request
from sqlalchemy.orm import Session

from app.clients.weather import WeatherClient
from app.services.devices import DeviceService
from app.services.events import EventBroker


def get_session(request: Request) -> Iterator[Session]:
    """リクエストごとに DB のセッションを1つ作り、終わったら閉じる。"""
    with request.app.state.session_factory() as session:
        yield session


def get_device_service(request: Request) -> DeviceService:
    """起動時に作った DeviceService を返す。"""
    return request.app.state.device_service


def get_broker(request: Request) -> EventBroker:
    """SSE のイベントを配る EventBroker を返す。"""
    return request.app.state.broker


def get_weather_client(request: Request) -> WeatherClient:
    """天気API のクライアントを返す。"""
    return request.app.state.weather_client
