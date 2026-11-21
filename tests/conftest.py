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
