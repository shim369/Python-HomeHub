"""API-09 現在の天気(設計書 5.1・7.4)。"""

from fastapi import APIRouter, Depends

from app.clients.weather import WeatherClient
from app.deps import get_weather_client
from app.schemas.common import ErrorOut
from app.schemas.weather import WeatherOut

router = APIRouter(tags=["weather"])


@router.get(
    "/weather",
    response_model=WeatherOut,
    responses={502: {"model": ErrorOut}},
    summary="API-09 現在の天気(10分キャッシュ)",
)
async def get_weather(client: WeatherClient = Depends(get_weather_client)) -> WeatherOut:
    """API-09 現在の天気を返す(10分キャッシュ)。"""
    return WeatherOut(**await client.get_current())
