"""sources (official document register) and rule re-verification columns on rule_versions

Revision ID: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

S = "designguard"


def upgrade() -> None:
    op.create_table(
        "sources",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("title", sa.Text, nullable=False),
        sa.Column("issuer", sa.Text, nullable=False),
        sa.Column("jurisdiction", sa.Text, nullable=False),
        sa.Column("edition", sa.Text, nullable=False),
        sa.Column("published_on", sa.Date, nullable=True),
        sa.Column("in_force_from", sa.Date, nullable=True),
        sa.Column("url", sa.Text, nullable=True),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("superseded_by", sa.Text, nullable=True),
        sa.Column("notes", sa.Text, nullable=False, server_default=""),
        sa.Column("checked_on", sa.Date, nullable=True),
        sa.Column("checked_by", sa.Text, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_by", sa.Text, nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_by", sa.Text, nullable=True),
        schema=S,
    )
    op.add_column("rule_versions", sa.Column("verified_on", sa.Date, nullable=True), schema=S)
    op.add_column("rule_versions", sa.Column("verified_by", sa.Text, nullable=True), schema=S)
    op.add_column("rule_versions", sa.Column("verified_by_id", sa.Text, nullable=True), schema=S)


def downgrade() -> None:
    op.drop_column("rule_versions", "verified_by_id", schema=S)
    op.drop_column("rule_versions", "verified_by", schema=S)
    op.drop_column("rule_versions", "verified_on", schema=S)
    op.drop_table("sources", schema=S)
