import os
import tempfile
from pathlib import Path

import pytest
from dotenv import dotenv_values
from fastapi.testclient import TestClient

# Standalone mode unless a test sets a token; files go to a throwaway store; AI off unless a test says otherwise.
os.environ["AI_SERVICE_TOKEN"] = ""
os.environ.pop("AI_PROVIDER", None)
_TMP = tempfile.mkdtemp(prefix="ai_test_")
os.environ["AI_FILE_STORE"] = os.path.join(_TMP, "files")

# Read only AI_TEST_DATABASE_URL from .env (no global load) and force it as AI_DATABASE_URL before the app is
# imported, so nothing can point the tests at the real database.
_TEST_DB_URL = os.environ.get("AI_TEST_DATABASE_URL") or dotenv_values(
    Path(__file__).resolve().parent.parent / ".env").get("AI_TEST_DATABASE_URL")
if not _TEST_DB_URL:
    pytest.exit("Set AI_TEST_DATABASE_URL (see README): gateway tests need the compose db", 2)
os.environ["AI_DATABASE_URL"] = _TEST_DB_URL

from app import db  # noqa: E402

PLATFORM_TOKEN = "p" * 40


@pytest.fixture(scope="session", autouse=True)
def _migrated_test_db():
    db.assert_test_database(_TEST_DB_URL)
    db.migrate()


@pytest.fixture(autouse=True)
def _clean_tables(_migrated_test_db):
    db.truncate_all()


@pytest.fixture
def client(monkeypatch):
    """Standalone mode: no service token."""
    monkeypatch.setenv("AI_SERVICE_TOKEN", "")
    monkeypatch.delenv("AI_PROVIDER", raising=False)
    import app.main
    return TestClient(app.main.app)
