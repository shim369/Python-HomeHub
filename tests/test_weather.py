"""天気API連携(7.4・API-09)のテスト。外部には接続せず httpx.MockTransport を使う。"""

import asyncio

import httpx
import pytest

from app.clients.weather import (
    CACHE_TTL_SEC,
    FORECAST_URL,
    WeatherClient,
    classify_weather_code,
)
from app.errors import AppError

FORECAST = {
    "current": {"temperature_2m": 12.3, "weather_code": 61},
    "daily": {"temperature_2m_max": [15.0], "temperature_2m_min": [8.5]},
}


class FakeMonotonic:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def make_client(handler, monotonic=None, clock=None):
    kwargs = {"transport": httpx.MockTransport(handler)}
    if monotonic:
        kwargs["monotonic"] = monotonic
    if clock:
        kwargs["clock"] = clock
    return WeatherClient(35.0, 139.0, **kwargs)


def ok(request):
    return httpx.Response(200, json=FORECAST)


@pytest.mark.parametrize(
    ("code", "expected"),
    [
        (0, ("晴れ", "sunny")),
        (1, ("晴れ", "sunny")),
        (2, ("曇り", "cloudy")),
        (3, ("曇り", "cloudy")),
        (45, ("曇り", "cloudy")),
        (61, ("雨", "rainy")),
        (95, ("雨", "rainy")),
        (71, ("雪", "snowy")),
        (86, ("雪", "snowy")),
    ],
)
def test_classify_weather_code(code, expected):
    assert classify_weather_code(code) == expected


def test_fetch_and_parse(clock):
    requests = []

    def handler(request):
        requests.append(request)
        return ok(request)

    data = asyncio.run(make_client(handler, clock=clock).get_current())
    assert data == {
        "condition": "雨",
        "icon": "rainy",
        "weather_code": 61,
        "temperature": 12.3,
        "temperature_max": 15.0,
        "temperature_min": 8.5,
        "updated_at": clock(),
    }
    url = requests[0].url
    assert str(url).startswith(FORECAST_URL)
    assert url.params["latitude"] == "35.0"
    assert url.params["longitude"] == "139.0"


def test_cache_for_10_minutes():
    calls = []
    mono = FakeMonotonic()

    def handler(request):
        calls.append(1)
        return ok(request)

    client = make_client(handler, monotonic=mono)

    async def main():
        await client.get_current()
        mono.t += CACHE_TTL_SEC - 1
        await client.get_current()
        assert len(calls) == 1
        mono.t += 1
        await client.get_current()
        assert len(calls) == 2

    asyncio.run(main())


def test_retry_once_then_success():
    calls = []

    def handler(request):
        calls.append(1)
        if len(calls) == 1:
            raise httpx.ConnectTimeout("timeout")
        return ok(request)

    data = asyncio.run(make_client(handler).get_current())
    assert data["temperature"] == 12.3
    assert len(calls) == 2


def test_failure_without_cache_is_502():
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(500)

    with pytest.raises(AppError) as e:
        asyncio.run(make_client(handler).get_current())
    assert (e.value.status, e.value.code) == (502, "EXTERNAL_API_ERROR")
    assert len(calls) == 2  # 1回 + リトライ1回


def test_failure_returns_last_value_with_its_update_time(clock):
    mono = FakeMonotonic()
    state = {"fail": False}

    def handler(request):
        if state["fail"]:
            raise httpx.ConnectError("down")
        return ok(request)

    client = make_client(handler, monotonic=mono, clock=clock)

    async def main():
        first = await client.get_current()
        state["fail"] = True
        mono.t += CACHE_TTL_SEC + 1
        clock.advance(3600)
        second = await client.get_current()
        assert second == first
        # 更新時刻は最後に取れたときのまま
        assert second["updated_at"] != clock()

    asyncio.run(main())


def test_broken_body_is_treated_as_failure():
    def handler(request):
        return httpx.Response(200, json={"current": {}})

    with pytest.raises(AppError) as e:
        asyncio.run(make_client(handler).get_current())
    assert e.value.code == "EXTERNAL_API_ERROR"
