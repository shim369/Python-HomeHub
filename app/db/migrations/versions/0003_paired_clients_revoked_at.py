"""PAIRED_CLIENTS に REVOKED_AT(解除した日時)を足す

10.2「解除した端末(PAIRED_CLIENTS)は30日後に削除する」のため(docs/questions.md Q-UI-05)。

Revision ID: 0003
Revises: 0002
Create Date: 2026-11-24
"""

import sqlalchemy as sa
from alembic import op

from app.db.types import TZDateTime

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """PAIRED_CLIENTS に REVOKED_AT(NULL 可)を足す。"""
    with op.batch_alter_table("PAIRED_CLIENTS") as batch:
        batch.add_column(sa.Column("REVOKED_AT", TZDateTime(), nullable=True))


def downgrade() -> None:
    """REVOKED_AT を消す。"""
    with op.batch_alter_table("PAIRED_CLIENTS") as batch:
        batch.drop_column("REVOKED_AT")
