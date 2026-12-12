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
def _ai_off_and_sync(monkeypatch):
    """No real gateway in tests, a fresh status cache, and AI runs executed inline (no worker thread)."""
    from app import ai_client, ai_worker
    monkeypatch.delenv("QG_AI_GATEWAY_URL", raising=False)
    monkeypatch.setattr(ai_worker, "SYNC", True)
    ai_client.clear_cache()


class FakeGateway:
    """Stands in for the AI gateway: a configurable status, queued answers and a record of every call.

    Queued answers (`reads`, `checks`, `plans`, `handovers`) are used first, oldest first: a dict is returned, an
    exception is raised and a callable is called with the payload (its return value is then treated the same way).
    """

    def __init__(self):
        self.location, self.ready = "LOCAL", True
        self.items_per_page = 2
        self.reads: list = []
        self.checks: list = []
        self.plans: list = []
        self.handovers: list = []
        self.calls: list[tuple[str, dict, dict | None]] = []
        self.check_default = {"result": "FAIL", "explanation": "Door not moved",
                              "evidence": ["Original (original_markup_DEMO.pdf p.1): door clouded",
                                           "Revised (revised_DEMO.pdf p.1): door in the old place"],
                              "first": {"result": "FAIL", "explanation": "Door not moved"},
                              "second": {"result": "REVIEW", "explanation": "Unclear"},
                              "provider": "local", "model": "fake-vl"}

    def status(self) -> dict:
        return {"provider": "local" if self.location == "LOCAL" else "claude", "model": "fake-vl",
                "location": self.location, "ready": self.ready,
                "reason": None if self.ready else "The local model is not downloaded yet."}

    def _answer(self, queue: list, default: dict, payload: dict) -> dict:
        answer = queue.pop(0) if queue else default
        if callable(answer):
            answer = answer(payload)
        if isinstance(answer, Exception):
            raise answer
        return answer

    def read_redlines(self, payload: dict, actor: dict | None) -> dict:
        self.calls.append(("read", payload, actor))
        n = sum(1 for kind, _, _ in self.calls if kind == "read")
        default = {"items": [{"description": f"Read {n}: move door D0{i} 250 mm east", "evidence": "Cloud at door",
                              "location": "grid B2", "confidence": 0.8} for i in range(1, self.items_per_page + 1)],
                   "provider": "local", "model": "fake-vl"}
        return self._answer(self.reads, default, payload)

    def check_change(self, payload: dict, actor: dict | None) -> dict:
        self.calls.append(("check", payload, actor))
        return self._answer(self.checks, self.check_default, payload)

    def plan_tasks(self, payload: dict, actor: dict | None) -> dict:
        self.calls.append(("plan", payload, actor))
        return self._answer(self.plans, plan_answer(payload), payload)

    def handover(self, payload: dict, actor: dict | None) -> dict:
        self.calls.append(("handover", payload, actor))
        return self._answer(self.handovers, handover_answer(payload), payload)


def plan_answer(payload: dict, questions=("Confirm the new door width with the client.",)) -> dict:
    """A valid plan-tasks answer for the request: one plan per task, the second depending on the first."""
    ids = [t["id"] for t in payload["tasks"]]
    return {"tasks": [{"task_id": t["id"], "discipline": "Architectural", "action": f"Redraw: {t['description']}",
                       "acceptance": f"Sheet {t['page']} shows the change", "dependencies": ids[:1] if i else [],
                       "clarification": "" if i else "Which door schedule applies?",
                       "risk": "MEDIUM" if i else "LOW"} for i, t in enumerate(payload["tasks"])],
            "scope_questions": list(questions), "prompt_version": "rcn-qg-ai-1.0", "provider": "local",
            "model": "fake-vl"}


def handover_answer(payload: dict) -> dict:
    """A valid handover answer: one risk line for every FAIL or REVIEW check."""
    return {"summary": "Changes are drafted; the open checks need a person.",
            "risks": [{"check_ref": c["ref"], "action": f"Confirm on the drawings: {c['description']}"}
                      for c in payload["checks"] if c["result"] != "PASS"],
            "handover": ["Compare each change with the client redline."], "prompt_version": "rcn-qg-ai-1.0",
            "provider": "local", "model": "fake-vl"}


@pytest.fixture
def fake_gateway(monkeypatch):
    """The AI gateway replaced by a FakeGateway (ready, local). Set its attributes before the first request."""
    from app import ai_client, ai_worker
    fake = FakeGateway()
    monkeypatch.setattr(ai_client, "gateway", lambda: fake)
    monkeypatch.setattr(ai_worker, "SYNC", True)
    ai_client.clear_cache()
    return fake
