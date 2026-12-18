"""DB(6章)のテスト:マイグレーション、初期データ、Oracle互換の型。"""

from datetime import UTC, datetime

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect, select
from sqlalchemy.dialects import oracle, sqlite
from sqlalchemy.schema import CreateTable

from app.config import APP_TZ, BASE_DIR
from app.db import models
from app.db.session import make_engine, make_session_factory, session_scope
from app.db.types import Flag, JsonText, TZDateTime

TABLES = {
    "ROOMS",
    "DEVICES",
    "DEVICE_STATE_LOGS",
    "SCENES",
    "SCENE_ACTIONS",
    "NOTIFICATIONS",
    "PAIRED_CLIENTS",
    "SETTINGS",
}


@pytest.fixture
def session(db_url):
    """マイグレーション済みの一時 DB のセッションを返す。"""
    factory = make_session_factory(make_engine(db_url))
    with factory() as s:
        yield s


def test_migration_creates_eight_tables(db_url):
    """マイグレーションで 6.1 の8テーブルができる。"""
    # Oracle は大文字の名前を小文字にそろえて返すので、大文字にして比べる
    names = {n.upper() for n in inspect(make_engine(db_url)).get_table_names()}
    names -= {"ALEMBIC_VERSION"}
    assert names == TABLES


def test_table_and_column_names_are_upper_and_within_30_chars():
    """テーブル名・列名が大文字で30文字以内(6.3)。"""
    for table in models.Base.metadata.tables.values():
        assert table.name.isupper() and len(table.name) <= 30
        for col in table.columns:
            assert col.name.isupper() and len(col.name) <= 30


def test_seed_rooms(session):
    """初期データの部屋が並び順で2つある。"""
    rooms = session.scalars(select(models.Room).order_by(models.Room.sort_no)).all()
    assert [r.name for r in rooms] == ["リビング", "寝室"]


def test_seed_devices(session):
    """初期データの家電4台がオンラインで、日時は +09:00 で読める。"""
    devices = session.scalars(select(models.Device).order_by(models.Device.sort_no)).all()
    assert [d.device_type for d in devices] == ["light", "aircon", "curtain", "doorbell"]
    assert all(d.online is True for d in devices)
    ac = session.get(models.Device, "ac-living")
    assert ac.state["target_temp"] == 26.0
    assert ac.updated_at.utcoffset().total_seconds() == 9 * 3600


def test_seed_scenes_and_actions(session):
    """初期データのシーン3つと、操作が実行順に並んでいる。"""
    scenes = session.scalars(select(models.Scene).order_by(models.Scene.sort_no)).all()
    assert [s.name for s in scenes] == ["おやすみ", "外出", "映画モード"]
    assert [a.seq_no for a in scenes[1].actions] == [1, 2, 3]


def test_seed_settings_single_row(session):
    """SETTINGS は1行だけで、初期値が入っている。"""
    rows = session.scalars(select(models.Setting)).all()
    assert len(rows) == 1
    assert rows[0].font_size == "standard"
    assert rows[0].high_contrast is False


def test_migration_removes_pc_from_old_database(tmp_path):
    """PC 操作があったころの DB から、PC・書斎・その履歴だけが消え、ほかの家電は残る(0004)。"""
    url = f"sqlite:///{tmp_path / 'old.db'}"
    cfg = Config(str(BASE_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url)
    cfg.attributes["configure_logger"] = False
    command.upgrade(cfg, "0003")
    engine = make_engine(url)
    log = 'INSERT INTO "DEVICE_STATE_LOGS" VALUES (?, ?, ?, ?, ?)'
    at = "2026-12-01 00:00:00"
    with engine.begin() as conn:
        for sql, row in (
            ('INSERT INTO "ROOMS" VALUES (?, ?, ?)', ("study", "書斎", 3)),
            (
                'INSERT INTO "DEVICES" VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                ("pc-study", "study", "書斎のPC", "pc", 1, '{"volume":40}', 5, at),
            ),
            (
                'INSERT INTO "APP_SHORTCUTS" VALUES (?, ?, ?, ?, ?)',
                ("keynote", "pc-study", "Keynote", "Keynote", 1),
            ),
            (log, (1, "pc-study", '{"volume":40}', "user", at)),
            (log, (2, "light-living", '{"power":true}', "user", at)),
        ):
            conn.exec_driver_sql(sql, row)

    command.upgrade(cfg, "head")

    with make_session_factory(engine)() as s:
        assert s.get(models.Device, "pc-study") is None
        assert s.get(models.Room, "study") is None
        assert s.get(models.Device, "light-living") is not None
        assert s.scalars(select(models.DeviceStateLog.log_id)).all() == [2]
    assert "APP_SHORTCUTS" not in inspect(engine).get_table_names()

    command.downgrade(cfg, "base")  # 最初まで戻せる
    assert set(inspect(make_engine(url)).get_table_names()) <= {
        "alembic_version",
        "sqlite_sequence",
    }


def test_identity_columns_autoincrement(session):
    """IDENTITY の列(LOG_ID)が 1, 2 と自動で採番される。"""
    now = datetime.now(APP_TZ)
    for _ in range(2):
        session.add(
            models.DeviceStateLog(
                device_id="ac-living", changed={"power": True}, source="user", created_at=now
            )
        )
    session.commit()
    ids = session.scalars(select(models.DeviceStateLog.log_id)).all()
    assert ids == [1, 2]


def test_session_scope_yields_session(db_url):
    """session_scope が使えるセッションを返す。"""
    factory = make_session_factory(make_engine(db_url))
    gen = session_scope(factory)
    s = next(gen)
    assert s.get(models.Room, "living").name == "リビング"
    gen.close()


class TestTypes:
    def test_flag_round_trip(self):
        """Flag が True / False と 1 / 0 を相互に変える。"""
        t = Flag()
        d = sqlite.dialect()
        assert t.process_bind_param(True, d) == 1
        assert t.process_bind_param(False, d) == 0
        assert t.process_bind_param(None, d) is None
        assert t.process_result_value(1, d) is True
        assert t.process_result_value(None, d) is None

    def test_json_text_round_trip(self):
        """JsonText が dict と JSON の文字列を相互に変える(日本語はそのまま)。"""
        t = JsonText()
        d = sqlite.dialect()
        text = t.process_bind_param({"名前": "照明"}, d)
        assert text == '{"名前":"照明"}'
        assert t.process_result_value(text, d) == {"名前": "照明"}
        assert t.process_bind_param(None, d) is None
        assert t.process_result_value(None, d) is None

    def test_tz_datetime_sqlite_stores_utc_and_reads_jst(self):
        """SQLite には UTC でタイムゾーンなしで保存し、読むと +09:00 に戻る。"""
        t = TZDateTime()
        d = sqlite.dialect()
        jst = datetime(2026, 11, 18, 9, 0, tzinfo=APP_TZ)
        stored = t.process_bind_param(jst, d)
        assert stored == datetime(2026, 11, 18, 0, 0)
        assert stored.tzinfo is None
        loaded = t.process_result_value(stored, d)
        assert loaded == jst and loaded.isoformat().endswith("+09:00")

    def test_tz_datetime_oracle_keeps_timezone(self):
        """Oracle にはタイムゾーン付きで渡し、読むと +09:00 になる。"""
        t = TZDateTime()
        d = oracle.dialect()
        stored = t.process_bind_param(datetime(2026, 11, 18, 9, 0, tzinfo=APP_TZ), d)
        assert stored.tzinfo is UTC
        assert t.process_result_value(stored, d).isoformat() == "2026-11-18T09:00:00+09:00"

    def test_tz_datetime_rejects_naive(self):
        """タイムゾーンのない日時は保存できない。"""
        with pytest.raises(ValueError):
            TZDateTime().process_bind_param(datetime(2026, 1, 1), sqlite.dialect())

    def test_tz_datetime_none(self):
        """None はそのまま None になる。"""
        assert TZDateTime().process_bind_param(None, sqlite.dialect()) is None
        assert TZDateTime().process_result_value(None, sqlite.dialect()) is None


def test_oracle_ddl_types():
    """Oracle 用の DDL が 6.2・6.3 の型になる(Oracle には接続しない)。"""
    ddl = str(CreateTable(models.Device.__table__).compile(dialect=oracle.dialect()))
    assert '"DEVICE_ID" VARCHAR2(32 CHAR)' in ddl
    assert '"NAME" VARCHAR2(100 CHAR)' in ddl
    assert '"ONLINE_FLG" NUMBER(1, 0)' in ddl
    assert '"STATE_JSON" CLOB' in ddl
    assert '"SORT_NO" NUMBER(4, 0)' in ddl
    assert '"UPDATED_AT" TIMESTAMP WITH TIME ZONE' in ddl

    logs = str(CreateTable(models.DeviceStateLog.__table__).compile(dialect=oracle.dialect()))
    assert '"LOG_ID" NUMBER(19, 0) GENERATED BY DEFAULT AS IDENTITY' in logs

    clients = str(CreateTable(models.PairedClient.__table__).compile(dialect=oracle.dialect()))
    assert '"TOKEN_HASH" CHAR(64)' in clients


def _engine_args(monkeypatch, url, **kwargs):
    """make_engine が create_engine に渡す値を返す(DB にはつながない)。"""
    seen = {}

    def fake(database_url, **kw):
        seen.update(kw, url=database_url)

    monkeypatch.setattr("app.db.session.create_engine", fake)
    make_engine(url, **kwargs)
    return seen


def test_oracle_wallet_and_password_are_passed(monkeypatch):
    """Oracle:パスワードとウォレットを接続に渡し、切れた接続を使わない設定にする(設計書 2.2)。"""
    seen = _engine_args(
        monkeypatch,
        "oracle+oracledb://HOMEHUB_APP@homehub_low",
        database_password="p@ss:/word",
        wallet_dir="/etc/secrets",
        wallet_password="w",
    )
    assert seen["connect_args"] == {
        "password": "p@ss:/word",
        "config_dir": "/etc/secrets",
        "wallet_location": "/etc/secrets",
        "wallet_password": "w",
    }
    assert seen["pool_pre_ping"] is True
    assert seen["pool_recycle"] == 1800


def test_oracle_without_wallet_keeps_url_only(monkeypatch):
    """Oracle(Docker):ウォレットもパスワードもなければ、URL だけで接続する。"""
    seen = _engine_args(
        monkeypatch, "oracle+oracledb://homehub:homehub-dev@oracle:1521/?service_name=FREEPDB1"
    )
    assert seen["connect_args"] == {}


def test_sqlite_ignores_oracle_settings(monkeypatch):
    """SQLite:Oracle 用の設定は使わない。"""
    seen = _engine_args(monkeypatch, "sqlite:///x.db", database_password="p", wallet_dir="/w")
    assert seen["connect_args"] == {"check_same_thread": False}
    assert "pool_pre_ping" not in seen
