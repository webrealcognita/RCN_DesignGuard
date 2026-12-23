"""PostgreSQL access for the engine: SQLAlchemy Core tables in schema `land_to_home`, migrated by Alembic."""
import json
import os
from functools import lru_cache
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

SCHEMA = "land_to_home"
_ROOT = Path(__file__).resolve().parent.parent

metadata = sa.MetaData(schema=SCHEMA)
TS = sa.DateTime(timezone=True)

# A builder's product range (designs with footprint, height, beds and base price). An edit makes it a draft again
# (version + 1); someone other than the last editor reviews it. Only a reviewed range is matched to real lots;
# training ranges are fictional and only ever used by training assessments.
catalogues = sa.Table(
    "catalogues", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("name", sa.Text, nullable=False),
    sa.Column("client", sa.Text, nullable=False, server_default=""),
    sa.Column("training", sa.Boolean, nullable=False, server_default=sa.false()),
    sa.Column("products", JSONB, nullable=False),
    sa.Column("status", sa.Text, nullable=False, server_default="DRAFT"),      # DRAFT | REVIEWED
    sa.Column("version", sa.Integer, nullable=False, server_default="1"),
    sa.Column("last_editor", sa.Text, nullable=False),
    sa.Column("last_editor_id", sa.Text, nullable=True),
    sa.Column("reviewed_by", sa.Text, nullable=True),
    sa.Column("reviewed_by_id", sa.Text, nullable=True),
    sa.Column("reviewed_at", TS, nullable=True),
    sa.Column("created_at", TS, nullable=False),
    sa.Column("updated_at", TS, nullable=False),
)

# One lot assessment. `doc` = lot, limits (each with its source), no-build zones, costs, terrain, brief and floor
# plan. Results are kept with the doc version they were made from: an edit makes them out of date until re-run.
assessments = sa.Table(
    "assessments", metadata,
    sa.Column("id", sa.Text, primary_key=True),
    sa.Column("job_ref", sa.Text, nullable=True, index=True),
    sa.Column("title", sa.Text, nullable=False),
    sa.Column("client", sa.Text, nullable=False, server_default=""),
    sa.Column("training", sa.Boolean, nullable=False, server_default=sa.false()),
    sa.Column("catalogue_id", sa.Text, sa.ForeignKey(f"{SCHEMA}.catalogues.id", ondelete="SET NULL"), nullable=True),
    sa.Column("doc", JSONB, nullable=False),
    sa.Column("version", sa.Integer, nullable=False, server_default="1"),
    sa.Column("result", JSONB, nullable=True),
    sa.Column("result_of", sa.Integer, nullable=True),
    sa.Column("plan_result", JSONB, nullable=True),
    sa.Column("plan_of", sa.Integer, nullable=True),
    sa.Column("chosen", JSONB, nullable=True),
    sa.Column("chosen_of", sa.Integer, nullable=True),
    sa.Column("ai_consent_scope", sa.Text, nullable=False, server_default="NONE"),
    sa.Column("ai_note", JSONB, nullable=True),
    sa.Column("rapid", JSONB, nullable=True),
    sa.Column("created_by", sa.Text, nullable=False),
    sa.Column("created_by_id", sa.Text, nullable=True),
    sa.Column("created_at", TS, nullable=False),
    sa.Column("updated_at", TS, nullable=False),
)

history = sa.Table(
    "history", metadata,
    sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
    sa.Column("assessment_id", sa.Text, sa.ForeignKey(f"{SCHEMA}.assessments.id", ondelete="CASCADE"),
              nullable=False, index=True),
    sa.Column("at", TS, nullable=False),
    sa.Column("actor", sa.Text, nullable=False),
    sa.Column("action", sa.Text, nullable=False),
    sa.Column("detail", sa.Text, nullable=False, server_default=""),
)

TABLES = ("history", "assessments", "catalogues")


def normalise_url(url: str) -> str:
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _env_url() -> str:
    url = os.environ.get("L2H_DATABASE_URL")
    if not url:
        raise RuntimeError("L2H_DATABASE_URL is required")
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
    """Empty this engine's own tables only (schema land_to_home). Test and e2e databases only."""
    assert_test_database(_env_url())
    names = ", ".join(f"{SCHEMA}.{t}" for t in TABLES)
    with get_engine().begin() as conn:
        conn.execute(sa.text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))
