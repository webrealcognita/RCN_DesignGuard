"""estimating schema: estimates, candidates, ai_reads, rate_libraries, rapid_projects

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

SCHEMA = "estimating"
TS = sa.DateTime(timezone=True)
metadata = sa.MetaData(schema=SCHEMA)


def _estimate_fk() -> sa.ForeignKey:
    return sa.ForeignKey(f"{SCHEMA}.estimates.id", ondelete="CASCADE")


# One estimate per row: MASTER, or a SALES / PRODUCTION copy of one (parent_id). `doc` is the pilot's project
# document (meta, inputs, rates, custom lines, base, variations, options, QA ticks, audit). `editors` = ids of the
# people who changed figures since the last approval: none of them may approve.
estimates = sa.Table(
    "estimates", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("job_ref", sa.Text, nullable=False, index=True),
    sa.Column("kind", sa.Text, nullable=False),
    sa.Column("parent_id", sa.Text, sa.ForeignKey(f"{SCHEMA}.estimates.id"), nullable=True),
    sa.Column("title", sa.Text, nullable=False),
    sa.Column("doc", JSONB, nullable=False),
    sa.Column("version", sa.Integer, nullable=False, server_default="1"),
    sa.Column("ai_consent_scope", sa.Text, nullable=False, server_default="NONE"),
    sa.Column("editors", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
    sa.Column("rate_library", JSONB, nullable=True),
    sa.Column("approved_by", sa.Text, nullable=True),
    sa.Column("approved_by_id", sa.Text, nullable=True),
    sa.Column("approved_at", TS, nullable=True),
    sa.Column("created_by", sa.Text, nullable=False),
    sa.Column("created_by_id", sa.Text, nullable=True),
    sa.Column("created_at", TS, nullable=False),
    sa.Column("updated_at", TS, nullable=False),
)

# Suggested measurements: from DesignGuard's drawing reading or an AI read of a sheet. Never a verified value:
# applying one fills the input unverified, and the estimator checks it.
candidates = sa.Table(
    "candidates", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("estimate_id", sa.Text, _estimate_fk(), nullable=False, index=True),
    sa.Column("origin", sa.Text, nullable=False),          # DESIGNGUARD | AI
    sa.Column("read_id", sa.Text, nullable=True),
    sa.Column("field", sa.Text, nullable=False),
    sa.Column("value", sa.Float, nullable=False),
    sa.Column("source", sa.Text, nullable=False),
    sa.Column("reason", sa.Text, nullable=False, server_default=""),
    sa.Column("status", sa.Text, nullable=False, server_default="OPEN"),   # OPEN | APPLIED | DISMISSED
    sa.Column("decided_by", sa.Text, nullable=True),
    sa.Column("decided_at", TS, nullable=True),
    sa.Column("created_at", TS, nullable=False),
)

ai_reads = sa.Table(
    "ai_reads", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("estimate_id", sa.Text, _estimate_fk(), nullable=False, index=True),
    sa.Column("file_key", sa.Text, nullable=False),
    sa.Column("filename", sa.Text, nullable=False),
    sa.Column("page", sa.Integer, nullable=False),
    sa.Column("status", sa.Text, nullable=False),          # RUNNING | DONE | FAILED
    sa.Column("error", sa.Text, nullable=True),
    sa.Column("notes", sa.Text, nullable=True),
    sa.Column("provider", sa.Text, nullable=True),
    sa.Column("model", sa.Text, nullable=True),
    sa.Column("found", sa.Integer, nullable=False, server_default="0"),
    sa.Column("started_by", sa.Text, nullable=False),
    sa.Column("started_by_id", sa.Text, nullable=True),
    sa.Column("started_at", TS, nullable=False),
    sa.Column("finished_at", TS, nullable=True),
)

# A client's rates for the 51 BOQ lines. An edit makes it a draft again (version + 1); someone other than the
# last editor reviews it before estimates may use it.
rate_libraries = sa.Table(
    "rate_libraries", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("client", sa.Text, nullable=False),
    sa.Column("region", sa.Text, nullable=False),
    sa.Column("effective_date", sa.Date, nullable=True),
    sa.Column("rates", JSONB, nullable=False),
    sa.Column("status", sa.Text, nullable=False, server_default="DRAFT"),   # DRAFT | REVIEWED
    sa.Column("version", sa.Integer, nullable=False, server_default="1"),
    sa.Column("last_editor", sa.Text, nullable=False),
    sa.Column("last_editor_id", sa.Text, nullable=True),
    sa.Column("reviewed_by", sa.Text, nullable=True),
    sa.Column("reviewed_by_id", sa.Text, nullable=True),
    sa.Column("reviewed_at", TS, nullable=True),
    sa.Column("created_at", TS, nullable=False),
    sa.Column("updated_at", TS, nullable=False),
)

rapid_projects = sa.Table(
    "rapid_projects", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("job_ref", sa.Text, nullable=True, index=True),
    sa.Column("title", sa.Text, nullable=False),
    sa.Column("doc", JSONB, nullable=False),
    sa.Column("version", sa.Integer, nullable=False, server_default="1"),
    sa.Column("created_by", sa.Text, nullable=False),
    sa.Column("created_by_id", sa.Text, nullable=True),
    sa.Column("created_at", TS, nullable=False),
    sa.Column("updated_at", TS, nullable=False),
)


def upgrade() -> None:
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}")
    metadata.create_all(op.get_bind(), checkfirst=False)


def downgrade() -> None:
    for t in ("candidates", "ai_reads", "estimates", "rate_libraries", "rapid_projects"):
        op.drop_table(t, schema=SCHEMA)
