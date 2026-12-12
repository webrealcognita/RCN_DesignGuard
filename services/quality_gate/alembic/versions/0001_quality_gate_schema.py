"""quality_gate schema: rounds, documents, tasks, checks, time_entries, events, notifications, rdms_sync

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

S = "quality_gate"
TS = sa.DateTime(timezone=True)


def _round_fk() -> sa.ForeignKey:
    return sa.ForeignKey(f"{S}.rounds.id", ondelete="CASCADE")


def _false():
    return sa.false()


def upgrade() -> None:
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {S}")
    op.create_table(
        "rounds",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("job_ref", sa.Text, nullable=False),
        sa.Column("round_no", sa.Integer, nullable=False),
        sa.Column("client", sa.Text, nullable=False),
        sa.Column("job_name", sa.Text, nullable=False),
        sa.Column("region", sa.Text, nullable=False),
        sa.Column("client_email", sa.Text, nullable=False),
        sa.Column("rdms_job_id", sa.Text, nullable=True),
        sa.Column("due_date", sa.Date, nullable=True),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("ai_consent", sa.Boolean, nullable=False, server_default=_false()),
        sa.Column("reconciled", sa.Boolean, nullable=False, server_default=_false()),
        sa.Column("scan_mode", sa.Text, nullable=False, server_default="RULES_ONLY"),
        sa.Column("scanned_at", TS, nullable=True),
        sa.Column("token_hash", sa.Text, nullable=True, unique=True),
        sa.Column("token_expires_at", TS, nullable=True),
        sa.Column("client_decided_at", TS, nullable=True),
        sa.Column("client_comment", sa.Text, nullable=True),
        sa.Column("lead_by", sa.Text, nullable=True),
        sa.Column("lead_by_id", sa.Text, nullable=True),
        sa.Column("lead_at", TS, nullable=True),
        sa.Column("qa_by", sa.Text, nullable=True),
        sa.Column("qa_by_id", sa.Text, nullable=True),
        sa.Column("qa_at", TS, nullable=True),
        sa.Column("created_by", sa.Text, nullable=False),
        sa.Column("created_by_id", sa.Text, nullable=True),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
        sa.Column("closed_at", TS, nullable=True),
        sa.UniqueConstraint("job_ref", "round_no", name="rounds_job_ref_round_no_key"),
        schema=S,
    )
    op.create_table(
        "documents",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
        sa.Column("seq", sa.Integer, nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("filename", sa.Text, nullable=False),
        sa.Column("file_key", sa.Text, nullable=False),
        sa.Column("sha256", sa.Text, nullable=False),
        sa.Column("size", sa.Integer, nullable=False),
        sa.Column("pages", sa.Integer, nullable=True),
        sa.Column("superseded", sa.Boolean, nullable=False, server_default=_false()),
        sa.Column("uploaded_by", sa.Text, nullable=False),
        sa.Column("uploaded_at", TS, nullable=False),
        schema=S,
    )
    op.create_table(
        "tasks",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
        sa.Column("seq", sa.Integer, nullable=False),
        sa.Column("source", sa.Text, nullable=False),
        sa.Column("source_file", sa.Text, nullable=False),
        sa.Column("page", sa.Integer, nullable=False),
        sa.Column("description", sa.Text, nullable=False),
        sa.Column("evidence", sa.Text, nullable=False, server_default=""),
        sa.Column("confidence", sa.Float, nullable=True),
        sa.Column("done", sa.Boolean, nullable=False, server_default=_false()),
        sa.Column("done_note", sa.Text, nullable=True),
        sa.Column("done_by", sa.Text, nullable=True),
        sa.Column("done_at", TS, nullable=True),
        sa.Column("created_at", TS, nullable=False),
        schema=S,
    )
    op.create_table(
        "checks",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
        sa.Column("seq", sa.Integer, nullable=False),
        sa.Column("task_id", sa.Text, nullable=True),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("result", sa.Text, nullable=False),
        sa.Column("title", sa.Text, nullable=False),
        sa.Column("explanation", sa.Text, nullable=False),
        sa.Column("qa_evidence", sa.Text, nullable=True),
        sa.Column("qa_by", sa.Text, nullable=True),
        sa.Column("qa_at", TS, nullable=True),
        schema=S,
    )
    op.create_table(
        "time_entries",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
        sa.Column("task_id", sa.Text, sa.ForeignKey(f"{S}.tasks.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Text, nullable=True),
        sa.Column("user_name", sa.Text, nullable=False),
        sa.Column("started_at", TS, nullable=False),
        sa.Column("stopped_at", TS, nullable=True),
        sa.Column("minutes", sa.Integer, nullable=True),
        schema=S,
    )
    op.create_table(
        "events",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("round_id", sa.Text, _round_fk(), nullable=True, index=True),
        sa.Column("ts", TS, nullable=False),
        sa.Column("actor_id", sa.Text, nullable=True),
        sa.Column("actor_name", sa.Text, nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("detail", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        schema=S,
    )
    op.create_table(
        "notifications",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("recipient", sa.Text, nullable=False),
        sa.Column("subject", sa.Text, nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("sent_note", sa.Text, nullable=True),
        sa.Column("sent_by", sa.Text, nullable=True),
        sa.Column("sent_at", TS, nullable=True),
        sa.Column("created_at", TS, nullable=False),
        schema=S,
    )
    op.create_table(
        "rdms_sync",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
        sa.Column("time_entry_id", sa.Text, nullable=False),
        sa.Column("status", sa.Text, nullable=False),
        sa.Column("payload", JSONB, nullable=False),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("exported_at", TS, nullable=True),
        schema=S,
    )


def downgrade() -> None:
    for name in ("rdms_sync", "notifications", "events", "time_entries", "checks", "tasks", "documents", "rounds"):
        op.drop_table(name, schema=S)
