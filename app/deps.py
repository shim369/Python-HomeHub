"""FastAPI の依存性。create_app で app.state に置いたものを取り出す。"""

from collections.abc import Iterator

from fastapi import Request
from sqlalchemy.orm import Session

from app.clients.weather import WeatherClient
from app.services.devices import DeviceService
from app.services.events import EventBroker


def get_session(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as session:
        yield session


def get_device_service(request: Request) -> DeviceService:
    return request.app.state.device_service


def get_broker(request: Request) -> EventBroker:
    return request.app.state.broker


def get_weather_client(request: Request) -> WeatherClient:
    return request.app.state.weather_client
