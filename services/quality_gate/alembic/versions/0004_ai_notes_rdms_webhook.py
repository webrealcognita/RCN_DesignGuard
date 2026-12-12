"""quality_gate: AI notes (task plan, Team Leader handover) and RDMS webhook delivery attempts

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

S = "quality_gate"
TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "ai_notes",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("round_id", sa.Text, sa.ForeignKey(f"{S}.rounds.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("payload", JSONB, nullable=False),
        sa.Column("provider", sa.Text, nullable=True),
        sa.Column("model", sa.Text, nullable=True),
        sa.Column("prompt_version", sa.Text, nullable=True),
        sa.Column("created_by_id", sa.Text, nullable=True),
        sa.Column("created_by_name", sa.Text, nullable=False),
        sa.Column("created_at", TS, nullable=False),
        sa.UniqueConstraint("round_id", "kind", name="ai_notes_round_id_kind_key"),
        schema=S,
    )
    op.add_column("rdms_sync", sa.Column("attempts", sa.Integer, nullable=False, server_default="0"), schema=S)
    op.add_column("rdms_sync", sa.Column("last_error", sa.Text, nullable=True), schema=S)
    op.add_column("rdms_sync", sa.Column("sent_at", TS, nullable=True), schema=S)


def downgrade() -> None:
    op.drop_column("rdms_sync", "sent_at", schema=S)
    op.drop_column("rdms_sync", "last_error", schema=S)
    op.drop_column("rdms_sync", "attempts", schema=S)
    op.drop_table("ai_notes", schema=S)
