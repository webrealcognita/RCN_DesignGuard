import os
import shutil
import tempfile
from pathlib import Path

import pytest
from dotenv import dotenv_values

# Standalone mode unless a test sets a token: quality_gate calls load_dotenv(), which would otherwise load a local .env token.
os.environ.setdefault("DG_SERVICE_TOKEN", "")
_TMP = tempfile.mkdtemp(prefix="dg_test_")
# Keep test runs out of the real activity log, guides, published rules and reference verification.
os.environ.setdefault("DG_ACTIVITY_LOG", os.path.join(_TMP, "activity.jsonl"))
os.environ.setdefault("DG_GUIDES", os.path.join(_TMP, "guides"))
os.environ.setdefault("DG_PUBLISHED_RULES", os.path.join(_TMP, "published_rules"))
_REF = Path(__file__).resolve().parent.parent / "rules" / "reference" / "wa_rcodes_vol1.json"
os.environ.setdefault("DG_REFERENCE_FILE", shutil.copy(_REF, os.path.join(_TMP, "wa_rcodes_vol1.json")))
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
