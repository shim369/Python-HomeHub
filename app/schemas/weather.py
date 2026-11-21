"""API-09 天気の出力(7.4。項目名は Issue #19 で確定)。"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class WeatherOut(BaseModel):
    #: 4区分(7.4)
    condition: Literal["晴れ", "曇り", "雨", "雪"]
    #: アイコン名
    icon: Literal["sunny", "cloudy", "rainy", "snowy"]
    weather_code: int
    temperature: float
    temperature_max: float
    temperature_min: float
    #: 最後に取得できた時刻(失敗時もこの時刻の値を返す)
    updated_at: datetime
