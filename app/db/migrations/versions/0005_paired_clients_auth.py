"""PAIRED_CLIENTS に KIND・ROLE_CD・EXPIRES_AT を足す(cloud モードの認証。設計書 5.6・6.2、Issue #60)

すでにある端末は、local モードでペアリングしたスマホなので、phone・member・期限なしにする。

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-17
"""

import sqlalchemy as sa
from alembic import op

from app.db.types import TZDateTime

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """端末の種類・役割・期限の列を足す。"""
    with op.batch_alter_table("PAIRED_CLIENTS") as batch:
        batch.add_column(sa.Column("KIND", sa.String(8), nullable=False, server_default="phone"))
        batch.add_column(
            sa.Column("ROLE_CD", sa.String(8), nullable=False, server_default="member")
        )
        batch.add_column(sa.Column("EXPIRES_AT", TZDateTime(), nullable=True))


def downgrade() -> None:
    """足した列を消す。"""
    with op.batch_alter_table("PAIRED_CLIENTS") as batch:
        batch.drop_column("EXPIRES_AT")
        batch.drop_column("ROLE_CD")
        batch.drop_column("KIND")
