import pytest
import sqlalchemy

from app.db import assert_test_database, get_engine, normalise_url, truncate_all


def test_normalise_url():
    assert normalise_url("postgresql://u:p@h:5433/rcn_test") == "postgresql+psycopg://u:p@h:5433/rcn_test"
    assert normalise_url("postgres://u:p@h/x") == "postgresql+psycopg://u:p@h/x"
    assert normalise_url("postgresql+psycopg://u@h/x") == "postgresql+psycopg://u@h/x"


def test_guard_refuses_non_test_database():
    for bad in ("postgresql://u@h/rcn", "postgresql://u@h/rcn_test_old", "postgresql://u@h/prod"):
        with pytest.raises(RuntimeError):
            assert_test_database(bad)
    assert_test_database("postgresql://u@h/rcn_test")
    assert_test_database("postgresql://u@h/rcn_e2e")


def test_migration_creates_designguard_tables():
    names = set(sqlalchemy.inspect(get_engine()).get_table_names(schema="designguard"))
    assert {"projects", "file_texts", "activity", "alembic_version"} <= names


def test_truncate_all_refuses_non_test_database(monkeypatch):
    real = get_engine().url.render_as_string(hide_password=False)
    monkeypatch.setenv("DG_DATABASE_URL", real.rsplit("/", 1)[0] + "/rcn")
    with pytest.raises(RuntimeError):
        truncate_all()
