"""PC 操作の機能を外す:PC の家電・書斎・APP_SHORTCUTS を消す

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-17
"""

import sqlalchemy as sa
from alembic import op

from app.db.types import Number

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

PC_DEVICES = """(SELECT "DEVICE_ID" FROM "DEVICES" WHERE "DEVICE_TYPE" = 'pc')"""


def upgrade() -> None:
    """PC を参照している行を先に消してから、PC と、家電がなくなった書斎を消す。"""
    op.drop_table("APP_SHORTCUTS")
    for table in ("DEVICE_STATE_LOGS", "NOTIFICATIONS", "SCENE_ACTIONS"):
        op.execute(sa.text(f'DELETE FROM "{table}" WHERE "DEVICE_ID" IN {PC_DEVICES}'))
    op.execute(sa.text("""DELETE FROM "DEVICES" WHERE "DEVICE_TYPE" = 'pc'"""))
    op.execute(
        sa.text(
            """DELETE FROM "ROOMS" WHERE "ROOM_ID" = 'study' """
            """AND NOT EXISTS (SELECT 1 FROM "DEVICES" WHERE "DEVICES"."ROOM_ID" = 'study')"""
        )
    )


def downgrade() -> None:
    """APP_SHORTCUTS を空の表として作り直す。消した PC・履歴・書斎は戻らない。"""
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
