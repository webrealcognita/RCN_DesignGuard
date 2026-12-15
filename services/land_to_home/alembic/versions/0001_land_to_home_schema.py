"""land_to_home schema: catalogues (product ranges), assessments, history

Revision ID: 0001
Revises:
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

SCHEMA = "land_to_home"
TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "catalogues",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("name", sa.Text, nullable=False),
        sa.Column("client", sa.Text, nullable=False, server_default=""),
        sa.Column("training", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("products", JSONB, nullable=False),
        sa.Column("status", sa.Text, nullable=False, server_default="DRAFT"),
        sa.Column("version", sa.Integer, nullable=False, server_default="1"),
        sa.Column("last_editor", sa.Text, nullable=False),
        sa.Column("last_editor_id", sa.Text, nullable=True),
        sa.Column("reviewed_by", sa.Text, nullable=True),
        sa.Column("reviewed_by_id", sa.Text, nullable=True),
        sa.Column("reviewed_at", TS, nullable=True),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
        schema=SCHEMA,
    )
    op.create_table(
        "assessments",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("job_ref", sa.Text, nullable=True, index=True),
        sa.Column("title", sa.Text, nullable=False),
        sa.Column("client", sa.Text, nullable=False, server_default=""),
        sa.Column("training", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("catalogue_id", sa.Text, sa.ForeignKey(f"{SCHEMA}.catalogues.id", ondelete="SET NULL"), nullable=True),
        sa.Column("doc", JSONB, nullable=False),
        sa.Column("version", sa.Integer, nullable=False, server_default="1"),
        sa.Column("result", JSONB, nullable=True),
        sa.Column("result_of", sa.Integer, nullable=True),
        sa.Column("plan_result", JSONB, nullable=True),
        sa.Column("plan_of", sa.Integer, nullable=True),
        sa.Column("chosen", JSONB, nullable=True),
        sa.Column("chosen_of", sa.Integer, nullable=True),
        sa.Column("ai_consent_scope", sa.Text, nullable=False, server_default="NONE"),
        sa.Column("ai_note", JSONB, nullable=True),
        sa.Column("rapid", JSONB, nullable=True),
        sa.Column("created_by", sa.Text, nullable=False),
        sa.Column("created_by_id", sa.Text, nullable=True),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
        schema=SCHEMA,
    )
    op.create_table(
        "history",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("assessment_id", sa.Text, sa.ForeignKey(f"{SCHEMA}.assessments.id", ondelete="CASCADE"),
                  nullable=False, index=True),
        sa.Column("at", TS, nullable=False),
        sa.Column("actor", sa.Text, nullable=False),
        sa.Column("action", sa.Text, nullable=False),
        sa.Column("detail", sa.Text, nullable=False, server_default=""),
        schema=SCHEMA,
    )


def downgrade() -> None:
    for t in ("history", "assessments", "catalogues"):
        op.drop_table(t, schema=SCHEMA)
