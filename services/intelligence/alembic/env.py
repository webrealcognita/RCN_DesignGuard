import os

import sqlalchemy as sa
from alembic import context

from app import db

config = context.config


def _url() -> str:
    url = (
        config.attributes.get("url")
        or context.get_x_argument(as_dictionary=True).get("url")
        or os.environ.get("INTEL_DATABASE_URL")
    )
    if not url:
        raise RuntimeError("INTEL_DATABASE_URL is required")
    return db.normalise_url(url)


def _configure(**kw) -> None:
    context.configure(
        target_metadata=db.metadata,
        version_table_schema=db.SCHEMA,
        include_schemas=True,
        include_object=lambda obj, name, type_, reflected, compare_to: (
            getattr(obj, "schema", db.SCHEMA) == db.SCHEMA if type_ == "table" else True
        ),
        **kw,
    )


def run_migrations_offline() -> None:
    _configure(url=_url(), literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = sa.create_engine(_url())
    with engine.connect() as conn:
        conn.execute(sa.text(f"CREATE SCHEMA IF NOT EXISTS {db.SCHEMA}"))
        conn.commit()
        _configure(connection=conn)
        with context.begin_transaction():
            context.run_migrations()
        conn.commit()
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
