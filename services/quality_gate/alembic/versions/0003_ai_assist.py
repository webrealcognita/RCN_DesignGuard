"""quality_gate: AI consent scope, AI runs and suggestions, AI check results

Revision ID: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

S = "quality_gate"
TS = sa.DateTime(timezone=True)
CHECK_COLS = (("ai_result", sa.Text), ("ai_explanation", sa.Text), ("ai_evidence", sa.Text),
              ("ai_model", sa.Text), ("ai_compared", sa.Text), ("ai_at", TS))


def _round_fk() -> sa.ForeignKey:
    return sa.ForeignKey(f"{S}.rounds.id", ondelete="CASCADE")


def upgrade() -> None:
    op.add_column("rounds", sa.Column("ai_consent_scope", sa.Text, nullable=False, server_default="NONE"), schema=S)
    op.execute(f"UPDATE {S}.rounds SET ai_consent_scope = 'LOCAL' WHERE ai_consent")
    op.drop_column("rounds", "ai_consent", schema=S)

    op.create_table(
        "ai_runs",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("total", sa.Integer, nullable=False, server_default="0"),
        sa.Column("done", sa.Integer, nullable=False, server_default="0"),
        sa.Column("provider", sa.Text, nullable=True),
        sa.Column("model", sa.Text, nullable=True),
        sa.Column("error", sa.Text, nullable=True),
        sa.Column("started_by", sa.Text, nullable=False),
        sa.Column("started_by_id", sa.Text, nullable=True),
        sa.Column("started_at", TS, nullable=False),
        sa.Column("finished_at", TS, nullable=True),
        schema=S,
    )
    op.create_table(
        "ai_suggestions",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
        sa.Column("run_id", sa.Text, nullable=False),
        sa.Column("source_file", sa.Text, nullable=False),
        sa.Column("page", sa.Integer, nullable=False),
        sa.Column("description", sa.Text, nullable=False),
        sa.Column("evidence", sa.Text, nullable=True),
        sa.Column("location", sa.Text, nullable=True),
        sa.Column("confidence", sa.Text, nullable=True),
        sa.Column("status", sa.Text, nullable=False, server_default="PENDING"),
        sa.Column("decided_by", sa.Text, nullable=True),
        sa.Column("decided_by_id", sa.Text, nullable=True),
        sa.Column("decided_at", TS, nullable=True),
        sa.Column("task_id", sa.Text, nullable=True),
        sa.Column("created_at", TS, nullable=False),
        schema=S,
    )
    for name, typ in CHECK_COLS:
        op.add_column("checks", sa.Column(name, typ, nullable=True), schema=S)


def downgrade() -> None:
    for name, _ in reversed(CHECK_COLS):
        op.drop_column("checks", name, schema=S)
    op.drop_table("ai_suggestions", schema=S)
    op.drop_table("ai_runs", schema=S)
    op.add_column("rounds", sa.Column("ai_consent", sa.Boolean, nullable=False, server_default=sa.false()), schema=S)
    op.execute(f"UPDATE {S}.rounds SET ai_consent = true WHERE ai_consent_scope <> 'NONE'")
    op.drop_column("rounds", "ai_consent_scope", schema=S)
