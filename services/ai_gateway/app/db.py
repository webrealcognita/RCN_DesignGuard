"""PostgreSQL access for the gateway: SQLAlchemy Core tables in schema `ai_gateway`, migrated by Alembic."""
import json
import os
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

SCHEMA = "ai_gateway"
_ROOT = Path(__file__).resolve().parent.parent

metadata = sa.MetaData(schema=SCHEMA)
TS = sa.DateTime(timezone=True)

calls = sa.Table(
    "calls", metadata,
    sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
    sa.Column("ts", TS, nullable=False),
    sa.Column("module", sa.Text, nullable=False),
    sa.Column("job", sa.Text, nullable=False),  # read-redlines | check-change | read-quantities | ...
    sa.Column("job_ref", sa.Text, nullable=True),
    sa.Column("round_id", sa.Text, nullable=True),
    sa.Column("actor_id", sa.Text, nullable=True),
    sa.Column("actor_name", sa.Text, nullable=True),
    sa.Column("provider", sa.Text, nullable=False),
    sa.Column("model", sa.Text, nullable=False),
    sa.Column("pages", sa.Integer, nullable=False, server_default="0"),
    sa.Column("file_sha256", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
    sa.Column("tokens_in", sa.Integer, nullable=False, server_default="0"),
    sa.Column("tokens_out", sa.Integer, nullable=False, server_default="0"),
    sa.Column("cost_usd", sa.Numeric(10, 6), nullable=False, server_default="0"),
    sa.Column("duration_ms", sa.Integer, nullable=False, server_default="0"),
    sa.Column("outcome", sa.Text, nullable=False),        # ok | error | refused
    sa.Column("error", sa.Text, nullable=True),
)

TABLES = ("calls",)


def normalise_url(url: str) -> str:
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _env_url() -> str:
    url = os.environ.get("AI_DATABASE_URL")
    if not url:
        raise RuntimeError("AI_DATABASE_URL is required")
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


def record_call(conn, **row) -> None:
    conn.execute(calls.insert().values(**row))


def month_spend(conn, now: datetime) -> float:
    """Sum of cost_usd for the UTC calendar month containing `now`."""
    now = now.astimezone(timezone.utc)
    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    end = start.replace(year=start.year + 1, month=1) if start.month == 12 else start.replace(month=start.month + 1)
    total = conn.execute(
        sa.select(sa.func.coalesce(sa.func.sum(calls.c.cost_usd), 0)).where(calls.c.ts >= start, calls.c.ts < end)
    ).scalar_one()
    return float(total)


def assert_test_database(url: str) -> None:
    name = sa.engine.make_url(normalise_url(url)).database or ""
    if not name.endswith(("_test", "_e2e")):
        raise RuntimeError(f"Refusing to use database '{name}': name must end with _test or _e2e")


def truncate_all() -> None:
    """Empty this service's own tables only (schema ai_gateway). Test and e2e databases only."""
    assert_test_database(_env_url())
    names = ", ".join(f"{SCHEMA}.{t}" for t in TABLES)
    with get_engine().begin() as conn:
        conn.execute(sa.text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))
