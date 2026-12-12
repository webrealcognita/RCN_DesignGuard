"""quality_gate: AI accuracy runs on the synthetic test set (fictional)

Revision ID: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

S = "quality_gate"
TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "accuracy_runs",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("total", sa.Integer, nullable=False, server_default="0"),
        sa.Column("done", sa.Integer, nullable=False, server_default="0"),
        sa.Column("provider", sa.Text, nullable=True),
        sa.Column("model", sa.Text, nullable=True),
        sa.Column("totals", JSONB, nullable=True),
        sa.Column("error", sa.Text, nullable=True),
        sa.Column("started_by", sa.Text, nullable=False),
        sa.Column("started_by_id", sa.Text, nullable=True),
        sa.Column("started_at", TS, nullable=False),
        sa.Column("ended_at", TS, nullable=True),
        schema=S,
    )
    op.create_table(
        "accuracy_results",
        sa.Column("run_id", sa.Text, sa.ForeignKey(f"{S}.accuracy_runs.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("case_id", sa.Text, primary_key=True),
        sa.Column("step", sa.Text, primary_key=True),
        sa.Column("seq", sa.Integer, nullable=False),
        sa.Column("detail", JSONB, nullable=False),
        sa.Column("created_at", TS, nullable=False),
        schema=S,
    )


def downgrade() -> None:
    op.drop_table("accuracy_results", schema=S)
    op.drop_table("accuracy_runs", schema=S)
