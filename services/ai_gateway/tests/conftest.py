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


SAMPLE_PDF = Path(__file__).resolve().parents[2] / "quality_gate" / "samples" / "original_markup_DEMO.pdf"
SAMPLE_KEY = "jobs/D1-2026-01/0123abcd"


class FakeProvider:
    """Stands in for a real provider: queue RunResults or exceptions; records (system, prompt, n_images)."""
    name = "fake"
    model = "fake-1"

    def __init__(self, location="LOCAL", paid=False, ready=True, queue=None):
        self.location, self.paid, self.ready = location, paid, ready
        self.queue = list(queue or [])
        self.calls = []

    def status(self):
        return (True, None) if self.ready else (False, "Fake not ready.")

    def run(self, system, prompt, images, schema):
        self.calls.append((system, prompt, len(images)))
        item = self.queue.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


@pytest.fixture
def fake_provider(monkeypatch, client):
    """Install a FakeProvider where jobs.py looks it up; returns a factory."""
    import shutil
    dest = Path(os.environ["AI_FILE_STORE"]) / SAMPLE_KEY
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(SAMPLE_PDF, dest)

    def install(**kw):
        fake = FakeProvider(**kw)
        monkeypatch.setattr("app.providers.get_provider", lambda s: fake)
        return fake
    return install
