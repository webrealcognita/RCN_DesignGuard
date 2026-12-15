import base64
import json
import os
from pathlib import Path

import pytest
from dotenv import dotenv_values
from fastapi.testclient import TestClient

# Standalone mode unless a test sets a token; AI not connected unless a test says otherwise.
os.environ.setdefault("EST_SERVICE_TOKEN", "")
os.environ["EST_AI_GATEWAY_URL"] = ""

# Engine tests need the compose db. Read only EST_TEST_DATABASE_URL from .env (no global load) and force it as
# EST_DATABASE_URL before the app is imported, so nothing can point the tests at the real database.
_TEST_DB_URL = os.environ.get("EST_TEST_DATABASE_URL") or dotenv_values(
    Path(__file__).resolve().parent.parent / ".env").get("EST_TEST_DATABASE_URL")
if not _TEST_DB_URL:
    pytest.exit("Set EST_TEST_DATABASE_URL (see README): engine tests need the compose db", 2)
os.environ["EST_DATABASE_URL"] = _TEST_DB_URL

from app import db  # noqa: E402

ALL = ["jobs.view", "jobs.delete", "est.view", "est.edit", "est.review"]
PLATFORM_TOKEN = "p" * 40


@pytest.fixture(scope="session", autouse=True)
def _migrated_test_db():
    db.assert_test_database(_TEST_DB_URL)
    db.migrate()


@pytest.fixture(autouse=True)
def _clean_tables(_migrated_test_db):
    db.truncate_all()


def _acting_user(perms, name, uid) -> str:
    raw = json.dumps({"id": uid, "name": name, "permissions": perms})
    return base64.urlsafe_b64encode(raw.encode("utf-8")).decode().rstrip("=")


@pytest.fixture
def client(monkeypatch):
    """Standalone mode: no service token, no acting user."""
    monkeypatch.setenv("EST_SERVICE_TOKEN", "")
    import app.main
    return TestClient(app.main.app)


@pytest.fixture
def as_user(monkeypatch):
    """Factory: a TestClient in platform mode acting as a user with the given permissions."""
    monkeypatch.setenv("EST_SERVICE_TOKEN", PLATFORM_TOKEN)
    import app.main

    def make(perms=ALL, name="Eli Estimator (training)", uid="u-1"):
        return TestClient(app.main.app, headers={"X-Service-Token": PLATFORM_TOKEN,
                                                 "X-Acting-User": _acting_user(perms, name, uid)})
    return make
