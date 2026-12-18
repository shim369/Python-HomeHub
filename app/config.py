"""アプリの設定(環境変数・.env から読む)。

設計書 1.3(APP_MODE)、6章(DB)、7.4(天気の地点)。
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent

# APIで返す日時のタイムゾーン(6.3「APIではISO 8601(+09:00)で返す」)
APP_TZ = ZoneInfo("Asia/Tokyo")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_mode: Literal["local", "demo", "cloud"] = "local"
    #: 持ち主の合言葉のハッシュ(cloud モードで必須。作り方は app/passphrase.py)
    owner_passphrase_hash: str = ""
    database_url: str = f"sqlite:///{BASE_DIR / 'homehub.db'}"
    #: DB のパスワード。URL に書くと記号を書き換える必要があるため、別に渡せるようにする(Oracle)
    database_password: str = ""
    #: Oracle のウォレット(tnsnames.ora と ewallet.pem)を置いたフォルダ。Autonomous AI Database 用
    oracle_wallet_dir: str = ""
    oracle_wallet_password: str = ""
    weather_latitude: float = 35.6895
    weather_longitude: float = 139.6917

    @property
    def is_demo(self) -> bool:
        """demo モード(公開環境用)かどうかを返す。"""
        return self.app_mode == "demo"

    @property
    def is_cloud(self) -> bool:
        """cloud モード(公開環境用。承認した端末だけが使える)かどうかを返す。"""
        return self.app_mode == "cloud"

    @property
    def is_public(self) -> bool:
        """インターネットに公開するモードか。開発用 API と /docs を出さない(SEC-10)。"""
        return self.is_demo or self.is_cloud

    @model_validator(mode="after")
    def _cloud_needs_passphrase(self):
        """合言葉のないまま cloud モードで公開しないように、起動時に止める。"""
        if self.is_cloud and not self.owner_passphrase_hash:
            raise ValueError("OWNER_PASSPHRASE_HASH is required when APP_MODE=cloud")
        return self


@lru_cache
def get_settings() -> Settings:
    """環境変数・.env から設定を読む。2回目以降は同じものを返す。"""
    return Settings()
