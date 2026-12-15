import hashlib
import re
from datetime import datetime, timedelta, timezone

import sqlalchemy as sa

from app import db
from qg_fixtures import JOB, MARKUP, blank_pdf, create_round, make_pdf, round_body

INTAKE = ["qg.view", "qg.intake"]
DRAFTER = ["qg.view", "qg.draft"]
LEAD = ["qg.view", "qg.lead"]


def _request(c, rid, **body):
    return c.post(f"/api/rounds/{rid}/request-approval", json={"reconciled": True} | body)


def _token(resp) -> str:
    return resp.json()["approval_link"].rsplit("/", 1)[-1]


def test_create_numbers_rounds_per_job(platform, store_file):
    r1 = create_round(platform, store_file)
    r2 = create_round(platform, store_file)
    other = create_round(platform, store_file, job_ref="B2-0002-26")
    assert (r1["round_no"], r2["round_no"], other["round_no"]) == (1, 2, 1)
    assert r1["status"] == "INTAKE_REVIEW" and r1["scan_mode"] == "RULES_ONLY" and r1["scanned_at"] is None
    assert re.fullmatch(r"[0-9a-f]{32}", r1["id"])
    doc = r1["documents"][0]
    assert doc["filename"] == "markup.pdf" and doc["kind"] == "ORIGINAL" and doc["pages"] == 1
    assert "file_key" not in doc
    assert r1["events"][0]["kind"] == "round_created"
    listed = platform.get("/api/rounds", params={"job_ref": JOB}).json()
    assert sorted(x["round_no"] for x in listed) == [1, 2]


def test_create_rejects_duplicate_filenames_case_insensitive(platform, store_file):
    pdf = make_pdf([MARKUP])
    r = platform.post("/api/rounds", json=round_body(store_file, files=[("A.pdf", pdf), ("a.pdf", pdf)]))
    assert r.status_code == 422 and "unique" in r.json()["detail"]
    assert platform.get("/api/rounds").json() == []


def test_create_rejects_bad_email(platform, store_file):
    r = platform.post("/api/rounds", json=round_body(store_file, client_email="not-an-email"))
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)
    assert "email" in r.json()["detail"].lower()


def test_create_rejects_bad_file_and_saves_nothing(platform, store_file):
    files = [("ok.pdf", make_pdf([MARKUP])), ("long.pdf", blank_pdf(301))]
    r = platform.post("/api/rounds", json=round_body(store_file, files=files))
    assert r.status_code == 422 and r.json()["detail"].startswith("long.pdf:")
    assert platform.get("/api/rounds").json() == []


def test_create_rejects_key_from_another_job(platform, store_file):
    body = round_body(store_file)
    body["files"][0]["key"] = store_file("B2-0002-26", make_pdf([MARKUP]))
    r = platform.post("/api/rounds", json=body)
    assert r.status_code == 422 and "markup.pdf" in r.json()["detail"]


def test_create_needs_intake_permission(platform_as, store_file):
    assert platform_as(LEAD).post("/api/rounds", json=round_body(store_file)).status_code == 403


def test_drafter_cannot_see_round_before_approval(platform_as, store_file):
    rnd = create_round(platform_as(INTAKE), store_file)
    drafter = platform_as(DRAFTER, name="Drew Drafter", uid="u-2")
    assert drafter.get(f"/api/rounds/{rnd['id']}").status_code == 404
    assert drafter.get("/api/rounds").json() == []
    assert drafter.get(f"/api/rounds/{rnd['id']}/report.csv").status_code == 404
    lead = platform_as(LEAD, name="Lee Lead", uid="u-3")
    assert lead.get(f"/api/rounds/{rnd['id']}").status_code == 200
    assert [x["id"] for x in lead.get("/api/rounds").json()] == [rnd["id"]]


def test_unknown_round_is_404(platform):
    assert platform.get("/api/rounds/" + "0" * 32).status_code == 404


def test_request_approval_requires_scan_tasks_and_reconciled(platform, store_file):
    rid = create_round(platform, store_file)["id"]
    not_scanned = _request(platform, rid)
    assert not_scanned.status_code == 409

    empty = create_round(platform, store_file, files=[("plain.pdf", make_pdf([["No markups"]]))])["id"]
    assert platform.post(f"/api/rounds/{empty}/scan").json()["tasks"] == []
    no_tasks = _request(platform, empty)
    assert no_tasks.status_code == 409

    platform.post(f"/api/rounds/{rid}/scan")
    not_reconciled = _request(platform, rid, reconciled=False)
    assert not_reconciled.status_code == 409

    messages = {not_scanned.json()["detail"], no_tasks.json()["detail"], not_reconciled.json()["detail"]}
    assert len(messages) == 3
    assert platform.get(f"/api/rounds/{rid}").json()["status"] == "INTAKE_REVIEW"


def test_client_link_flow(platform, platform_no_user, store_file):
    rid = create_round(platform, store_file)["id"]
    scanned = platform.post(f"/api/rounds/{rid}/scan").json()
    assert scanned["scanned_at"] and len(scanned["tasks"]) == 2
    resp = _request(platform, rid, note="Please approve")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "AWAITING_CLIENT_APPROVAL" and body["reconciled"] is True
    assert body["approval_link"].startswith("http://127.0.0.1:3000/client/approve/")
    token = _token(resp)
    assert re.fullmatch(r"[A-Za-z0-9_-]{40,64}", token)
    note = body["notifications"][0]
    assert note["kind"] == "client_approval" and note["status"] == "PREVIEW"
    assert note["recipient"] == "client@example.com" and body["approval_link"] in note["body"]

    stored = _round_row(rid)
    assert stored["token_hash"] == hashlib.sha256(token.encode()).hexdigest()
    assert token not in str(platform.get(f"/api/rounds/{rid}").json()["events"])

    view = platform_no_user.get(f"/api/client/rounds/{token}")
    assert view.status_code == 200
    v = view.json()
    assert v["state"] == "open" and v["job_ref"] == JOB and v["round_no"] == 1
    assert [t["seq"] for t in v["tasks"]] == [1, 2]
    assert set(v["tasks"][0]) == {"seq", "page", "source_file", "description"}
    assert "client_email" not in v and "documents" not in v

    ok = platform_no_user.post(f"/api/client/rounds/{token}/decision", json={"approved": True, "comment": "Agreed"})
    assert ok.status_code == 200 and ok.json() == {"state": "approved"}
    after = platform.get(f"/api/rounds/{rid}").json()
    assert after["status"] == "APPROVED_FOR_DRAFTING"
    assert after["events"][0]["kind"] == "client_approved"

    assert platform_no_user.get(f"/api/client/rounds/{token}").status_code == 409
    again = platform_no_user.post(f"/api/client/rounds/{token}/decision", json={"approved": False, "comment": "No"})
    assert again.status_code == 409
    assert platform.get(f"/api/rounds/{rid}").json()["status"] == "APPROVED_FOR_DRAFTING"


def test_client_link_expired(platform, platform_no_user, store_file):
    rid = create_round(platform, store_file)["id"]
    platform.post(f"/api/rounds/{rid}/scan")
    token = _token(_request(platform, rid))
    with db.get_engine().begin() as conn:
        conn.execute(db.rounds.update().where(db.rounds.c.id == rid)
                     .values(token_expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
    assert platform_no_user.get(f"/api/client/rounds/{token}").status_code == 410
    r = platform_no_user.post(f"/api/client/rounds/{token}/decision", json={"approved": True})
    assert r.status_code == 410 and "expired" in r.json()["detail"]
    assert platform.get(f"/api/rounds/{rid}").json()["status"] == "AWAITING_CLIENT_APPROVAL"


def test_client_link_invalid(platform_no_user):
    r = platform_no_user.get("/api/client/rounds/xyz")
    assert r.status_code == 404 and isinstance(r.json()["detail"], str)
    assert platform_no_user.post("/api/client/rounds/xyz/decision", json={"approved": True}).status_code == 404


def test_client_routes_need_service_token(platform, store_file, monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    assert TestClient(app).get("/api/client/rounds/xyz").status_code == 401


def test_client_reject_needs_comment_and_returns_to_intake(platform, platform_no_user, store_file):
    rid = create_round(platform, store_file)["id"]
    platform.post(f"/api/rounds/{rid}/scan")
    token = _token(_request(platform, rid))
    bad = platform_no_user.post(f"/api/client/rounds/{token}/decision", json={"approved": False, "comment": " "})
    assert bad.status_code == 422 and isinstance(bad.json()["detail"], str)
    assert platform.get(f"/api/rounds/{rid}").json()["status"] == "AWAITING_CLIENT_APPROVAL"

    r = platform_no_user.post(f"/api/client/rounds/{token}/decision",
                              json={"approved": False, "comment": "Wrong window on sheet 1"})
    assert r.status_code == 200 and r.json() == {"state": "changes_requested"}
    rnd = platform.get(f"/api/rounds/{rid}").json()
    assert rnd["status"] == "INTAKE_REVIEW" and rnd["reconciled"] is False
    assert rnd["client_comment"] == "Wrong window on sheet 1"
    assert rnd["events"][0]["kind"] == "client_changes_requested"

    # a new request issues a new link; the old one is no longer valid
    new = _token(_request(platform, rid))
    assert platform_no_user.get(f"/api/client/rounds/{token}").status_code == 404
    assert platform_no_user.get(f"/api/client/rounds/{new}").json()["state"] == "open"


def test_scan_keeps_manual_tasks(platform, store_file):
    rid = create_round(platform, store_file)["id"]
    r = platform.post(f"/api/rounds/{rid}/tasks", json={"page": 3, "description": "Add a linen cupboard"})
    assert r.status_code == 200
    manual = r.json()["tasks"]
    assert [(t["seq"], t["source"]) for t in manual] == [(1, "manual")]
    assert manual[0]["source_file"] == "Client instruction"

    first = platform.post(f"/api/rounds/{rid}/scan").json()["tasks"]
    assert [(t["seq"], t["source"]) for t in first] == [(1, "scan"), (2, "scan"), (3, "manual")]
    assert first[2]["description"] == "Add a linen cupboard"

    again = platform.post(f"/api/rounds/{rid}/scan").json()["tasks"]
    assert [(t["seq"], t["source"], t["description"]) for t in again] == \
        [(t["seq"], t["source"], t["description"]) for t in first]


def test_edit_and_delete_tasks_during_intake(platform, store_file):
    rid = create_round(platform, store_file)["id"]
    tasks = platform.post(f"/api/rounds/{rid}/scan").json()["tasks"]
    r = platform.patch(f"/api/rounds/{rid}/tasks/{tasks[1]['id']}", json={"description": "Window W03 to 1500 mm", "page": 2})
    assert r.status_code == 200
    edited = r.json()["tasks"][1]
    assert (edited["description"], edited["page"]) == ("Window W03 to 1500 mm", 2)
    assert platform.patch(f"/api/rounds/{rid}/tasks/{tasks[1]['id']}", json={"done": True}).status_code == 409
    short = platform.post(f"/api/rounds/{rid}/tasks", json={"page": 1, "description": "x"})
    assert short.status_code == 422 and isinstance(short.json()["detail"], str)

    left = platform.delete(f"/api/rounds/{rid}/tasks/{tasks[0]['id']}").json()["tasks"]
    assert [(t["seq"], t["id"]) for t in left] == [(1, tasks[1]["id"])]
    assert platform.delete(f"/api/rounds/{rid}/tasks/{'f' * 32}").status_code == 404


def test_register_locked_after_request(platform, store_file):
    rid = create_round(platform, store_file)["id"]
    tid = platform.post(f"/api/rounds/{rid}/scan").json()["tasks"][0]["id"]
    _request(platform, rid)
    assert platform.post(f"/api/rounds/{rid}/scan").status_code == 409
    assert platform.post(f"/api/rounds/{rid}/tasks", json={"page": 1, "description": "Late add"}).status_code == 409
    assert platform.delete(f"/api/rounds/{rid}/tasks/{tid}").status_code == 409


def test_round_detail_shape(platform, store_file):
    rnd = create_round(platform, store_file, due_date="2026-12-31", rdms_job_id="RDMS-42")
    summary_keys = {"id", "job_ref", "round_no", "client", "job_name", "region", "status", "due_date", "task_count",
                    "done_count", "created_at", "updated_at", "closed_at"}
    assert summary_keys | {"client_email", "rdms_job_id", "ai_consent_scope", "scan_mode", "scanned_at", "reconciled",
                           "documents", "tasks", "checks", "notifications", "time_entries", "events", "lead", "qa",
                           "checklist"} <= set(rnd)
    assert rnd["due_date"] == "2026-12-31" and rnd["rdms_job_id"] == "RDMS-42"
    assert datetime.fromisoformat(rnd["created_at"]).tzinfo is not None
    assert rnd["lead"] is None and rnd["qa"] is None
    assert [c["key"] for c in rnd["checklist"]] == ["scanned", "tasks", "reconciled"]
    assert all(isinstance(c["label"], str) and c["done"] is False for c in rnd["checklist"])
    listed = platform.get("/api/rounds").json()[0]
    assert set(listed) == summary_keys


def _round_row(rid) -> dict:
    with db.get_engine().connect() as conn:
        return dict(conn.execute(sa.select(db.rounds).where(db.rounds.c.id == rid)).mappings().one())
