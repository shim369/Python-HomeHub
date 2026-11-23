"""天気API(Open-Meteo)の呼び出し(設計書 7.4)。

- サーバから呼ぶ。画面から外部APIは直接呼ばない
- 10分キャッシュする。失敗時は最後に取れた値を「更新時刻」付きで返す
- タイムアウト3秒、リトライ1回
- WMOの天気コードを「晴れ・曇り・雨・雪」の4区分とアイコン名に変換する
"""

import asyncio
import logging
import time
from collections.abc import Callable
from datetime import datetime
from typing import Any

import httpx

from app.clock import now_jst
from app.errors import external_api_error

logger = logging.getLogger("app.weather")

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
CACHE_TTL_SEC = 600  # 10分
TIMEOUT_SEC = 3.0
RETRIES = 1

# WMO 天気コード → (4区分, アイコン名)。
# 7.4 は4区分とだけ定めており、霧・雷雨などの割り当ては Issue #20 で確定
_SNOW_CODES = {71, 73, 75, 77, 85, 86}
_RAIN_CODES = {51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99}
_CLEAR_CODES = {0, 1}


def classify_weather_code(code: int) -> tuple[str, str]:
    """WMO の天気コードを「晴れ・曇り・雨・雪」の4区分とアイコン名に変換する(7.4)。"""
    if code in _CLEAR_CODES:
        return "晴れ", "sunny"
    if code in _SNOW_CODES:
        return "雪", "snowy"
    if code in _RAIN_CODES:
        return "雨", "rainy"
    # 2・3(曇り)、45・48(霧)、その他
    return "曇り", "cloudy"


def parse_forecast(body: dict[str, Any], fetched_at: datetime) -> dict[str, Any]:
    """Open-Meteo のレスポンスから、API-09 で返す天気の dict を作る。"""
    current = body["current"]
    daily = body["daily"]
    code = int(current["weather_code"])
    condition, icon = classify_weather_code(code)
    return {
        "condition": condition,
        "icon": icon,
        "weather_code": code,
        "temperature": float(current["temperature_2m"]),
        "temperature_max": float(daily["temperature_2m_max"][0]),
        "temperature_min": float(daily["temperature_2m_min"][0]),
        "updated_at": fetched_at,
    }


class WeatherClient:
    def __init__(
        self,
        latitude: float,
        longitude: float,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        monotonic: Callable[[], float] = time.monotonic,
        clock: Callable[[], datetime] = now_jst,
    ):
        """地点(緯度・経度)と、テストで差し替えるための通信・時計を受け取る。"""
        self._params = {
            "latitude": latitude,
            "longitude": longitude,
            "current": "temperature_2m,weather_code",
            "daily": "temperature_2m_max,temperature_2m_min",
            "timezone": "Asia/Tokyo",
            "forecast_days": 1,
        }
        self._transport = transport
        self._monotonic = monotonic
        self._clock = clock
        self._cache: dict[str, Any] | None = None
        self._cached_at: float | None = None
        self._lock = asyncio.Lock()

    async def get_current(self) -> dict[str, Any]:
        """現在の天気を返す。10分以内に取得した値があればそれを返す。

        取得に失敗したときは最後に取れた値を返し、それもなければ 502 EXTERNAL_API_ERROR。
        """
        async with self._lock:
            if self._cache is not None and self._is_cache_fresh():
                return self._cache
            try:
                data = await self._fetch()
            except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as e:
                logger.warning("weather fetch failed: %s", type(e).__name__)
                if self._cache is not None:
                    return self._cache
                raise external_api_error("weather API failed and no cache") from None
            self._cache = data
            self._cached_at = self._monotonic()
            return data

    def _is_cache_fresh(self) -> bool:
        """キャッシュが10分以内に取得したものかを返す。"""
        return self._cached_at is not None and self._monotonic() - self._cached_at < CACHE_TTL_SEC

    async def _fetch(self) -> dict[str, Any]:
        """Open-Meteo を呼ぶ。タイムアウト3秒で、失敗したら1回だけやり直す。"""
        last_error: Exception | None = None
        async with httpx.AsyncClient(timeout=TIMEOUT_SEC, transport=self._transport) as client:
            for _ in range(1 + RETRIES):
                try:
                    res = await client.get(FORECAST_URL, params=self._params)
                    res.raise_for_status()
                    return parse_forecast(res.json(), self._clock())
                except httpx.HTTPError as e:
                    last_error = e
        assert last_error is not None
        raise last_error
