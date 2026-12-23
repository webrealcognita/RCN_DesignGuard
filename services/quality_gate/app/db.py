"""PostgreSQL access for the engine: SQLAlchemy Core tables in schema `quality_gate`, migrated by Alembic."""
import json
import os
from functools import lru_cache
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

SCHEMA = "quality_gate"
_ROOT = Path(__file__).resolve().parent.parent

metadata = sa.MetaData(schema=SCHEMA)
TS = sa.DateTime(timezone=True)


def _round_fk() -> sa.ForeignKey:
    return sa.ForeignKey(f"{SCHEMA}.rounds.id", ondelete="CASCADE")


rounds = sa.Table(
    "rounds", metadata,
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
    sa.Column("ai_consent_scope", sa.Text, nullable=False, server_default="NONE"),
    sa.Column("reconciled", sa.Boolean, nullable=False, server_default=sa.false()),
    sa.Column("scan_mode", sa.Text, nullable=False, server_default="RULES_ONLY"),
    sa.Column("scanned_at", TS, nullable=True),
    sa.Column("token_hash", sa.Text, nullable=True, unique=True),
    sa.Column("token_expires_at", TS, nullable=True),
    sa.Column("client_decided_at", TS, nullable=True),
    sa.Column("client_comment", sa.Text, nullable=True),
    sa.Column("lead_by", sa.Text, nullable=True),
    sa.Column("lead_by_id", sa.Text, nullable=True),
    sa.Column("lead_at", TS, nullable=True),
    sa.Column("lead_note", sa.Text, nullable=True),
    sa.Column("qa_by", sa.Text, nullable=True),
    sa.Column("qa_by_id", sa.Text, nullable=True),
    sa.Column("qa_at", TS, nullable=True),
    sa.Column("qa_note", sa.Text, nullable=True),
    sa.Column("created_by", sa.Text, nullable=False),
    sa.Column("created_by_id", sa.Text, nullable=True),
    sa.Column("created_at", TS, nullable=False),
    sa.Column("updated_at", TS, nullable=False),
    sa.Column("closed_at", TS, nullable=True),
    sa.Column("follows_missed", sa.Boolean, nullable=False, server_default=sa.false()),  # client says changes were missed
    sa.UniqueConstraint("job_ref", "round_no", name="rounds_job_ref_round_no_key"),
)

documents = sa.Table(
    "documents", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
    sa.Column("seq", sa.Integer, nullable=False),
    sa.Column("kind", sa.Text, nullable=False),
    sa.Column("filename", sa.Text, nullable=False),
    sa.Column("file_key", sa.Text, nullable=False),
    sa.Column("sha256", sa.Text, nullable=False),
    sa.Column("size", sa.Integer, nullable=False),
    sa.Column("pages", sa.Integer, nullable=True),
    sa.Column("superseded", sa.Boolean, nullable=False, server_default=sa.false()),
    sa.Column("uploaded_by", sa.Text, nullable=False),
    sa.Column("uploaded_at", TS, nullable=False),
)

tasks = sa.Table(
    "tasks", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
    sa.Column("seq", sa.Integer, nullable=False),
    sa.Column("source", sa.Text, nullable=False),
    sa.Column("source_file", sa.Text, nullable=False),
    sa.Column("page", sa.Integer, nullable=False),
    sa.Column("description", sa.Text, nullable=False),
    sa.Column("evidence", sa.Text, nullable=False, server_default=""),
    sa.Column("confidence", sa.Float, nullable=True),
    sa.Column("done", sa.Boolean, nullable=False, server_default=sa.false()),
    sa.Column("done_note", sa.Text, nullable=True),
    sa.Column("done_by", sa.Text, nullable=True),
    sa.Column("done_at", TS, nullable=True),
    sa.Column("created_at", TS, nullable=False),
    sa.Column("ai_rewrite", sa.Boolean, nullable=True),   # done with an AI instruction: did it need rewriting?
)

checks = sa.Table(
    "checks", metadata,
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
    sa.Column("ai_result", sa.Text, nullable=True),
    sa.Column("ai_explanation", sa.Text, nullable=True),
    sa.Column("ai_evidence", sa.Text, nullable=True),
    sa.Column("ai_model", sa.Text, nullable=True),
    sa.Column("ai_compared", sa.Text, nullable=True),
    sa.Column("ai_at", TS, nullable=True),
    sa.Column("ai_knowledge", JSONB, nullable=True),   # [{id, version, title}] sent with the AI check
)

ai_runs = sa.Table(
    "ai_runs", metadata,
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
)

ai_suggestions = sa.Table(
    "ai_suggestions", metadata,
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
)

time_entries = sa.Table(
    "time_entries", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
    sa.Column("task_id", sa.Text, sa.ForeignKey(f"{SCHEMA}.tasks.id", ondelete="CASCADE"), nullable=False),
    sa.Column("user_id", sa.Text, nullable=True),
    sa.Column("user_name", sa.Text, nullable=False),
    sa.Column("started_at", TS, nullable=False),
    sa.Column("stopped_at", TS, nullable=True),
    sa.Column("minutes", sa.Integer, nullable=True),
)

events = sa.Table(
    "events", metadata,
    sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
    sa.Column("round_id", sa.Text, _round_fk(), nullable=True, index=True),
    sa.Column("ts", TS, nullable=False),
    sa.Column("actor_id", sa.Text, nullable=True),
    sa.Column("actor_name", sa.Text, nullable=False),
    sa.Column("kind", sa.Text, nullable=False),
    sa.Column("detail", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
)

notifications = sa.Table(
    "notifications", metadata,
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
)

rdms_sync = sa.Table(
    "rdms_sync", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("round_id", sa.Text, _round_fk(), nullable=False, index=True),
    sa.Column("time_entry_id", sa.Text, nullable=False),
    sa.Column("status", sa.Text, nullable=False),
    sa.Column("payload", JSONB, nullable=False),
    sa.Column("created_at", TS, nullable=False),
    sa.Column("exported_at", TS, nullable=True),
    sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
    sa.Column("last_error", sa.Text, nullable=True),
    sa.Column("sent_at", TS, nullable=True),
)

ai_notes = sa.Table(
    "ai_notes", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("round_id", sa.Text, _round_fk(), nullable=False),
    sa.Column("kind", sa.Text, nullable=False),
    sa.Column("status", sa.Text, nullable=False),
    sa.Column("payload", JSONB, nullable=False),
    sa.Column("provider", sa.Text, nullable=True),
    sa.Column("model", sa.Text, nullable=True),
    sa.Column("prompt_version", sa.Text, nullable=True),
    sa.Column("created_by_id", sa.Text, nullable=True),
    sa.Column("created_by_name", sa.Text, nullable=False),
    sa.Column("created_at", TS, nullable=False),
    sa.Column("knowledge", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),   # [{id, version, title}]
    sa.UniqueConstraint("round_id", "kind", name="ai_notes_round_id_kind_key"),
)

# AI accuracy check on the synthetic test set (accuracy.py): one row per run, one result per step.
accuracy_runs = sa.Table(
    "accuracy_runs", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("status", sa.Text, nullable=False),
    sa.Column("total", sa.Integer, nullable=False, server_default="0"),
    sa.Column("done", sa.Integer, nullable=False, server_default="0"),
    sa.Column("provider", sa.Text, nullable=True),
    sa.Column("model", sa.Text, nullable=True),
    sa.Column("totals", JSONB, nullable=True),
    sa.Column("error", sa.Text, nullable=True),
    sa.Column("started_by", sa.Text, nullable=False),
    sa.Column("started_by_id", sa.Text, nullable=True),
    sa.Column("started_at", TS, nullable=False),
    sa.Column("ended_at", TS, nullable=True),
)

accuracy_results = sa.Table(
    "accuracy_results", metadata,
    sa.Column("run_id", sa.Text, sa.ForeignKey(f"{SCHEMA}.accuracy_runs.id", ondelete="CASCADE"), primary_key=True),
    sa.Column("case_id", sa.Text, primary_key=True),
    sa.Column("step", sa.Text, primary_key=True),
    sa.Column("seq", sa.Integer, nullable=False),
    sa.Column("detail", JSONB, nullable=False),
    sa.Column("created_at", TS, nullable=False),
)

# Intelligence knowledge base (knowledge.py): one row per entry (its current version), one history row per change.
kb_entries = sa.Table(
    "kb_entries", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("kind", sa.Text, nullable=False),
    sa.Column("client", sa.Text, nullable=True),    # None: every client
    sa.Column("region", sa.Text, nullable=True),    # None: every region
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
)

kb_history = sa.Table(
    "kb_history", metadata,
    sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
    sa.Column("entry_id", sa.Text, sa.ForeignKey(f"{SCHEMA}.kb_entries.id", ondelete="CASCADE"), nullable=False,
              index=True),
    sa.Column("version", sa.Integer, nullable=False),
    sa.Column("action", sa.Text, nullable=False),
    sa.Column("status", sa.Text, nullable=False),
    sa.Column("changed", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
    sa.Column("snapshot", JSONB, nullable=False),
    sa.Column("by_name", sa.Text, nullable=False),
    sa.Column("by_id", sa.Text, nullable=True),
    sa.Column("at", TS, nullable=False),
)

# Pilot success measures (measures.py): a target per measure key; no row = the default target.
measure_targets = sa.Table(
    "measure_targets", metadata,
    sa.Column("key", sa.Text, primary_key=True),
    sa.Column("target", sa.Text, nullable=False),
    sa.Column("set_by", sa.Text, nullable=False),
    sa.Column("set_by_id", sa.Text, nullable=True),
    sa.Column("set_on", TS, nullable=False),
)

TABLES = ("rounds", "documents", "tasks", "checks", "time_entries", "events", "notifications", "rdms_sync",
          "ai_runs", "ai_suggestions", "ai_notes", "accuracy_runs", "accuracy_results", "kb_entries", "kb_history",
          "measure_targets")


def normalise_url(url: str) -> str:
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _env_url() -> str:
    url = os.environ.get("QG_DATABASE_URL")
    if not url:
        raise RuntimeError("QG_DATABASE_URL is required")
    return url


def _storable(v):
    """PostgreSQL text and JSON cannot hold NUL characters or lone surrogates. Text read from a PDF with damaged fonts
    or pasted into a form can contain them: NULs are dropped and lone surrogates become "?"."""
    if isinstance(v, str):
        return v if v.isascii() and "\x00" not in v else v.replace("\x00", "").encode("utf-8", "replace").decode("utf-8")
    if isinstance(v, dict):
        return {_storable(k): _storable(x) for k, x in v.items()}
    if type(v) in (list, tuple):
        return type(v)(_storable(x) for x in v)
    return v


def _create_engine(url: str) -> sa.Engine:
    engine = sa.create_engine(normalise_url(url), pool_pre_ping=True, json_serializer=lambda o: json.dumps(_storable(o)))

    @sa.event.listens_for(engine, "before_cursor_execute", retval=True)
    def _clean(conn, cursor, statement, parameters, context, executemany):
        return statement, _storable(parameters)

    return engine


@lru_cache(maxsize=None)
def _engine_for(url: str) -> sa.Engine:
    return _create_engine(url)


def get_engine() -> sa.Engine:
    return _engine_for(_env_url())


def migrate(url: str | None = None) -> None:
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(_ROOT / "alembic"))
    cfg.attributes["url"] = normalise_url(url or _env_url())
    command.upgrade(cfg, "head")


def assert_test_database(url: str) -> None:
    name = sa.engine.make_url(normalise_url(url)).database or ""
    if not name.endswith(("_test", "_e2e")):
        raise RuntimeError(f"Refusing to use database '{name}': name must end with _test or _e2e")


def truncate_all() -> None:
    """Empty this engine's own tables only (schema quality_gate). Test and e2e databases only."""
    assert_test_database(_env_url())
    names = ", ".join(f"{SCHEMA}.{t}" for t in TABLES)
    with get_engine().begin() as conn:
        conn.execute(sa.text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))
