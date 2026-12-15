"""intelligence schema: entries (searchable copy of module knowledge), module_sync, sync_runs

Revision ID: 0001
Revises:
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

SCHEMA = "intelligence"
TS = sa.DateTime(timezone=True)
SEARCH_SQL = ("setweight(to_tsvector('english', coalesce(title, '')), 'A') || "
              "setweight(to_tsvector('english', coalesce(body, '') || ' ' || coalesce(source, '') || ' ' || "
              "coalesce(client, '') || ' ' || coalesce(region, '') || ' ' || coalesce(subkind, '')), 'B')")


def upgrade() -> None:
    op.create_table(
        "entries",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("module", sa.Text, nullable=False, index=True),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("subkind", sa.Text, nullable=True),
        sa.Column("category", sa.Text, nullable=False),
        sa.Column("title", sa.Text, nullable=False),
        sa.Column("body", sa.Text, nullable=False, server_default=""),
        sa.Column("client", sa.Text, nullable=True),
        sa.Column("region", sa.Text, nullable=True),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("status_note", sa.Text, nullable=True),
        sa.Column("source", sa.Text, nullable=True),
        sa.Column("owner", sa.Text, nullable=True),
        sa.Column("version", sa.Text, nullable=True),
        sa.Column("review_due", sa.Date, nullable=True),
        sa.Column("updated_on", sa.Date, nullable=True),
        sa.Column("link", sa.Text, nullable=True),
        sa.Column("synced_at", TS, nullable=False),
        sa.Column("search", TSVECTOR, sa.Computed(SEARCH_SQL, persisted=True)),
        schema=SCHEMA,
    )
    op.create_index("ix_entries_search", "entries", ["search"], postgresql_using="gin", schema=SCHEMA)
    op.create_table(
        "module_sync",
        sa.Column("module", sa.Text, primary_key=True),
        sa.Column("last_try_at", TS, nullable=True),
        sa.Column("last_ok_at", TS, nullable=True),
        sa.Column("entries", sa.Integer, nullable=False, server_default="0"),
        sa.Column("error", sa.Text, nullable=True),
        schema=SCHEMA,
    )
    op.create_table(
        "sync_runs",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("started_at", TS, nullable=False),
        sa.Column("finished_at", TS, nullable=True),
        sa.Column("started_by", sa.Text, nullable=False),
        sa.Column("results", JSONB, nullable=False, server_default="{}"),
        schema=SCHEMA,
    )


def downgrade() -> None:
    for t in ("sync_runs", "module_sync", "entries"):
        op.drop_table(t, schema=SCHEMA)
