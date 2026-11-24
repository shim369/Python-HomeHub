"""テスト共通のフィクスチャ。

DB はテストごとに一時ファイルの SQLite を作り、Alembic のマイグレーション
(テーブル作成と初期データ)を実際に流してから使う。
"""

import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config

from app.config import BASE_DIR


def run_migrations(database_url: str) -> None:
    """指定した DB に Alembic のマイグレーション(テーブル作成と初期データ)を流す。"""
    cfg = Config(str(BASE_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", database_url)
    cfg.attributes["configure_logger"] = False
    command.upgrade(cfg, "head")


@pytest.fixture(autouse=True)
def no_real_pc_control(monkeypatch):
    """テストでは、この PC を実際に操作しない(音量・キー・アプリ起動・スリープ)。"""
    monkeypatch.setenv("PC_CONTROL", "false")


def reset_database(database_url: str) -> None:
    """DB を空に戻してから、マイグレーションを流し直す(Oracle で動かすとき用)。"""
    cfg = Config(str(BASE_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", database_url)
    cfg.attributes["configure_logger"] = False
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")


@pytest.fixture
def db_url(tmp_path: Path) -> str:
    """テストごとに一時ファイルの SQLite を作り、マイグレーション済みの接続先を返す。

    環境変数 TEST_DATABASE_URL があれば、その DB(Oracle など)をテストごとに作り直して使う
    (設計書 6章「動作確認は Oracle」。README のテストの節)。
    """
    other = os.environ.get("TEST_DATABASE_URL")
    if other:
        reset_database(other)
        return other
    url = f"sqlite:///{tmp_path / 'test.db'}"
    run_migrations(url)
    return url


class FakeClock:
    """進められる時計。シミュレータの時間経過のテストに使う。"""

    def __init__(self, start=None):
        """開始時刻を受け取る。省略すると 2026-11-18 09:00(+09:00)。"""
        from datetime import datetime

        from app.config import APP_TZ

        self.now = start or datetime(2026, 11, 18, 9, 0, tzinfo=APP_TZ)

    def __call__(self):
        """今の時刻を返す(now_jst の代わりに渡す)。"""
        return self.now

    def advance(self, seconds: float) -> None:
        """時刻を指定した秒数だけ進める。"""
        from datetime import timedelta

        self.now += timedelta(seconds=seconds)


class RecordingBroker:
    """publish されたイベントを記録するだけのブローカー。"""

    def __init__(self):
        """publish されたイベントを入れる一覧を用意する。"""
        self.events: list[tuple[str, dict]] = []

    def publish(self, event, data):
        """イベントを配らず、記録だけする。"""
        self.events.append((event, data))

    def of(self, event: str) -> list[dict]:
        """記録したイベントのうち、指定した種類の data だけを返す。"""
        return [d for e, d in self.events if e == event]


@pytest.fixture
def clock() -> FakeClock:
    """進められる時計(FakeClock)を返す。"""
    return FakeClock()


@pytest.fixture
def broker() -> RecordingBroker:
    """イベントを記録するだけのブローカー(RecordingBroker)を返す。"""
    return RecordingBroker()
