"""PostgreSQL access for the engine: SQLAlchemy Core tables in schema `designguard`, migrated by Alembic."""
import json
import os
from functools import lru_cache
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

SCHEMA = "designguard"
_ROOT = Path(__file__).resolve().parent.parent

metadata = sa.MetaData(schema=SCHEMA)

projects = sa.Table(
    "projects", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("job_ref", sa.Text, nullable=True, unique=True),
    sa.Column("created_at", sa.DateTime(timezone=True)),
    sa.Column("updated_at", sa.DateTime(timezone=True)),
    sa.Column("doc", JSONB, nullable=False),
)

file_texts = sa.Table(
    "file_texts", metadata,
    sa.Column("project_id", sa.Text, sa.ForeignKey(f"{SCHEMA}.projects.id", ondelete="CASCADE"), primary_key=True),
    sa.Column("file_id", sa.Text, primary_key=True),
    sa.Column("page_text", JSONB, nullable=False),
)

activity = sa.Table(
    "activity", metadata,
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
    sa.Index("activity_ts_idx", sa.text("ts DESC")),
)


rule_versions = sa.Table(
    "rule_versions", metadata,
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
    sa.Column("verified_on", sa.Date, nullable=True),
    sa.Column("verified_by", sa.Text, nullable=True),
    sa.Column("verified_by_id", sa.Text, nullable=True),
    sa.UniqueConstraint("library_id", "rule_id", "version", name="rule_versions_rule_version_key"),
)

sources = sa.Table(
    "sources", metadata,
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
    sa.Column("watch_status", sa.Text, nullable=True),
    sa.Column("watch_note", sa.Text, nullable=True),
    sa.Column("watch_fingerprint", sa.Text, nullable=True),
    sa.Column("watch_pending", sa.Text, nullable=True),
    sa.Column("watch_checked_at", sa.DateTime(timezone=True), nullable=True),
    sa.Column("watch_changed_at", sa.DateTime(timezone=True), nullable=True),
)

accuracy_runs = sa.Table(
    "accuracy_runs", metadata,
    sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
    sa.Column("run_at", sa.DateTime(timezone=True), nullable=False),
    sa.Column("run_by", sa.Text, nullable=False),
    sa.Column("rules_fingerprint", sa.Text, nullable=False),
    sa.Column("summary", JSONB, nullable=False),
    sa.Column("cases", JSONB, nullable=False),
)


def normalise_url(url: str) -> str:
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _env_url() -> str:
    url = os.environ.get("DG_DATABASE_URL")
    if not url:
        raise RuntimeError("DG_DATABASE_URL is required")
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
    assert_test_database(_env_url())
    with get_engine().begin() as conn:
        conn.execute(sa.text(
            f"TRUNCATE {SCHEMA}.activity, {SCHEMA}.file_texts, {SCHEMA}.projects, "
            f"{SCHEMA}.rule_versions, {SCHEMA}.accuracy_runs, {SCHEMA}.sources RESTART IDENTITY CASCADE"))
