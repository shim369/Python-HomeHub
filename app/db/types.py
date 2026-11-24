"""Oracle と SQLite を同じコードで扱うための型(設計書 6.3)。

| 設計書の型(Oracle)          | ここでの型            | SQLite での実体        |
| ---------------------------- | --------------------- | ---------------------- |
| NUMBER(1)(真偽値)          | Flag                  | INTEGER(0 / 1)        |
| NUMBER(p)                    | Number(p)             | INTEGER                |
| NUMBER(19) IDENTITY          | IdentityKey + Identity | INTEGER AUTOINCREMENT |
| VARCHAR2(n CHAR)             | String(n)             | VARCHAR(n)             |
| CHAR(n)                      | CHAR(n)               | CHAR(n)                |
| CLOB(IS JSON制約)           | JsonText              | TEXT                   |
| TIMESTAMP WITH TIME ZONE     | TZDateTime            | DATETIME(UTCで保存)   |

SQLAlchemy の Oracle 方言は String(n) を VARCHAR2(n CHAR) として作る。
"""

import json
from datetime import UTC, datetime

from sqlalchemy import BigInteger, DateTime, Integer, Text
from sqlalchemy.dialects import oracle
from sqlalchemy.types import TypeDecorator

from app.config import APP_TZ


def Number(precision: int) -> Integer:  # noqa: N802 (型として読めるように大文字で始める)
    """NUMBER(p)。SQLite では INTEGER。"""
    return Integer().with_variant(oracle.NUMBER(precision, 0), "oracle")


# NUMBER(19) IDENTITY。SQLite で AUTOINCREMENT にするには INTEGER の主キーである必要がある
IdentityKey = (
    BigInteger().with_variant(Integer(), "sqlite").with_variant(oracle.NUMBER(19, 0), "oracle")
)


class Flag(TypeDecorator):
    """真偽値を NUMBER(1) の 1 / 0 で保存する(6.3 BOOLEAN型は使わない)。"""

    impl = Integer
    cache_ok = True

    def load_dialect_impl(self, dialect):
        """DB ごとの実際の型を返す。Oracle は NUMBER(1)、それ以外は INTEGER。"""
        if dialect.name == "oracle":
            # type_descriptor を通すと NUMERIC に置き換わるため、そのまま返す
            return oracle.NUMBER(1, 0)
        return dialect.type_descriptor(Integer())

    def process_bind_param(self, value, dialect):
        """保存するときに True / False を 1 / 0 に変える。"""
        if value is None:
            return None
        return 1 if value else 0

    def process_result_value(self, value, dialect):
        """読み出すときに 1 / 0 を True / False に変える。"""
        if value is None:
            return None
        return bool(value)


class JsonText(TypeDecorator):
    """JSON を CLOB(SQLite では TEXT)に文字列で保存する。

    Oracle では IS JSON 制約をマイグレーションで付ける。
    """

    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        """保存するときに dict を JSON の文字列に変える(日本語はそのまま)。"""
        if value is None:
            return None
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))

    def process_result_value(self, value, dialect):
        """読み出すときに JSON の文字列を dict に戻す。

        Oracle(python-oracledb)は IS JSON 制約のある列を、はじめから dict にして返すことがある。
        """
        if value is None or isinstance(value, (dict, list)):
            return value
        return json.loads(value)


class TZDateTime(TypeDecorator):
    """タイムゾーン付きの日時。

    Oracle は TIMESTAMP WITH TIME ZONE にそのまま入れる。SQLite はタイムゾーンを
    保持できないため UTC に直して保存する。読み出すときは APP_TZ(+09:00)に直す。
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def load_dialect_impl(self, dialect):
        """DB ごとの実際の型を返す。Oracle は TIMESTAMP WITH TIME ZONE を明示する。"""
        if dialect.name == "oracle":
            # Oracle 方言の DateTime は DATE になるため、明示的に指定する
            return oracle.TIMESTAMP(timezone=True)
        return dialect.type_descriptor(DateTime(timezone=True))

    def process_bind_param(self, value: datetime | None, dialect):
        """保存するときに UTC に変える。SQLite はタイムゾーンを持てないので外して保存する。

        タイムゾーンのない日時は、取り違えを防ぐため ValueError にする。
        """
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("timezone-aware datetime is required")
        value = value.astimezone(UTC)
        if dialect.name == "sqlite":
            return value.replace(tzinfo=None)
        return value

    def process_result_value(self, value: datetime | None, dialect):
        """読み出すときに +09:00(APP_TZ)に変える。"""
        if value is None:
            return None
        if value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value.astimezone(APP_TZ)
