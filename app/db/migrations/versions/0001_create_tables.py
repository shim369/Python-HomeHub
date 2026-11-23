"""9テーブルを作成する(設計書 6.1・6.2)

Revision ID: 0001
Revises:
Create Date: 2026-11-21
"""

import sqlalchemy as sa
from alembic import op

from app.db.types import Flag, IdentityKey, JsonText, Number, TZDateTime

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

# Oracle のときだけ CLOB に IS JSON 制約を付ける(6.2)
# (制約名, テーブル, 列)。制約名は30文字以内
JSON_CHECKS = [
    ("CK_DEVICES_STATE_JSON", "DEVICES", "STATE_JSON"),
    ("CK_DSL_CHANGED_JSON", "DEVICE_STATE_LOGS", "CHANGED_JSON"),
    ("CK_SCENE_ACTIONS_ACTION_JSON", "SCENE_ACTIONS", "ACTION_JSON"),
]


def upgrade() -> None:
    """9テーブルを作成する。Oracle のときは JSON の列に IS JSON 制約も付ける。"""
    op.create_table(
        "ROOMS",
        sa.Column("ROOM_ID", sa.String(32), nullable=False),
        sa.Column("NAME", sa.String(50), nullable=False),
        sa.Column("SORT_NO", Number(4), nullable=False),
        sa.PrimaryKeyConstraint("ROOM_ID", name="PK_ROOMS"),
    )
    op.create_table(
        "DEVICES",
        sa.Column("DEVICE_ID", sa.String(32), nullable=False),
        sa.Column("ROOM_ID", sa.String(32), nullable=False),
        sa.Column("NAME", sa.String(100), nullable=False),
        sa.Column("DEVICE_TYPE", sa.String(16), nullable=False),
        sa.Column("ONLINE_FLG", Flag(), nullable=False),
        sa.Column("STATE_JSON", JsonText(), nullable=False),
        sa.Column("SORT_NO", Number(4), nullable=False),
        sa.Column("UPDATED_AT", TZDateTime(), nullable=False),
        sa.ForeignKeyConstraint(["ROOM_ID"], ["ROOMS.ROOM_ID"], name="FK_DEVICES_ROOMS"),
        sa.PrimaryKeyConstraint("DEVICE_ID", name="PK_DEVICES"),
    )
    op.create_table(
        "DEVICE_STATE_LOGS",
        sa.Column("LOG_ID", IdentityKey, sa.Identity(), nullable=False),
        sa.Column("DEVICE_ID", sa.String(32), nullable=False),
        sa.Column("CHANGED_JSON", JsonText(), nullable=False),
        sa.Column("SOURCE", sa.String(16), nullable=False),
        sa.Column("CREATED_AT", TZDateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["DEVICE_ID"], ["DEVICES.DEVICE_ID"], name="FK_DEVICE_STATE_LOGS_DEVICES"
        ),
        sa.PrimaryKeyConstraint("LOG_ID", name="PK_DEVICE_STATE_LOGS"),
        sqlite_autoincrement=True,
    )
    op.create_table(
        "SCENES",
        sa.Column("SCENE_ID", sa.String(32), nullable=False),
        sa.Column("NAME", sa.String(50), nullable=False),
        sa.Column("SORT_NO", Number(4), nullable=False),
        sa.PrimaryKeyConstraint("SCENE_ID", name="PK_SCENES"),
    )
    op.create_table(
        "SCENE_ACTIONS",
        sa.Column("SCENE_ID", sa.String(32), nullable=False),
        sa.Column("SEQ_NO", Number(3), nullable=False),
        sa.Column("DEVICE_ID", sa.String(32), nullable=False),
        sa.Column("ACTION_JSON", JsonText(), nullable=False),
        sa.ForeignKeyConstraint(["SCENE_ID"], ["SCENES.SCENE_ID"], name="FK_SCENE_ACTIONS_SCENES"),
        sa.ForeignKeyConstraint(
            ["DEVICE_ID"], ["DEVICES.DEVICE_ID"], name="FK_SCENE_ACTIONS_DEVICES"
        ),
        sa.PrimaryKeyConstraint("SCENE_ID", "SEQ_NO", name="PK_SCENE_ACTIONS"),
    )
    op.create_table(
        "NOTIFICATIONS",
        sa.Column("NOTIFICATION_ID", IdentityKey, sa.Identity(), nullable=False),
        sa.Column("DEVICE_ID", sa.String(32), nullable=True),
        sa.Column("LEVEL_CD", sa.String(8), nullable=False),
        sa.Column("MESSAGE", sa.String(200), nullable=False),
        sa.Column("READ_FLG", Flag(), nullable=False),
        sa.Column("CREATED_AT", TZDateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["DEVICE_ID"], ["DEVICES.DEVICE_ID"], name="FK_NOTIFICATIONS_DEVICES"
        ),
        sa.PrimaryKeyConstraint("NOTIFICATION_ID", name="PK_NOTIFICATIONS"),
        sqlite_autoincrement=True,
    )
    op.create_table(
        "APP_SHORTCUTS",
        sa.Column("APP_ID", sa.String(32), nullable=False),
        sa.Column("DEVICE_ID", sa.String(32), nullable=False),
        sa.Column("NAME", sa.String(50), nullable=False),
        sa.Column("APP_NAME", sa.String(100), nullable=False),
        sa.Column("SORT_NO", Number(4), nullable=False),
        sa.ForeignKeyConstraint(
            ["DEVICE_ID"], ["DEVICES.DEVICE_ID"], name="FK_APP_SHORTCUTS_DEVICES"
        ),
        sa.PrimaryKeyConstraint("APP_ID", name="PK_APP_SHORTCUTS"),
    )
    op.create_table(
        "PAIRED_CLIENTS",
        sa.Column("CLIENT_ID", sa.String(36), nullable=False),
        sa.Column("NAME", sa.String(50), nullable=False),
        sa.Column("TOKEN_HASH", sa.CHAR(64), nullable=False),
        sa.Column("CREATED_AT", TZDateTime(), nullable=False),
        sa.Column("LAST_USED_AT", TZDateTime(), nullable=True),
        sa.Column("REVOKED_FLG", Flag(), nullable=False),
        sa.PrimaryKeyConstraint("CLIENT_ID", name="PK_PAIRED_CLIENTS"),
        sa.UniqueConstraint("TOKEN_HASH", name="UQ_PAIRED_CLIENTS_TOKEN_HASH"),
    )
    op.create_table(
        "SETTINGS",
        sa.Column("SETTING_ID", Number(1), nullable=False),
        sa.Column("FONT_SIZE_CD", sa.String(8), nullable=False),
        sa.Column("HIGH_CONTRAST_FLG", Flag(), nullable=False),
        sa.Column("REDUCE_MOTION_FLG", Flag(), nullable=False),
        sa.Column("UPDATED_AT", TZDateTime(), nullable=False),
        sa.PrimaryKeyConstraint("SETTING_ID", name="PK_SETTINGS"),
    )

    if op.get_bind().dialect.name == "oracle":
        for name, table, column in JSON_CHECKS:
            op.create_check_constraint(op.f(name), table, f"{column} IS JSON")


def downgrade() -> None:
    """9テーブルを、外部キーの参照先が後になる順に削除する。"""
    for table in (
        "SETTINGS",
        "PAIRED_CLIENTS",
        "APP_SHORTCUTS",
        "NOTIFICATIONS",
        "SCENE_ACTIONS",
        "SCENES",
        "DEVICE_STATE_LOGS",
        "DEVICES",
        "ROOMS",
    ):
        op.drop_table(table)
