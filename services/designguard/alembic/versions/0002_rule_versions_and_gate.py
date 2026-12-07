"""rule_versions (rule review and validation) and accuracy_runs (Gate 2 report)

Revision ID: 0002
Revises: 0001
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

S = "designguard"


def upgrade() -> None:
    op.create_table(
        "rule_versions",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("library_id", sa.Text, nullable=False),
        sa.Column("rule_id", sa.Text, nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("fields", JSONB, nullable=False),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("effective_from", sa.Date, nullable=True),
        sa.Column("note", sa.Text, nullable=False),
        sa.Column("log", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("created_by", sa.Text, nullable=False),
        sa.Column("created_by_id", sa.Text, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_by", sa.Text, nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("validated_by", sa.Text, nullable=True),
        sa.Column("validated_by_id", sa.Text, nullable=True),
        sa.Column("validated_on", sa.Date, nullable=True),
        sa.UniqueConstraint("library_id", "rule_id", "version", name="rule_versions_rule_version_key"),
        schema=S,
    )
    op.create_table(
        "accuracy_runs",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("run_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("run_by", sa.Text, nullable=False),
        sa.Column("rules_fingerprint", sa.Text, nullable=False),
        sa.Column("summary", JSONB, nullable=False),
        sa.Column("cases", JSONB, nullable=False),
        schema=S,
    )


def downgrade() -> None:
    op.drop_table("accuracy_runs", schema=S)
    op.drop_table("rule_versions", schema=S)
