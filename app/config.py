"""アプリの設定(環境変数・.env から読む)。

設計書 1.3(APP_MODE)、6章(DB)、7.4(天気の地点)。
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent

# APIで返す日時のタイムゾーン(6.3「APIではISO 8601(+09:00)で返す」)
APP_TZ = ZoneInfo("Asia/Tokyo")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_mode: Literal["local", "demo"] = "local"
    database_url: str = f"sqlite:///{BASE_DIR / 'homehub.db'}"
    weather_latitude: float = 35.6895
    weather_longitude: float = 139.6917
    # local モードの macOS で PC を実際に操作するか(7.5)。false ならシミュレーション
    # (テストでは必ず false)
    pc_control: bool = True

    @property
    def is_demo(self) -> bool:
        """demo モード(公開環境用)かどうかを返す。"""
        return self.app_mode == "demo"


@lru_cache
def get_settings() -> Settings:
    """環境変数・.env から設定を読む。2回目以降は同じものを返す。"""
    return Settings()
