"""DB 接続とセッション(設計書 6章)。"""

from collections.abc import Iterator

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker


def make_engine(database_url: str) -> Engine:
    """DB の接続先からエンジンを作る。SQLite は複数のスレッドから使えるようにする。"""
    connect_args = {}
    if database_url.startswith("sqlite"):
        # API(スレッドプール)とシミュレータの両方から使うため
        connect_args["check_same_thread"] = False
    return create_engine(database_url, connect_args=connect_args)


def make_session_factory(engine: Engine) -> sessionmaker[Session]:
    """セッションを作る関数を返す。commit 後も読み込んだ値をそのまま使える設定にする。"""
    return sessionmaker(bind=engine, expire_on_commit=False)


def session_scope(factory: sessionmaker[Session]) -> Iterator[Session]:
    """FastAPI の依存性から使う。リクエストごとに1つのセッション。"""
    with factory() as session:
        yield session
