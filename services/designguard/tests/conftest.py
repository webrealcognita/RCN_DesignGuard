import base64
import json
import os
import shutil
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from dotenv import dotenv_values

# Standalone mode unless a test sets a token: quality_gate calls load_dotenv(), which would otherwise load a local .env token.
os.environ.setdefault("DG_SERVICE_TOKEN", "")
_TMP = tempfile.mkdtemp(prefix="dg_test_")
# Keep test runs out of the real activity log, guides, published rules and reference verification.
os.environ.setdefault("DG_GUIDES", os.path.join(_TMP, "guides"))
os.environ.setdefault("DG_PUBLISHED_RULES", os.path.join(_TMP, "published_rules"))
_REF = Path(__file__).resolve().parent.parent / "rules" / "reference" / "wa_rcodes_vol1.json"
os.environ.setdefault("DG_REFERENCE_FILE", shutil.copy(_REF, os.path.join(_TMP, "wa_rcodes_vol1.json")))
os.environ.setdefault("DG_REFERENCE_VERIFY_FILE", os.path.join(_TMP, "reference", "wa_rcodes_vol1.verify.json"))
os.environ.setdefault("DG_FILE_STORE", os.path.join(_TMP, "files"))

# Engine tests need the compose db. Read only DG_TEST_DATABASE_URL from .env (no global load) and force it as DG_DATABASE_URL
# before the app is imported, so quality_gate's load_dotenv() cannot point the tests at the real database.
_TEST_DB_URL = os.environ.get("DG_TEST_DATABASE_URL") or dotenv_values(
    Path(__file__).resolve().parent.parent / ".env").get("DG_TEST_DATABASE_URL")
if not _TEST_DB_URL:
    pytest.exit("Set DG_TEST_DATABASE_URL (see README): engine tests need the compose db", 2)
os.environ["DG_DATABASE_URL"] = _TEST_DB_URL

from app import db  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _migrated_test_db():
    db.assert_test_database(_TEST_DB_URL)
    db.migrate()


@pytest.fixture(autouse=True)
def _clean_tables(_migrated_test_db):
    db.truncate_all()


@pytest.fixture(autouse=True)
def _no_ocr(monkeypatch):
    """The OCR model is slow and machine-dependent: tests run without it unless they fake it (tests/test_ocr.py)."""
    from app import ocr

    monkeypatch.setattr(ocr, "available", lambda: False)


ALL_DG_PERMS = ["jobs.view", "designguard.view", "designguard.assess", "designguard.action.signoff",
                "designguard.guide.verify", "designguard.guide.publish", "designguard.rules.edit",
                "designguard.rules.validate", "designguard.library.view", "designguard.accuracy.run"]
PLATFORM_TOKEN = "p" * 40


def _acting_user(perms, name, uid) -> str:
    raw = json.dumps({"id": uid, "name": name, "permissions": perms})
    return base64.urlsafe_b64encode(raw.encode("utf-8")).decode().rstrip("=")


@pytest.fixture
def platform_as(monkeypatch):
    """Factory: a TestClient in platform mode acting as a user with the given permissions."""
    monkeypatch.setenv("DG_SERVICE_TOKEN", PLATFORM_TOKEN)
    import app.main

    def make(perms, name="Riley Reviewer (training)", uid="u-1"):
        return TestClient(app.main.app, headers={"X-Service-Token": PLATFORM_TOKEN,
                                                 "X-Acting-User": _acting_user(perms, name, uid)})
    return make


@pytest.fixture
def platform(platform_as):
    return platform_as(ALL_DG_PERMS)


@pytest.fixture
def platform_no_user(monkeypatch):
    monkeypatch.setenv("DG_SERVICE_TOKEN", PLATFORM_TOKEN)
    import app.main
    return TestClient(app.main.app, headers={"X-Service-Token": PLATFORM_TOKEN})
