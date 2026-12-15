import threading
import uuid
from datetime import datetime, timezone

import sqlalchemy as sa

from app import ai, ai_client, ai_worker, db
from qg_fixtures import JOB, blank_pdf, create_round, make_pdf, sample

ORIGINAL = sample("original_markup_DEMO.pdf")
REVISED = sample("revised_DEMO.pdf")
ONE = [("original_markup_DEMO.pdf", ORIGINAL)]
TWO = [("markup_a.pdf", ORIGINAL), ("markup_b.pdf", ORIGINAL)]
NO_CONSENT = "AI not allowed for this round: the client did not approve AI."
LOCAL_ONLY = "AI not allowed for this round: the client approved AI on our own machines only."
SCANNED = 3  # changes the rules scan finds in original_markup_DEMO.pdf
TIMEOUT = "The local model took longer than 10 minutes on this page."
ITEM = {"description": "Move window W03 to grid C", "evidence": "Cloud at W03", "location": "grid C",
        "confidence": 0.9}


def _get(c, rid) -> dict:
    r = c.get(f"/api/rounds/{rid}")
    assert r.status_code == 200, r.text
    return r.json()


def _scanned(c, store_file, files=ONE, scope="LOCAL", **kw) -> dict:
    rnd = create_round(c, store_file, files=files, ai_consent_scope=scope, **kw)
    r = c.post(f"/api/rounds/{rnd['id']}/scan")
    assert r.status_code == 200, r.text
    return _get(c, rnd["id"])


def _pending(rnd) -> list[dict]:
    return [s for s in rnd["ai"]["suggestions"] if s["status"] == "PENDING"]


def _kinds(rnd) -> list[str]:
    return [e["kind"] for e in rnd["events"]]


def _insert_run(rid: str, kind: str, status: str = "RUNNING") -> str:
    run_id = uuid.uuid4().hex
    with db.get_engine().begin() as conn:
        conn.execute(db.ai_runs.insert().values(id=run_id, round_id=rid, kind=kind, status=status, total=3, done=1,
                                                started_by="Riley Reviewer (training)", started_by_id="u-1",
                                                started_at=datetime.now(timezone.utc)))
    return run_id


def _insert_suggestion(rid: str, run_id: str, status: str = "PENDING") -> str:
    sid = uuid.uuid4().hex
    with db.get_engine().begin() as conn:
        conn.execute(db.ai_suggestions.insert().values(
            id=sid, round_id=rid, run_id=run_id, source_file="original_markup_DEMO.pdf", page=1,
            description="Move door D02", evidence="Cloud", location="grid B", confidence="0.7", status=status,
            created_at=datetime.now(timezone.utc)))
    return sid


def _run_row(run_id: str) -> dict:
    with db.get_engine().begin() as conn:
        return dict(conn.execute(sa.select(db.ai_runs).where(db.ai_runs.c.id == run_id)).mappings().one())


def _to_lead(c, store_file, files=ONE, revised=(("revised_DEMO.pdf", REVISED),), manual=(), scope="LOCAL") -> dict:
    """Scan, optional manual changes, client approval, drafting, revised upload and the quality check."""
    rnd = _scanned(c, store_file, files=files, scope=scope)
    rid = rnd["id"]
    for task in manual:
        assert c.post(f"/api/rounds/{rid}/tasks", json=task).status_code == 200
    r = c.post(f"/api/rounds/{rid}/request-approval", json={"reconciled": True})
    assert r.status_code == 200, r.text
    token = r.json()["approval_link"].rsplit("/", 1)[-1]
    assert c.post(f"/api/client/rounds/{token}/decision", json={"approved": True}).status_code == 200
    assert c.post(f"/api/rounds/{rid}/start").status_code == 200
    for t in _get(c, rid)["tasks"]:
        assert c.patch(f"/api/rounds/{rid}/tasks/{t['id']}", json={"done": True}).status_code == 200
    r = c.post(f"/api/rounds/{rid}/revisions",
               json={"files": [{"key": store_file(JOB, data), "filename": name} for name, data in revised]})
    assert r.status_code == 200, r.text
    r = c.post(f"/api/rounds/{rid}/verify")
    assert r.status_code == 200, r.text
    return _get(c, rid)


def _change_checks(rnd) -> list[dict]:
    return [c for c in rnd["checks"] if c["kind"] == "redline_verification"]


# ------------------------------------------------------------------ read redlines


def test_scan_starts_read_when_allowed(platform, store_file, fake_gateway):
    rnd = _scanned(platform, store_file, files=TWO)
    ai_block = rnd["ai"]
    assert ai_block["available"] is True and ai_block["reason"] is None
    assert (ai_block["provider"], ai_block["model"], ai_block["location"]) == ("local", "fake-vl", "LOCAL")
    run = ai_block["runs"]["read"]
    assert run["kind"] == "READ_REDLINES" and run["status"] == "DONE"
    assert run["total"] == run["done"] == 2 and run["finished_at"] and run["error"] is None
    assert run["started_by"] == "Riley Reviewer (training)" and ai_block["runs"]["check"] is None
    assert run["not_read"] == []
    pending = _pending(rnd)
    assert len(pending) == 2 * 2
    assert [(s["source_file"], s["page"]) for s in pending] == [("markup_a.pdf", 1)] * 2 + [("markup_b.pdf", 1)] * 2
    assert pending[0]["confidence"] == 0.8 and pending[0]["location"] == "grid B2" and pending[0]["task_id"] is None
    assert rnd["scan_mode"] == "RULES_AND_AI"
    reads = [(p, actor) for kind, p, actor in fake_gateway.calls if kind == "read"]
    assert [(p["filename"], p["page"]) for p, _ in reads] == [("markup_a.pdf", 1), ("markup_b.pdf", 1)]
    assert all(p["consent_scope"] == "LOCAL" and p["module"] == "quality_gate" and p["job_ref"] == JOB
               and p["round_id"] == rnd["id"] and p["file_key"].startswith(f"jobs/{JOB}/") for p, _ in reads)
    assert all(actor == {"id": "u-1", "name": "Riley Reviewer (training)"} for _, actor in reads)
    assert {"ai_started", "ai_finished"} <= set(_kinds(rnd))
    started = next(e for e in rnd["events"] if e["kind"] == "ai_started")
    assert started["detail"]["kind"] == "READ_REDLINES" and started["detail"]["total"] == 2


def test_read_stops_at_max_pages(platform, store_file, fake_gateway, monkeypatch):
    monkeypatch.setenv("QG_AI_MAX_PAGES", "1")
    rnd = _scanned(platform, store_file, files=TWO)
    run = rnd["ai"]["runs"]["read"]
    assert run["total"] == 1 and len(fake_gateway.calls) == 1
    assert run["not_read"] == [{"file": "markup_b.pdf", "first": 1, "last": 1}]


def test_local_model_reads_12_pages_and_names_the_rest(platform, store_file, fake_gateway):
    """The local model is slow: it reads the first 12 pages, and the round says which pages it did not read."""
    rnd = _scanned(platform, store_file, files=[("full_set.pdf", blank_pdf(14)), ("extra.pdf", blank_pdf(2))])
    run = rnd["ai"]["runs"]["read"]
    assert run["total"] == run["done"] == 12 and len(fake_gateway.calls) == 12
    assert run["not_read"] == [{"file": "full_set.pdf", "first": 13, "last": 14},
                               {"file": "extra.pdf", "first": 1, "last": 2}]


def test_claude_reads_every_page_of_a_full_set(platform, store_file, fake_gateway):
    fake_gateway.location = "EXTERNAL"
    rnd = _scanned(platform, store_file, files=[("full_set.pdf", blank_pdf(14))], scope="EXTERNAL")
    run = rnd["ai"]["runs"]["read"]
    assert run["total"] == run["done"] == 14 and run["not_read"] == []


def test_scan_no_read_without_consent(platform, store_file, fake_gateway):
    rnd = _scanned(platform, store_file, scope="NONE")
    assert rnd["ai"]["available"] is False and rnd["ai"]["reason"] == NO_CONSENT
    assert rnd["ai"]["runs"] == {"read": None, "check": None, "plan": None, "handover": None}
    assert rnd["ai"]["suggestions"] == []
    assert fake_gateway.calls == [] and rnd["scan_mode"] == "RULES_ONLY"


def test_scan_no_read_local_scope_external_provider(platform, store_file, fake_gateway):
    fake_gateway.location = "EXTERNAL"
    rnd = _scanned(platform, store_file, scope="LOCAL")
    assert rnd["ai"]["available"] is False and rnd["ai"]["reason"] == LOCAL_ONLY
    assert rnd["ai"]["runs"]["read"] is None and fake_gateway.calls == []


def test_scan_works_when_gateway_absent(platform, store_file):
    rnd = _scanned(platform, store_file)
    assert rnd["status"] == "INTAKE_REVIEW" and rnd["scanned_at"] and len(rnd["tasks"]) == SCANNED
    assert rnd["scan_mode"] == "RULES_ONLY"
    assert rnd["ai"]["available"] is False and rnd["ai"]["reason"] == "AI is not connected to this engine."
    assert rnd["ai"]["runs"]["read"] is None


def test_read_route_rules(platform, platform_as, store_file, fake_gateway):
    rnd = create_round(platform, store_file, files=ONE, ai_consent_scope="LOCAL")
    rid = rnd["id"]
    r = platform.post(f"/api/rounds/{rid}/ai/read")
    assert r.status_code == 409 and r.json()["detail"] == "Scan the markups before reading them with AI."
    assert platform_as(["qg.view", "qg.lead"]).post(f"/api/rounds/{rid}/ai/read").status_code == 403
    none = _scanned(platform, store_file, scope="NONE", job_ref="B2-0002-26")
    r = platform.post(f"/api/rounds/{none['id']}/ai/read")
    assert r.status_code == 409 and r.json()["detail"] == NO_CONSENT
    csv_only = _scanned(platform, store_file, files=[("schedule_DEMO.csv", sample("schedule_DEMO.csv"))],
                        job_ref="C3-0003-26")
    assert csv_only["ai"]["runs"]["read"] is None and csv_only["ai"]["available"] is True
    r = platform.post(f"/api/rounds/{csv_only['id']}/ai/read")
    assert r.status_code == 409 and r.json()["detail"] == ai.NOTHING_TO_READ


def test_add_and_dismiss(platform, platform_as, store_file, fake_gateway):
    rnd = _scanned(platform, store_file)
    rid = rnd["id"]
    first, second = _pending(rnd)
    r = platform.post(f"/api/rounds/{rid}/suggestions/{first['id']}/add")
    assert r.status_code == 200, r.text
    body = r.json()
    added = next(s for s in body["ai"]["suggestions"] if s["id"] == first["id"])
    assert added["status"] == "ADDED" and added["task_id"] and added["decided_by"] == "Riley Reviewer (training)"
    assert added["decided_at"]
    task = next(t for t in body["tasks"] if t["id"] == added["task_id"])
    assert task["source"] == "ai" and task["description"] == first["description"]
    assert (task["source_file"], task["page"], task["evidence"], task["confidence"]) == (
        first["source_file"], first["page"], first["evidence"], first["confidence"])
    assert [t["seq"] for t in body["tasks"]] == list(range(1, SCANNED + 2)) and task["seq"] == SCANNED + 1

    r = platform.post(f"/api/rounds/{rid}/suggestions/{second['id']}/dismiss")
    assert r.status_code == 200, r.text
    dismissed = next(s for s in r.json()["ai"]["suggestions"] if s["id"] == second["id"])
    assert dismissed["status"] == "DISMISSED" and dismissed["task_id"] is None and dismissed["decided_at"]
    assert len(r.json()["tasks"]) == SCANNED + 1

    for sid, action in ((first["id"], "add"), (second["id"], "add"), (second["id"], "dismiss")):
        again = platform.post(f"/api/rounds/{rid}/suggestions/{sid}/{action}")
        assert again.status_code == 409 and again.json()["detail"] == "This suggestion was already decided."
    assert platform.post(f"/api/rounds/{rid}/suggestions/nope/add").status_code == 404
    drafter = platform_as(["qg.view", "qg.draft"])
    assert drafter.post(f"/api/rounds/{rid}/suggestions/{first['id']}/add").status_code == 403
    assert drafter.post(f"/api/rounds/{rid}/suggestions/{first['id']}/dismiss").status_code == 403
    assert {"suggestion_added", "suggestion_dismissed"} <= set(_kinds(_get(platform, rid)))


def test_rerun_keeps_decided(platform, store_file, fake_gateway):
    fake_gateway.items_per_page = 3
    rnd = _scanned(platform, store_file)
    rid = rnd["id"]
    old_run = rnd["ai"]["runs"]["read"]["id"]
    keep, drop, old_pending = _pending(rnd)
    assert platform.post(f"/api/rounds/{rid}/suggestions/{keep['id']}/add").status_code == 200
    assert platform.post(f"/api/rounds/{rid}/suggestions/{drop['id']}/dismiss").status_code == 200
    r = platform.post(f"/api/rounds/{rid}/ai/read")
    assert r.status_code == 200, r.text
    rnd = _get(platform, rid)
    by_id = {s["id"]: s for s in rnd["ai"]["suggestions"]}
    assert by_id[keep["id"]]["status"] == "ADDED" and by_id[drop["id"]]["status"] == "DISMISSED"
    assert old_pending["id"] not in by_id
    new_run = rnd["ai"]["runs"]["read"]
    assert new_run["id"] != old_run and new_run["status"] == "DONE"
    pending = _pending(rnd)
    assert len(pending) == 3 and all(s["description"].startswith("Read 2:") for s in pending)
    with db.get_engine().begin() as conn:
        runs = set(conn.execute(sa.select(db.ai_suggestions.c.run_id)
                                .where(db.ai_suggestions.c.status == "PENDING")).scalars())
    assert runs == {new_run["id"]}


def test_stop_between_pages(client, store_file, fake_gateway):
    def stop_then_answer(payload):
        with db.get_engine().begin() as conn:
            ai.stop(conn, None, payload["round_id"])
        return {"items": [ITEM]}
    fake_gateway.reads.append(stop_then_answer)
    rnd = _scanned(client, store_file, files=TWO)
    run = rnd["ai"]["runs"]["read"]
    assert run["status"] == "STOPPED" and run["done"] == 0 and run["finished_at"]
    assert rnd["ai"]["suggestions"] == [] and len(fake_gateway.calls) == 1
    assert rnd["scan_mode"] == "RULES_ONLY" and "ai_stopped" in _kinds(rnd)


def test_stop_route_rules(platform, platform_as, store_file):
    rnd = create_round(platform, store_file)
    rid = rnd["id"]
    r = platform.post(f"/api/rounds/{rid}/ai/stop")
    assert r.status_code == 409 and r.json()["detail"] == "No AI run is going on for this round."
    run_id = _insert_run(rid, "READ_REDLINES")
    lead = platform_as(["qg.view", "qg.lead"], name="Lee Lead", uid="u-lead")
    r = lead.post(f"/api/rounds/{rid}/ai/stop")
    assert r.status_code == 403 and r.json()["detail"] == "Missing permission: qg.intake"
    r = platform_as(["qg.view", "qg.intake"]).post(f"/api/rounds/{rid}/ai/stop")
    assert r.status_code == 200, r.text
    assert r.json()["ai"]["runs"]["read"]["status"] == "STOPPED" and _run_row(run_id)["finished_at"]
    assert "ai_stopped" in _kinds(r.json())


def test_run_fails_cleanly_when_gateway_errors(platform, store_file, fake_gateway):
    fake_gateway.reads += [{"items": [ITEM, ITEM | {"description": "Add vanity to bath"}]},
                           ai_client.GatewayError(TIMEOUT)]
    rnd = _scanned(platform, store_file, files=TWO)
    run = rnd["ai"]["runs"]["read"]
    assert run["status"] == "FAILED" and run["error"] == TIMEOUT and run["done"] == 1 and run["finished_at"]
    assert [(s["source_file"], s["page"], s["status"]) for s in rnd["ai"]["suggestions"]] == [
        ("markup_a.pdf", 1, "PENDING")] * 2
    assert rnd["status"] == "INTAKE_REVIEW" and rnd["scan_mode"] == "RULES_ONLY"
    failed = next(e for e in rnd["events"] if e["kind"] == "ai_failed")
    assert failed["detail"]["error"] == TIMEOUT


def test_run_fails_quietly_on_unexpected_error(platform, store_file, fake_gateway, caplog):
    fake_gateway.reads.append(RuntimeError("client text that must not be logged as the message"))
    rnd = _scanned(platform, store_file)
    run = rnd["ai"]["runs"]["read"]
    assert run["status"] == "FAILED" and run["error"] == "AI run failed: unexpected error."
    assert all("client text" not in rec.getMessage() for rec in caplog.records)


def test_recover_marks_running_failed(platform, store_file):
    rnd = create_round(platform, store_file)
    running = _insert_run(rnd["id"], "CHECK_CHANGES")
    finished = _insert_run(rnd["id"], "READ_REDLINES", status="DONE")
    with db.get_engine().begin() as conn:
        assert ai.recover(conn) == 1
    row = _run_row(running)
    assert row["status"] == "FAILED" and row["error"] == "The engine restarted; run AI again." and row["finished_at"]
    assert _run_row(finished)["status"] == "DONE"


def test_startup_recovers_then_starts_worker(client, store_file):
    from fastapi.testclient import TestClient

    import app.main
    running = _insert_run(create_round(client, store_file)["id"], "READ_REDLINES")
    with TestClient(app.main.app):
        assert _run_row(running)["status"] == "FAILED"
        assert ai_worker._thread is not None and ai_worker._thread.is_alive()


def test_request_approval_stops_read_and_closes_pending(platform, store_file):
    rnd = create_round(platform, store_file)
    rid = rnd["id"]
    assert platform.post(f"/api/rounds/{rid}/scan").status_code == 200
    run_id = _insert_run(rid, "READ_REDLINES")
    pending = [_insert_suggestion(rid, run_id) for _ in range(2)]
    dismissed = _insert_suggestion(rid, run_id, status="DISMISSED")
    r = platform.post(f"/api/rounds/{rid}/request-approval", json={"reconciled": True})
    assert r.status_code == 200, r.text
    rnd = r.json()
    assert rnd["status"] == "AWAITING_CLIENT_APPROVAL"
    status = {s["id"]: s["status"] for s in rnd["ai"]["suggestions"]}
    assert [status[s] for s in pending] == ["CLOSED", "CLOSED"] and status[dismissed] == "DISMISSED"
    assert rnd["ai"]["runs"]["read"]["status"] == "STOPPED"
    closed = next(e for e in rnd["events"] if e["kind"] == "suggestions_closed")
    assert closed["detail"]["count"] == 2


# ------------------------------------------------------------------ check changes


def test_verify_writes_ai_opinions(platform, platform_as, store_file, fake_gateway):
    rnd = _to_lead(platform, store_file)
    assert rnd["status"] == "READY_FOR_LEAD"
    checks = _change_checks(rnd)
    assert len(checks) == SCANNED
    for c in checks:
        assert c["ai_result"] == "FAIL" and c["result"] == "REVIEW"
        assert c["ai_explanation"] == "Door not moved" and c["ai_model"] == "fake-vl" and c["ai_at"]
        assert c["ai_compared"] == "revised_DEMO.pdf p.1"
        assert c["ai_evidence"].splitlines() == fake_gateway.check_default["evidence"]
    run = rnd["ai"]["runs"]["check"]
    assert run["kind"] == "CHECK_CHANGES" and run["status"] == "DONE" and run["total"] == run["done"] == SCANNED
    payloads = [p for kind, p, _ in fake_gateway.calls if kind == "check"]
    assert [p["change"]["description"] for p in payloads] == [t["description"] for t in rnd["tasks"]]
    p = payloads[0]
    assert p["consent_scope"] == "LOCAL" and p["module"] == "quality_gate" and p["round_id"] == rnd["id"]
    assert p["change"]["page"] == 1 and p["change"]["source_file"] == "original_markup_DEMO.pdf"
    assert (p["original"]["filename"], p["original"]["page"]) == ("original_markup_DEMO.pdf", 1)
    assert [(x["filename"], x["page"]) for x in p["revised"]] == [("revised_DEMO.pdf", 1)]
    assert all(x["file_key"] for x in [p["original"], *p["revised"]])

    rid = rnd["id"]
    lead = platform_as(["qg.view", "qg.lead"], name="Lee Lead", uid="u-lead")
    assert lead.post(f"/api/rounds/{rid}/lead-decision", json={"approved": True, "note": "ok"}).status_code == 200
    evidence = {c["id"]: "Checked sheet A101 against the client redline" for c in rnd["checks"]
                if c["result"] == "REVIEW"}
    qa = platform_as(["qg.view", "qg.signoff"], name="Quinn QA", uid="u-qa")
    r = qa.post(f"/api/rounds/{rid}/qa-decision", json={"approved": True, "review_evidence": evidence})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "READY_TO_NOTIFY"


def test_check_skips_when_no_markup_page(platform, store_file, fake_gateway):
    manual = [{"page": 1, "description": "Client email: add a linen cupboard"},
              {"page": 5, "description": "Sheet 5 note: widen garage", "source_file": "original_markup_DEMO.pdf"}]
    rnd = _to_lead(platform, store_file, manual=manual)
    by_desc = {c["title"]: c for c in _change_checks(rnd)}
    seq = {t["description"]: t["seq"] for t in rnd["tasks"]}
    for desc in ("Client email: add a linen cupboard", "Sheet 5 note: widen garage"):
        c = by_desc[f"Change {seq[desc]}: compare with the client redline"]
        assert c["ai_result"] == "SKIPPED" and c["ai_explanation"] == "Not checked: no markup page for this change."
        assert c["ai_compared"] is None and c["result"] == "REVIEW"
    checked = [p["change"]["description"] for kind, p, _ in fake_gateway.calls if kind == "check"]
    assert checked == [t["description"] for t in rnd["tasks"] if t["source"] == "scan"]
    assert rnd["ai"]["runs"]["check"]["done"] == SCANNED + 2


def test_check_unsure_when_no_revised_sheet_matches(platform, store_file, fake_gateway):
    markup = make_pdf([["SHEET A101"], ["SHEET A102", "REDLINE: Widen garage door to 4800 mm."]])
    revised = make_pdf([["SHEET A101", "Revised floor plan"]])
    rnd = _to_lead(platform, store_file, files=[("markup.pdf", markup)], revised=[("revised.pdf", revised)])
    [c] = _change_checks(rnd)
    assert c["ai_result"] == "REVIEW" and c["ai_explanation"] == "Unsure: no matching revised sheet found."
    assert not [p for kind, p, _ in fake_gateway.calls if kind == "check"]


def test_recheck_stops_old_check_run(platform, platform_as, store_file, fake_gateway):
    rnd = _to_lead(platform, store_file)
    rid = rnd["id"]
    old = _insert_run(rid, "CHECK_CHANGES")
    assert platform_as(["qg.view", "qg.intake"]).post(f"/api/rounds/{rid}/ai/check").status_code == 403
    lead = platform_as(["qg.view", "qg.lead"], name="Lee Lead", uid="u-lead")
    r = lead.post(f"/api/rounds/{rid}/ai/check")
    assert r.status_code == 200, r.text
    assert _run_row(old)["status"] == "STOPPED"
    run = _get(platform, rid)["ai"]["runs"]["check"]
    assert run["id"] != old and run["status"] == "DONE" and run["started_by"] == "Lee Lead"
    intake = _scanned(platform, store_file, job_ref="B2-0002-26")
    assert platform.post(f"/api/rounds/{intake['id']}/ai/check").status_code == 409


def test_lead_return_and_qa_decision_stop_check_run(platform, platform_as, store_file, fake_gateway):
    rnd = _to_lead(platform, store_file)
    rid = rnd["id"]
    lead = platform_as(["qg.view", "qg.lead"], name="Lee Lead", uid="u-lead")
    old = _insert_run(rid, "CHECK_CHANGES")
    n_calls = len(fake_gateway.calls)
    assert lead.post(f"/api/rounds/{rid}/lead-decision", json={"approved": False, "note": "redo"}).status_code == 200
    assert _run_row(old)["status"] == "STOPPED"
    ai.execute(old)  # a late worker pass drops its result
    assert _run_row(old)["status"] == "STOPPED" and len(fake_gateway.calls) == n_calls


def test_qa_return_stops_check_run(platform, platform_as, store_file, fake_gateway):
    rnd = _to_lead(platform, store_file)
    rid = rnd["id"]
    lead = platform_as(["qg.view", "qg.lead"], name="Lee Lead", uid="u-lead")
    qa = platform_as(["qg.view", "qg.signoff"], name="Quinn QA", uid="u-qa")
    assert lead.post(f"/api/rounds/{rid}/lead-decision", json={"approved": True, "note": "ok"}).status_code == 200
    old = _insert_run(rid, "CHECK_CHANGES")
    assert qa.post(f"/api/rounds/{rid}/qa-decision", json={"approved": False, "note": "no"}).status_code == 200
    assert _run_row(old)["status"] == "STOPPED"


def test_qa_approve_stops_check_run(platform, platform_as, store_file, fake_gateway):
    rnd = _to_lead(platform, store_file)
    rid = rnd["id"]
    lead = platform_as(["qg.view", "qg.lead"], name="Lee Lead", uid="u-lead")
    qa = platform_as(["qg.view", "qg.signoff"], name="Quinn QA", uid="u-qa")
    assert lead.post(f"/api/rounds/{rid}/lead-decision", json={"approved": True, "note": "ok"}).status_code == 200
    again = _insert_run(rid, "CHECK_CHANGES")
    evidence = {c["id"]: "Checked sheet A101 against the client redline" for c in rnd["checks"]
                if c["result"] == "REVIEW"}
    assert qa.post(f"/api/rounds/{rid}/qa-decision",
                   json={"approved": True, "review_evidence": evidence}).status_code == 200
    assert _run_row(again)["status"] == "STOPPED"


# ------------------------------------------------------------------ worker


def test_worker_thread_runs_submitted_ids(monkeypatch):
    seen, done = [], threading.Event()
    monkeypatch.setattr(ai_worker, "SYNC", False)
    monkeypatch.setattr(ai, "execute", lambda run_id: (seen.append(run_id), done.set()))
    ai_worker.start()
    thread = ai_worker._thread
    ai_worker.start()
    assert ai_worker._thread is thread and thread.daemon
    ai_worker.submit("run-1")
    assert done.wait(5) and seen == ["run-1"]
