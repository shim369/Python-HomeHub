"""DB(6章)のテスト:マイグレーション、初期データ、Oracle互換の型。"""

from datetime import UTC, datetime

import pytest
from sqlalchemy import inspect, select
from sqlalchemy.dialects import oracle, sqlite
from sqlalchemy.schema import CreateTable

from app.config import APP_TZ
from app.db import models, seed_data
from app.db.session import make_engine, make_session_factory, session_scope
from app.db.types import Flag, JsonText, TZDateTime

TABLES = {
    "ROOMS",
    "DEVICES",
    "DEVICE_STATE_LOGS",
    "SCENES",
    "SCENE_ACTIONS",
    "NOTIFICATIONS",
    "APP_SHORTCUTS",
    "PAIRED_CLIENTS",
    "SETTINGS",
}


@pytest.fixture
def session(db_url):
    factory = make_session_factory(make_engine(db_url))
    with factory() as s:
        yield s


def test_migration_creates_nine_tables(db_url):
    names = set(inspect(make_engine(db_url)).get_table_names()) - {"alembic_version"}
    assert names == TABLES


def test_table_and_column_names_are_upper_and_within_30_chars():
    # 6.3
    for table in models.Base.metadata.tables.values():
        assert table.name.isupper() and len(table.name) <= 30
        for col in table.columns:
            assert col.name.isupper() and len(col.name) <= 30


def test_seed_rooms(session):
    rooms = session.scalars(select(models.Room).order_by(models.Room.sort_no)).all()
    assert [r.name for r in rooms] == ["リビング", "寝室", "書斎"]


def test_seed_devices(session):
    devices = session.scalars(select(models.Device).order_by(models.Device.sort_no)).all()
    assert [d.device_type for d in devices] == ["light", "aircon", "curtain", "doorbell", "pc"]
    assert all(d.online is True for d in devices)
    ac = session.get(models.Device, "ac-living")
    assert ac.state["target_temp"] == 26.0
    assert ac.updated_at.utcoffset().total_seconds() == 9 * 3600


def test_seed_scenes_and_actions(session):
    scenes = session.scalars(select(models.Scene).order_by(models.Scene.sort_no)).all()
    assert [s.name for s in scenes] == ["おやすみ", "外出", "映画モード"]
    assert [a.seq_no for a in scenes[1].actions] == [1, 2, 3]


def test_seed_apps_from_yaml(session):
    apps = session.scalars(select(models.AppShortcut).order_by(models.AppShortcut.sort_no)).all()
    assert [a.app_id for a in apps] == [row["APP_ID"] for row in seed_data.load_apps()]
    assert all(a.device_id == "pc-study" for a in apps)


def test_seed_settings_single_row(session):
    rows = session.scalars(select(models.Setting)).all()
    assert len(rows) == 1
    assert rows[0].font_size == "standard"
    assert rows[0].high_contrast is False


def test_load_apps_reads_given_yaml(tmp_path):
    path = tmp_path / "apps.yaml"
    path.write_text(
        "device_id: pc-x\napps:\n  - {id: a, name: A, app_name: AppA}\n", encoding="utf-8"
    )
    assert seed_data.load_apps(path) == [
        {"APP_ID": "a", "DEVICE_ID": "pc-x", "NAME": "A", "APP_NAME": "AppA", "SORT_NO": 1}
    ]


def test_identity_columns_autoincrement(session):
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
    factory = make_session_factory(make_engine(db_url))
    gen = session_scope(factory)
    s = next(gen)
    assert s.get(models.Room, "living").name == "リビング"
    gen.close()


class TestTypes:
    def test_flag_round_trip(self):
        t = Flag()
        d = sqlite.dialect()
        assert t.process_bind_param(True, d) == 1
        assert t.process_bind_param(False, d) == 0
        assert t.process_bind_param(None, d) is None
        assert t.process_result_value(1, d) is True
        assert t.process_result_value(None, d) is None

    def test_json_text_round_trip(self):
        t = JsonText()
        d = sqlite.dialect()
        text = t.process_bind_param({"名前": "照明"}, d)
        assert text == '{"名前":"照明"}'
        assert t.process_result_value(text, d) == {"名前": "照明"}
        assert t.process_bind_param(None, d) is None
        assert t.process_result_value(None, d) is None

    def test_tz_datetime_sqlite_stores_utc_and_reads_jst(self):
        t = TZDateTime()
        d = sqlite.dialect()
        jst = datetime(2026, 11, 18, 9, 0, tzinfo=APP_TZ)
        stored = t.process_bind_param(jst, d)
        assert stored == datetime(2026, 11, 18, 0, 0)
        assert stored.tzinfo is None
        loaded = t.process_result_value(stored, d)
        assert loaded == jst and loaded.isoformat().endswith("+09:00")

    def test_tz_datetime_oracle_keeps_timezone(self):
        t = TZDateTime()
        d = oracle.dialect()
        stored = t.process_bind_param(datetime(2026, 11, 18, 9, 0, tzinfo=APP_TZ), d)
        assert stored.tzinfo is UTC
        assert t.process_result_value(stored, d).isoformat() == "2026-11-18T09:00:00+09:00"

    def test_tz_datetime_rejects_naive(self):
        with pytest.raises(ValueError):
            TZDateTime().process_bind_param(datetime(2026, 1, 1), sqlite.dialect())

    def test_tz_datetime_none(self):
        assert TZDateTime().process_bind_param(None, sqlite.dialect()) is None
        assert TZDateTime().process_result_value(None, sqlite.dialect()) is None


def test_oracle_ddl_types():
    # 6.2・6.3 の型で作られるか(Oracle に接続せず DDL の文字列で確認する)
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
