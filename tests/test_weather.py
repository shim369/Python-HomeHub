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
        """経過時間の基準になる値を用意する。"""
        self.t = 1000.0

    def __call__(self):
        """今の値を返す(time.monotonic の代わりに渡す)。"""
        return self.t


def make_client(handler, monotonic=None, clock=None):
    """外部に接続しない通信(MockTransport)を使う WeatherClient を作る。"""
    kwargs = {"transport": httpx.MockTransport(handler)}
    if monotonic:
        kwargs["monotonic"] = monotonic
    if clock:
        kwargs["clock"] = clock
    return WeatherClient(35.0, 139.0, **kwargs)


def ok(request):
    """正常な Open-Meteo のレスポンスを返す。"""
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
    """WMO の天気コードが、決めた4区分とアイコン名になる(#20)。"""
    assert classify_weather_code(code) == expected


def test_fetch_and_parse(clock):
    """取得した天気が API-09 の形になり、緯度経度が Open-Meteo に渡る。"""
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
    """10分以内は Open-Meteo を呼ばずにキャッシュを返し、10分経つと呼び直す。"""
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
    """1回目がタイムアウトしても、やり直しで取得できる。"""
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
    """失敗し、キャッシュもないときは 502。Open-Meteo を2回(1回+やり直し)呼ぶ。"""
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(500)

    with pytest.raises(AppError) as e:
        asyncio.run(make_client(handler).get_current())
    assert (e.value.status, e.value.code) == (502, "EXTERNAL_API_ERROR")
    assert len(calls) == 2  # 1回 + リトライ1回


def test_failure_returns_last_value_with_its_update_time(clock):
    """失敗したときは、最後に取れた値を、そのときの更新時刻のまま返す。"""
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
    """レスポンスの形がおかしいときも、取得の失敗として扱う。"""

    def handler(request):
        return httpx.Response(200, json={"current": {}})

    with pytest.raises(AppError) as e:
        asyncio.run(make_client(handler).get_current())
    assert e.value.code == "EXTERNAL_API_ERROR"
