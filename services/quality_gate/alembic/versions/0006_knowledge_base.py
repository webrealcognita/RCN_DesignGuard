"""quality_gate: intelligence knowledge base (entries, history) and the knowledge each AI note and opinion used

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

S = "quality_gate"
TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "kb_entries",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("client", sa.Text, nullable=True),
        sa.Column("region", sa.Text, nullable=True),
        sa.Column("title", sa.Text, nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("source", sa.Text, nullable=False),
        sa.Column("owner", sa.Text, nullable=True),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("review_due", sa.Date, nullable=False),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("created_by", sa.Text, nullable=False),
        sa.Column("created_by_id", sa.Text, nullable=True),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("last_edited_by", sa.Text, nullable=False),
        sa.Column("last_edited_by_id", sa.Text, nullable=True),
        sa.Column("updated_at", TS, nullable=False),
        sa.Column("reviewed_by", sa.Text, nullable=True),
        sa.Column("reviewed_by_id", sa.Text, nullable=True),
        sa.Column("reviewed_on", TS, nullable=True),
        sa.Column("retired_by", sa.Text, nullable=True),
        sa.Column("retired_at", TS, nullable=True),
        schema=S,
    )
    op.create_table(
        "kb_history",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("entry_id", sa.Text, sa.ForeignKey(f"{S}.kb_entries.id", ondelete="CASCADE"), nullable=False,
                  index=True),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("action", sa.Text, nullable=False),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("changed", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("snapshot", JSONB, nullable=False),
        sa.Column("by_name", sa.Text, nullable=False),
        sa.Column("by_id", sa.Text, nullable=True),
        sa.Column("at", TS, nullable=False),
        schema=S,
    )
    op.add_column("ai_notes", sa.Column("knowledge", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
                  schema=S)
    op.add_column("checks", sa.Column("ai_knowledge", JSONB, nullable=True), schema=S)


def downgrade() -> None:
    op.drop_column("checks", "ai_knowledge", schema=S)
    op.drop_column("ai_notes", "knowledge", schema=S)
    op.drop_table("kb_history", schema=S)
    op.drop_table("kb_entries", schema=S)
