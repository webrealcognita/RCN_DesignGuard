"""PostgreSQL access for the engine: SQLAlchemy Core tables in schema `designguard`, migrated by Alembic."""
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


@lru_cache(maxsize=None)
def _engine_for(url: str) -> sa.Engine:
    return sa.create_engine(normalise_url(url), pool_pre_ping=True)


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
            f"TRUNCATE {SCHEMA}.activity, {SCHEMA}.file_texts, {SCHEMA}.projects RESTART IDENTITY CASCADE"))
