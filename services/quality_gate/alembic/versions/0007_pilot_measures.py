"""quality_gate: pilot success measures (targets), the follow-up flag on rounds and the AI instruction rating on changes

Revision ID: 0007
Revises: 0006
"""
import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

S = "quality_gate"


def upgrade() -> None:
    op.create_table(
        "measure_targets",
        sa.Column("key", sa.Text, primary_key=True),
        sa.Column("target", sa.Text, nullable=False),
        sa.Column("set_by", sa.Text, nullable=False),
        sa.Column("set_by_id", sa.Text, nullable=True),
        sa.Column("set_on", sa.DateTime(timezone=True), nullable=False),
        schema=S,
    )
    op.add_column("rounds", sa.Column("follows_missed", sa.Boolean, nullable=False, server_default=sa.false()),
                  schema=S)
    op.add_column("tasks", sa.Column("ai_rewrite", sa.Boolean, nullable=True), schema=S)


def downgrade() -> None:
    op.drop_column("tasks", "ai_rewrite", schema=S)
    op.drop_column("rounds", "follows_missed", schema=S)
    op.drop_table("measure_targets", schema=S)
