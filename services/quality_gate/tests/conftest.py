import base64
import json
import os
import tempfile
import uuid
from pathlib import Path

import pytest
from dotenv import dotenv_values
from fastapi.testclient import TestClient

# Standalone mode unless a test sets a token; files go to a throwaway store.
os.environ.setdefault("QG_SERVICE_TOKEN", "")
_TMP = tempfile.mkdtemp(prefix="qg_test_")
os.environ["QG_FILE_STORE"] = os.path.join(_TMP, "files")
os.environ["QG_PUBLIC_BASE_URL"] = "http://127.0.0.1:3000"

# Engine tests need the compose db. Read only QG_TEST_DATABASE_URL from .env (no global load) and force it as
# QG_DATABASE_URL before the app is imported, so nothing can point the tests at the real database.
_TEST_DB_URL = os.environ.get("QG_TEST_DATABASE_URL") or dotenv_values(
    Path(__file__).resolve().parent.parent / ".env").get("QG_TEST_DATABASE_URL")
if not _TEST_DB_URL:
    pytest.exit("Set QG_TEST_DATABASE_URL (see README): engine tests need the compose db", 2)
os.environ["QG_DATABASE_URL"] = _TEST_DB_URL

from app import db  # noqa: E402

SAMPLES = Path(__file__).resolve().parent.parent / "samples"
ALL_QG_PERMS = ["jobs.view", "jobs.delete", "qg.view", "qg.intake", "qg.draft", "qg.lead", "qg.signoff"]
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
    monkeypatch.setenv("QG_SERVICE_TOKEN", "")
    import app.main
    return TestClient(app.main.app)


@pytest.fixture
def platform_as(monkeypatch):
    """Factory: a TestClient in platform mode acting as a user with the given permissions."""
    monkeypatch.setenv("QG_SERVICE_TOKEN", PLATFORM_TOKEN)
    import app.main

    def make(perms, name="Riley Reviewer (training)", uid="u-1"):
        return TestClient(app.main.app, headers={"X-Service-Token": PLATFORM_TOKEN,
                                                 "X-Acting-User": _acting_user(perms, name, uid)})
    return make


@pytest.fixture
def platform(platform_as):
    return platform_as(ALL_QG_PERMS)


@pytest.fixture
def platform_no_user(monkeypatch):
    monkeypatch.setenv("QG_SERVICE_TOKEN", PLATFORM_TOKEN)
    import app.main
    return TestClient(app.main.app, headers={"X-Service-Token": PLATFORM_TOKEN})


@pytest.fixture
def store_file():
    """Write bytes into the temp file store as the web would; returns the key."""
    from app import filestore

    def put(job_ref: str, data: bytes) -> str:
        key = f"jobs/{job_ref}/{uuid.uuid4()}"
        path = filestore.path_for(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return key
    return put


@pytest.fixture(autouse=True)
def _clear_ai_cache():
    from app import ai_client
    ai_client.clear_cache()
