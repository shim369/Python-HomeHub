"""テスト共通のフィクスチャ。

DB はテストごとに一時ファイルの SQLite を作り、Alembic のマイグレーション
(テーブル作成と初期データ)を実際に流してから使う。
"""

from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config

from app.config import BASE_DIR


def run_migrations(database_url: str) -> None:
    cfg = Config(str(BASE_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", database_url)
    cfg.attributes["configure_logger"] = False
    command.upgrade(cfg, "head")


@pytest.fixture
def db_url(tmp_path: Path) -> str:
    url = f"sqlite:///{tmp_path / 'test.db'}"
    run_migrations(url)
    return url


class FakeClock:
    """進められる時計。シミュレータの時間経過のテストに使う。"""

    def __init__(self, start=None):
        from datetime import datetime

        from app.config import APP_TZ

        self.now = start or datetime(2026, 11, 18, 9, 0, tzinfo=APP_TZ)

    def __call__(self):
        return self.now

    def advance(self, seconds: float) -> None:
        from datetime import timedelta

        self.now += timedelta(seconds=seconds)


class RecordingBroker:
    """publish されたイベントを記録するだけのブローカー。"""

    def __init__(self):
        self.events: list[tuple[str, dict]] = []

    def publish(self, event, data):
        self.events.append((event, data))

    def of(self, event: str) -> list[dict]:
        return [d for e, d in self.events if e == event]


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def broker() -> RecordingBroker:
    return RecordingBroker()
