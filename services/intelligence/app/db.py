"""PostgreSQL access: SQLAlchemy Core tables in schema `intelligence`, migrated by Alembic.

The Engine owns no knowledge of its own: `entries` is a searchable copy of what the modules hold, refreshed by
each sync. The modules stay the place where entries are written and reviewed."""
import json
import os
from functools import lru_cache
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR

SCHEMA = "intelligence"
_ROOT = Path(__file__).resolve().parent.parent

metadata = sa.MetaData(schema=SCHEMA)
TS = sa.DateTime(timezone=True)

SEARCH_SQL = ("setweight(to_tsvector('english', coalesce(title, '')), 'A') || "
              "setweight(to_tsvector('english', coalesce(body, '') || ' ' || coalesce(source, '') || ' ' || "
              "coalesce(client, '') || ' ' || coalesce(region, '') || ' ' || coalesce(subkind, '')), 'B')")

entries = sa.Table(
    "entries", metadata,
    sa.Column("id", sa.Text, primary_key=True),            # "<module>:<kind>:<id in the module>"
    sa.Column("module", sa.Text, nullable=False, index=True),
    sa.Column("kind", sa.Text, nullable=False),             # RULE | SOURCE | GUIDE | KNOWLEDGE | RATE_LIBRARY
    sa.Column("subkind", sa.Text, nullable=True),
    sa.Column("category", sa.Text, nullable=False),         # technical | client | workflow
    sa.Column("title", sa.Text, nullable=False),
    sa.Column("body", sa.Text, nullable=False, server_default=""),
    sa.Column("client", sa.Text, nullable=True),
    sa.Column("region", sa.Text, nullable=True),
    sa.Column("status", sa.Text, nullable=False),           # REVIEWED | DRAFT | STALE | RETIRED
    sa.Column("status_note", sa.Text, nullable=True),
    sa.Column("source", sa.Text, nullable=True),
    sa.Column("owner", sa.Text, nullable=True),
    sa.Column("version", sa.Text, nullable=True),
    sa.Column("review_due", sa.Date, nullable=True),
    sa.Column("updated_on", sa.Date, nullable=True),
    sa.Column("link", sa.Text, nullable=True),              # web path of the entry in its module
    sa.Column("synced_at", TS, nullable=False),
    sa.Column("search", TSVECTOR, sa.Computed(SEARCH_SQL, persisted=True)),
    sa.Index("ix_entries_search", "search", postgresql_using="gin"),
)

# One row per module: the last collection tried and the last that worked (entries stay from that one).
module_sync = sa.Table(
    "module_sync", metadata,
    sa.Column("module", sa.Text, primary_key=True),
    sa.Column("last_try_at", TS, nullable=True),
    sa.Column("last_ok_at", TS, nullable=True),
    sa.Column("entries", sa.Integer, nullable=False, server_default="0"),
    sa.Column("error", sa.Text, nullable=True),
)

sync_runs = sa.Table(
    "sync_runs", metadata,
    sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
    sa.Column("started_at", TS, nullable=False),
    sa.Column("finished_at", TS, nullable=True),
    sa.Column("started_by", sa.Text, nullable=False),
    sa.Column("results", JSONB, nullable=False, server_default="{}"),
)

TABLES = ("entries", "module_sync", "sync_runs")


def normalise_url(url: str) -> str:
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _env_url() -> str:
    url = os.environ.get("INTEL_DATABASE_URL")
    if not url:
        raise RuntimeError("INTEL_DATABASE_URL is required")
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
    """Empty this engine's own tables only (schema intelligence). Test and e2e databases only."""
    assert_test_database(_env_url())
    names = ", ".join(f"{SCHEMA}.{t}" for t in TABLES)
    with get_engine().begin() as conn:
        conn.execute(sa.text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))
