"""PostgreSQL access for the engine: SQLAlchemy Core tables in schema `estimating`, migrated by Alembic."""
import json
import os
from functools import lru_cache
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

SCHEMA = "estimating"
_ROOT = Path(__file__).resolve().parent.parent

metadata = sa.MetaData(schema=SCHEMA)
TS = sa.DateTime(timezone=True)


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

TABLES = ("candidates", "ai_reads", "estimates", "rate_libraries", "rapid_projects")


def normalise_url(url: str) -> str:
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _env_url() -> str:
    url = os.environ.get("EST_DATABASE_URL")
    if not url:
        raise RuntimeError("EST_DATABASE_URL is required")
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
    """Empty this engine's own tables only (schema estimating). Test and e2e databases only."""
    assert_test_database(_env_url())
    names = ", ".join(f"{SCHEMA}.{t}" for t in TABLES)
    with get_engine().begin() as conn:
        conn.execute(sa.text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))
