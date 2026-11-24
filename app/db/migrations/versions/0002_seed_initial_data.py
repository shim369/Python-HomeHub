"""初期データを登録する(部屋・家電・シーン・設定・起動を許可するアプリ)

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-21
"""

from datetime import datetime

import sqlalchemy as sa
from alembic import op

from app.config import APP_TZ
from app.db import seed_data
from app.db.types import Flag, JsonText, Number, TZDateTime

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

# マイグレーションはモデルの将来の変更に影響されないよう、ここで表を定義する
rooms = sa.table("ROOMS", sa.column("ROOM_ID"), sa.column("NAME"), sa.column("SORT_NO", Number(4)))
devices = sa.table(
    "DEVICES",
    sa.column("DEVICE_ID"),
    sa.column("ROOM_ID"),
    sa.column("NAME"),
    sa.column("DEVICE_TYPE"),
    sa.column("ONLINE_FLG", Flag()),
    sa.column("STATE_JSON", JsonText()),
    sa.column("SORT_NO", Number(4)),
    sa.column("UPDATED_AT", TZDateTime()),
)
scenes = sa.table(
    "SCENES", sa.column("SCENE_ID"), sa.column("NAME"), sa.column("SORT_NO", Number(4))
)
scene_actions = sa.table(
    "SCENE_ACTIONS",
    sa.column("SCENE_ID"),
    sa.column("SEQ_NO", Number(3)),
    sa.column("DEVICE_ID"),
    sa.column("ACTION_JSON", JsonText()),
)
app_shortcuts = sa.table(
    "APP_SHORTCUTS",
    sa.column("APP_ID"),
    sa.column("DEVICE_ID"),
    sa.column("NAME"),
    sa.column("APP_NAME"),
    sa.column("SORT_NO", Number(4)),
)
settings = sa.table(
    "SETTINGS",
    sa.column("SETTING_ID", Number(1)),
    sa.column("FONT_SIZE_CD"),
    sa.column("HIGH_CONTRAST_FLG", Flag()),
    sa.column("REDUCE_MOTION_FLG", Flag()),
    sa.column("UPDATED_AT", TZDateTime()),
)


def upgrade() -> None:
    """部屋・家電・シーン・表示設定と、config/apps.yaml のアプリを登録する。"""
    now = datetime.now(APP_TZ)
    op.bulk_insert(rooms, seed_data.ROOMS)
    op.bulk_insert(
        devices,
        [
            {
                "DEVICE_ID": device_id,
                "ROOM_ID": room_id,
                "NAME": name,
                "DEVICE_TYPE": device_type,
                "ONLINE_FLG": True,
                "STATE_JSON": state,
                "SORT_NO": i,
                "UPDATED_AT": now,
            }
            for i, (device_id, room_id, name, device_type, state) in enumerate(
                seed_data.DEVICES, start=1
            )
        ],
    )
    op.bulk_insert(scenes, seed_data.SCENES)
    op.bulk_insert(
        scene_actions,
        [
            {"SCENE_ID": s, "SEQ_NO": n, "DEVICE_ID": d, "ACTION_JSON": a}
            for s, n, d, a in seed_data.SCENE_ACTIONS
        ],
    )
    op.bulk_insert(app_shortcuts, seed_data.load_apps())
    op.bulk_insert(settings, [{**seed_data.SETTINGS, "UPDATED_AT": now}])


def downgrade() -> None:
    """upgrade で登録した初期データを削除する。

    家電を参照している履歴・通知を先に消す(Oracle は外部キーを確かめるため。SQLite は確かめない)。
    """
    for table in (
        "DEVICE_STATE_LOGS",
        "NOTIFICATIONS",
        "SETTINGS",
        "APP_SHORTCUTS",
        "SCENE_ACTIONS",
        "SCENES",
        "DEVICES",
        "ROOMS",
    ):
        op.execute(sa.text(f'DELETE FROM "{table}"'))
