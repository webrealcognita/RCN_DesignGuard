"""designguard schema: projects, file_texts, activity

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

S = "designguard"


def upgrade() -> None:
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {S}")
    op.create_table(
        "projects",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("job_ref", sa.Text, nullable=True, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
        sa.Column("doc", JSONB, nullable=False),
        schema=S,
    )
    op.create_table(
        "file_texts",
        sa.Column("project_id", sa.Text, sa.ForeignKey(f"{S}.projects.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("file_id", sa.Text, primary_key=True),
        sa.Column("page_text", JSONB, nullable=False),
        schema=S,
    )
    op.create_table(
        "activity",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("ts", sa.DateTime(timezone=True), nullable=False),
        sa.Column("actor_id", sa.Text, nullable=True),
        sa.Column("actor_name", sa.Text, nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("text", sa.Text, nullable=False),
        sa.Column("project_id", sa.Text, nullable=True),
        sa.Column("project", sa.Text, nullable=True),
        sa.Column("job_ref", sa.Text, nullable=True),
        sa.Column("extra", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        schema=S,
    )
    op.execute(f"CREATE INDEX activity_ts_idx ON {S}.activity (ts DESC)")


def downgrade() -> None:
    op.drop_table("activity", schema=S)
    op.drop_table("file_texts", schema=S)
    op.drop_table("projects", schema=S)
