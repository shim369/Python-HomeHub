"""DB 接続とセッション(設計書 6章)。"""

from collections.abc import Iterator
from typing import Any

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings

# クラウドの DB は、使っていない接続を途中で切ることがある。使う前に確かめ、30分で作り直す
ORACLE_POOL_RECYCLE_SEC = 1800


def make_engine(
    database_url: str,
    *,
    database_password: str = "",
    wallet_dir: str = "",
    wallet_password: str = "",
    **kwargs: Any,
) -> Engine:
    """DB の接続先からエンジンを作る。

    - SQLite は複数のスレッドから使えるようにする
    - Oracle は、パスワードを URL と別に渡せる(記号を URL 用に書き換えなくて済む)。
      ウォレットのフォルダを渡すと、その中の tnsnames.ora と ewallet.pem で接続する(設計書 2.2)
    """
    connect_args: dict[str, Any] = {}
    if database_url.startswith("sqlite"):
        # API(スレッドプール)とシミュレータの両方から使うため
        connect_args["check_same_thread"] = False
    elif database_url.startswith("oracle"):
        if database_password:
            connect_args["password"] = database_password
        if wallet_dir:
            connect_args.update(
                config_dir=wallet_dir, wallet_location=wallet_dir, wallet_password=wallet_password
            )
        kwargs.setdefault("pool_pre_ping", True)
        kwargs.setdefault("pool_recycle", ORACLE_POOL_RECYCLE_SEC)
    return create_engine(database_url, connect_args=connect_args, **kwargs)


def engine_from_settings(settings: Settings, **kwargs: Any) -> Engine:
    """設定(環境変数)の接続先からエンジンを作る。"""
    return make_engine(
        settings.database_url,
        database_password=settings.database_password,
        wallet_dir=settings.oracle_wallet_dir,
        wallet_password=settings.oracle_wallet_password,
        **kwargs,
    )


def make_session_factory(engine: Engine) -> sessionmaker[Session]:
    """セッションを作る関数を返す。commit 後も読み込んだ値をそのまま使える設定にする。"""
    return sessionmaker(bind=engine, expire_on_commit=False)


def session_scope(factory: sessionmaker[Session]) -> Iterator[Session]:
    """FastAPI の依存性から使う。リクエストごとに1つのセッション。"""
    with factory() as session:
        yield session
