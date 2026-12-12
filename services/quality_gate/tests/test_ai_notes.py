"""AI task plan and Team Leader handover: advisory notes made through the AI run machinery."""
import csv
import hashlib
import io
import json
import uuid
from datetime import datetime, timezone

import pytest
import sqlalchemy as sa
from pypdf import PdfReader

from app import ai, ai_client, db, documents, rounds
from conftest import handover_answer, plan_answer
from qg_fixtures import JOB, approved_round, create_round, sample

ORIGINAL = sample("original_markup_DEMO.pdf")
REVISED = sample("revised_DEMO.pdf")
ONE = [("original_markup_DEMO.pdf", ORIGINAL)]
INTAKE = ["qg.view", "qg.intake"]
DRAFT = ["qg.view", "qg.draft"]
LEAD = ["qg.view", "qg.lead"]
SIGNOFF = ["qg.view", "qg.signoff"]
INVALID = "The AI answer was incomplete; try again."
NO_CONSENT = "AI not allowed for this round: the client did not approve AI."
LOCAL_ONLY = "AI not allowed for this round: the client approved AI on our own machines only."
NOTE_KEYS = {"status", "payload", "provider", "model", "prompt_version", "created_at", "created_by_name", "knowledge"}
ORDER = {"FAIL": 0, "REVIEW": 1, "PASS": 2}


def _get(c, rid) -> dict:
    r = c.get(f"/api/rounds/{rid}")
    assert r.status_code == 200, r.text
    return r.json()


def _scanned(c, store_file, scope="LOCAL", **kw) -> dict:
    rnd = create_round(c, store_file, files=ONE, ai_consent_scope=scope, **kw)
    assert c.post(f"/api/rounds/{rnd['id']}/scan").status_code == 200
    return _get(c, rnd["id"])


def _approve(c, rid) -> None:
    r = c.post(f"/api/rounds/{rid}/request-approval", json={"reconciled": True})
    assert r.status_code == 200, r.text
    token = r.json()["approval_link"].rsplit("/", 1)[-1]
    assert c.post(f"/api/client/rounds/{token}/decision", json={"approved": True}).status_code == 200


def _to_lead(c, store_file, rid=None, scope="LOCAL", **kw) -> dict:
    """Scan (unless given a scanned round), client approval, drafting, revised upload and the quality check."""
    rid = rid or _scanned(c, store_file, scope=scope, **kw)["id"]
    _approve(c, rid)
    assert c.post(f"/api/rounds/{rid}/start").status_code == 200
    for t in _get(c, rid)["tasks"]:
        assert c.patch(f"/api/rounds/{rid}/tasks/{t['id']}", json={"done": True}).status_code == 200
    job_ref = _get(c, rid)["job_ref"]
    r = c.post(f"/api/rounds/{rid}/revisions",
               json={"files": [{"key": store_file(job_ref, REVISED), "filename": "revised_DEMO.pdf"}]})
    assert r.status_code == 200, r.text
    assert c.post(f"/api/rounds/{rid}/verify").status_code == 200
    return _get(c, rid)


def _plan(c, rid):
    return c.post(f"/api/rounds/{rid}/ai/plan")


def _handover(c, rid):
    return c.post(f"/api/rounds/{rid}/ai/handover")


def _calls(fake, kind) -> list[dict]:
    return [p for k, p, _ in fake.calls if k == kind]


def _note_rows(rid: str) -> list[dict]:
    with db.get_engine().connect() as conn:
        return [dict(r) for r in conn.execute(sa.select(db.ai_notes).where(db.ai_notes.c.round_id == rid))
                .mappings()]


def _insert_run(rid: str, kind: str) -> str:
    run_id = uuid.uuid4().hex
    with db.get_engine().begin() as conn:
        conn.execute(db.ai_runs.insert().values(id=run_id, round_id=rid, kind=kind, status="RUNNING", total=1, done=0,
                                                started_by="Riley Reviewer (training)", started_by_id="u-1",
                                                started_at=datetime.now(timezone.utc)))
    return run_id


def _run_status(run_id: str) -> str:
    with db.get_engine().connect() as conn:
        return conn.execute(sa.select(db.ai_runs.c.status).where(db.ai_runs.c.id == run_id)).scalar()


# ------------------------------------------------------------------ task plan


def test_plan_run_stores_ready_note(platform, store_file, fake_gateway):
    rnd = _scanned(platform, store_file)
    rid, tasks = rnd["id"], rnd["tasks"]
    r = _plan(platform, rid)
    assert r.status_code == 200, r.text
    after = _get(platform, rid)
    note = after["ai"]["notes"]["plan"]
    assert set(note) == NOTE_KEYS and after["ai"]["notes"]["handover"] is None
    assert (note["status"], note["provider"], note["model"], note["prompt_version"]) == (
        "READY", "local", "fake-vl", "rcn-qg-ai-1.0")
    assert note["created_by_name"] == "Riley Reviewer (training)" and note["created_at"]
    planned = note["payload"]["tasks"]
    assert [(p["task_id"], p["seq"], p["description"]) for p in planned] == [
        (t["id"], t["seq"], t["description"]) for t in tasks]
    assert planned[1]["dependencies"] == [tasks[0]["id"]] and planned[0]["risk"] == "LOW"
    assert planned[0]["clarification"] == "Which door schedule applies?"
    assert note["payload"]["scope_questions"] == ["Confirm the new door width with the client."]
    run = after["ai"]["runs"]["plan"]
    assert run["kind"] == "PLAN" and run["status"] == "DONE" and run["total"] == run["done"] == 1
    assert after["ai"]["runs"]["handover"] is None
    [p] = _calls(fake_gateway, "plan")
    assert (p["module"], p["job_ref"], p["round_id"], p["consent_scope"]) == ("quality_gate", JOB, rid, "LOCAL")
    assert p["context"] == {"client": "Demo Homes (fictional)", "region": "VIC"}
    assert p["pack"] == {"status": "NO_APPROVED_PACK"}
    assert p["tasks"] == [{"id": t["id"], "seq": t["seq"], "page": t["page"], "source_file": t["source_file"],
                           "description": t["description"]} for t in tasks]
    # Advisory only: the change register and the round are untouched.
    assert after["tasks"] == tasks and after["status"] == "INTAKE_REVIEW"
    ready = next(e for e in after["events"] if e["kind"] == "ai_plan_ready")
    assert ready["detail"]["run_id"] == run["id"]


def test_plan_regenerate_replaces_note(platform, store_file, fake_gateway):
    rid = _scanned(platform, store_file)["id"]
    assert _plan(platform, rid).status_code == 200
    fake_gateway.plans.append(lambda p: plan_answer(p, questions=("Is the garage door width fixed?",)))
    assert _plan(platform, rid).status_code == 200
    rows = _note_rows(rid)
    assert len(rows) == 1 and rows[0]["kind"] == "PLAN"
    assert _get(platform, rid)["ai"]["notes"]["plan"]["payload"]["scope_questions"] == [
        "Is the garage door width fixed?"]


def test_plan_uses_approved_pack(platform, store_file, fake_gateway, tmp_path, monkeypatch):
    raw = json.dumps({"version": "pack-7", "approved": True, "references": ["VIC estate guide 2026 (fictional)"],
                      "text_checks": [{"name": "Revision present", "required_pattern": "REV"}]}).encode()
    (tmp_path / "demo_homes_fictional__vic.json").write_bytes(raw)
    monkeypatch.setattr(documents, "RULE_PACKS_DIR", tmp_path)
    rid = _scanned(platform, store_file)["id"]
    assert _plan(platform, rid).status_code == 200
    [p] = _calls(fake_gateway, "plan")
    assert p["pack"] == {"status": "APPROVED_PACK", "version": "pack-7", "sha256": hashlib.sha256(raw).hexdigest(),
                         "references": ["VIC estate guide 2026 (fictional)"],
                         "text_checks": [{"name": "Revision present", "required_pattern": "REV"}]}


def test_plan_permissions_and_status(platform, platform_as, store_file, fake_gateway):
    rid = _scanned(platform, store_file)["id"]
    for perms in (DRAFT, SIGNOFF, ["qg.view"]):
        assert _plan(platform_as(perms), rid).status_code == 403
    assert _plan(platform_as(INTAKE), rid).status_code == 200
    assert _plan(platform_as(LEAD, name="Lee Lead", uid="u-lead"), rid).status_code == 200
    _approve(platform, rid)
    assert _get(platform, rid)["status"] == "APPROVED_FOR_DRAFTING"
    assert _plan(platform_as(LEAD, uid="u-lead"), rid).status_code == 200
    assert platform.post(f"/api/rounds/{rid}/start").status_code == 200
    assert _plan(platform_as(INTAKE), rid).status_code == 200
    lead = _to_lead(platform, store_file, job_ref="B2-0002-26")
    r = _plan(platform, lead["id"])
    assert r.status_code == 409 and "Team Leader review" in r.json()["detail"]
    awaiting = _scanned(platform, store_file, job_ref="C3-0003-26")
    assert platform.post(f"/api/rounds/{awaiting['id']}/request-approval",
                         json={"reconciled": True}).status_code == 200
    assert _plan(platform, awaiting["id"]).status_code == 200


def test_plan_needs_changes(platform, store_file, fake_gateway):
    rnd = create_round(platform, store_file, files=ONE, ai_consent_scope="LOCAL")   # not scanned: no changes
    r = _plan(platform, rnd["id"])
    assert r.status_code == 409 and r.json()["detail"] == "There are no changes to plan."
    assert _calls(fake_gateway, "plan") == []


def test_plan_blocked_without_consent(platform, store_file, fake_gateway):
    rid = _scanned(platform, store_file, scope="NONE")["id"]
    r = _plan(platform, rid)
    assert r.status_code == 409 and r.json()["detail"] == NO_CONSENT
    assert fake_gateway.calls == [] and _get(platform, rid)["ai"]["runs"]["plan"] is None


def test_plan_local_only_never_reaches_external(platform, store_file, fake_gateway):
    fake_gateway.location = "EXTERNAL"
    rid = _scanned(platform, store_file, scope="LOCAL")["id"]
    r = _plan(platform, rid)
    assert r.status_code == 409 and r.json()["detail"] == LOCAL_ONLY
    assert fake_gateway.calls == []
    allowed = _scanned(platform, store_file, scope="EXTERNAL", job_ref="B2-0002-26")["id"]
    assert _plan(platform, allowed).status_code == 200
    assert [p["consent_scope"] for p in _calls(fake_gateway, "plan")] == ["EXTERNAL"]


def test_plan_goes_stale_when_the_change_list_changes(platform, store_file, fake_gateway):
    rnd = _scanned(platform, store_file)
    rid = rnd["id"]

    def regenerate():
        assert _plan(platform, rid).status_code == 200
        assert _get(platform, rid)["ai"]["notes"]["plan"]["status"] == "READY"

    def status():
        return _get(platform, rid)["ai"]["notes"]["plan"]["status"]

    regenerate()
    assert platform.post(f"/api/rounds/{rid}/tasks", json={"page": 1, "description": "Add a linen cupboard"}
                         ).status_code == 200
    assert status() == "STALE"
    regenerate()
    tid = rnd["tasks"][0]["id"]
    assert platform.patch(f"/api/rounds/{rid}/tasks/{tid}", json={"description": "Move door 300 mm east"}
                          ).status_code == 200
    assert status() == "STALE"
    regenerate()
    assert platform.delete(f"/api/rounds/{rid}/tasks/{tid}").status_code == 200
    assert status() == "STALE"
    regenerate()
    sid = next(s["id"] for s in _get(platform, rid)["ai"]["suggestions"] if s["status"] == "PENDING")
    assert platform.post(f"/api/rounds/{rid}/suggestions/{sid}/add").status_code == 200
    assert status() == "STALE"
    regenerate()
    assert platform.post(f"/api/rounds/{rid}/scan").status_code == 200
    assert status() == "STALE"


def test_plan_saved_stale_when_changes_move_during_the_run(platform, store_file, fake_gateway):
    rid = _scanned(platform, store_file)["id"]

    def late_change(payload):
        with db.get_engine().begin() as conn:
            rounds._insert_task(conn, rid, "manual", "Client instruction", 1, "Late client change", "Typed")
        return plan_answer(payload)
    fake_gateway.plans.append(late_change)
    assert _plan(platform, rid).status_code == 200
    rnd = _get(platform, rid)
    assert rnd["ai"]["runs"]["plan"]["status"] == "DONE" and rnd["ai"]["notes"]["plan"]["status"] == "STALE"


@pytest.mark.parametrize("answer", [
    ai_client.GatewayError("The AI's task plan was not valid, so it was not used.", status=502),
    lambda p: plan_answer(p) | {"tasks": plan_answer(p)["tasks"][1:]},                       # skips a task
    lambda p: plan_answer(p) | {"tasks": plan_answer(p)["tasks"] + plan_answer(p)["tasks"][:1]},  # repeats one
    lambda p: plan_answer(p) | {"scope_questions": ["Is the drawing compliant?"]},
    lambda p: plan_answer(p) | {"scope_questions": ["Fine.\ncompliant"]},                    # word after a newline
    lambda p: plan_answer(p) | {"scope_questions": ["Fine.\tcompliant"]},                    # word after a tab
])
def test_invalid_plan_ends_run_without_a_note(platform, store_file, fake_gateway, answer):
    rid = _scanned(platform, store_file)["id"]
    fake_gateway.plans.append(answer)
    assert _plan(platform, rid).status_code == 200
    rnd = _get(platform, rid)
    run = rnd["ai"]["runs"]["plan"]
    assert run["status"] == "FAILED" and run["error"] == INVALID and run["done"] == 0
    assert rnd["ai"]["notes"]["plan"] is None and _note_rows(rid) == []
    assert next(e for e in rnd["events"] if e["kind"] == "ai_failed")["detail"]["error"] == INVALID


def test_failed_regenerate_keeps_the_previous_note(platform, store_file, fake_gateway):
    rid = _scanned(platform, store_file)["id"]
    assert _plan(platform, rid).status_code == 200
    before = _get(platform, rid)["ai"]["notes"]["plan"]
    fake_gateway.plans.append(ai_client.GatewayError("The client's AI consent does not cover this provider.",
                                                     status=403))
    assert _plan(platform, rid).status_code == 200
    rnd = _get(platform, rid)
    assert rnd["ai"]["runs"]["plan"]["error"] == "The client's AI consent does not cover this provider."
    assert rnd["ai"]["notes"]["plan"] == before


# ------------------------------------------------------------------ Team Leader handover


def test_handover_at_team_leader_review(platform, platform_as, store_file, fake_gateway):
    rnd = _to_lead(platform, store_file)
    rid = rnd["id"]
    for perms in (INTAKE, DRAFT, SIGNOFF):
        assert _handover(platform_as(perms), rid).status_code == 403
    lead = platform_as(LEAD, name="Lee Lead", uid="u-lead")
    r = _handover(lead, rid)
    assert r.status_code == 200, r.text
    after = _get(platform, rid)
    note = after["ai"]["notes"]["handover"]
    assert set(note) == NOTE_KEYS and note["status"] == "READY" and note["created_by_name"] == "Lee Lead"
    run = after["ai"]["runs"]["handover"]
    assert run["kind"] == "HANDOVER" and run["status"] == "DONE" and run["started_by"] == "Lee Lead"
    [p] = _calls(fake_gateway, "handover")
    ordered = sorted(rnd["checks"], key=lambda c: ORDER[c["result"]])
    assert [(c["ref"], c["description"], c["result"]) for c in p["checks"]] == [
        (f"C{i}", c["title"], c["result"]) for i, c in enumerate(ordered, start=1)]
    assert all(s["explanation"].startswith(c["explanation"]) for s, c in zip(p["checks"], ordered))
    assert any("AI opinion" in s["explanation"] for s in p["checks"])
    assert p["context"] == {"client": "Demo Homes (fictional)", "region": "VIC"} and p["consent_scope"] == "LOCAL"
    by_ref = {f"C{i}": c for i, c in enumerate(ordered, start=1)}
    risks = note["payload"]["risks"]
    assert {x["check_ref"] for x in risks} == {ref for ref, c in by_ref.items() if c["result"] != "PASS"}
    assert all(x["title"] == by_ref[x["check_ref"]]["title"] and x["result"] == by_ref[x["check_ref"]]["result"]
               for x in risks)
    assert note["payload"]["summary"] and note["payload"]["handover"] == ["Compare each change with the client redline."]
    assert [c["result"] for c in after["checks"]] == [c["result"] for c in rnd["checks"]]   # results untouched
    assert after["status"] == "READY_FOR_LEAD" and "ai_handover_ready" in [e["kind"] for e in after["events"]]


def test_handover_only_at_team_leader_review(platform, store_file, fake_gateway):
    rnd = approved_round(platform, store_file, ai_consent_scope="LOCAL")
    r = _handover(platform, rnd["id"])
    assert r.status_code == 409 and "Team Leader review" in r.json()["detail"]


def test_handover_needs_checks(platform, store_file, fake_gateway):
    rid = _to_lead(platform, store_file)["id"]
    with db.get_engine().begin() as conn:
        conn.execute(db.checks.delete().where(db.checks.c.round_id == rid))
    r = _handover(platform, rid)
    assert r.status_code == 409 and r.json()["detail"] == "There are no checks to hand over."


def test_handover_stale_after_checks_are_written_again(platform, platform_as, store_file, fake_gateway):
    rid = _to_lead(platform, store_file)["id"]
    lead = platform_as(LEAD, name="Lee Lead", uid="u-lead")

    def status():
        return _get(platform, rid)["ai"]["notes"]["handover"]["status"]

    assert _handover(lead, rid).status_code == 200 and status() == "READY"
    assert lead.post(f"/api/rounds/{rid}/ai/check").status_code == 200      # new AI opinions on the checks
    assert status() == "STALE"
    assert _handover(lead, rid).status_code == 200 and status() == "READY"
    assert lead.post(f"/api/rounds/{rid}/lead-decision", json={"approved": False, "note": "Redo"}).status_code == 200
    assert status() == "READY"
    assert platform.post(f"/api/rounds/{rid}/verify").status_code == 200
    assert status() == "STALE"


def test_handover_saved_stale_when_checks_move_during_the_run(platform, store_file, fake_gateway):
    rid = _to_lead(platform, store_file)["id"]

    def checks_change(payload):
        with db.get_engine().begin() as conn:
            conn.execute(db.checks.update().where(db.checks.c.round_id == rid, db.checks.c.seq == 1)
                         .values(explanation="Rewritten meanwhile"))
        return handover_answer(payload)
    fake_gateway.handovers.append(checks_change)
    assert _handover(platform, rid).status_code == 200
    assert _get(platform, rid)["ai"]["notes"]["handover"]["status"] == "STALE"


@pytest.mark.parametrize("answer", [
    ai_client.GatewayError("The AI's handover was not valid, so it was not used.", status=502),
    lambda p: handover_answer(p) | {"risks": handover_answer(p)["risks"][1:]},        # leaves out an open check
    lambda p: handover_answer(p) | {"risks": handover_answer(p)["risks"] + [{"check_ref": "C99", "action": "x"}]},
    lambda p: handover_answer(p) | {"summary": "Open.\ncompliant"},
    lambda p: handover_answer(p) | {"risks": [{**r, "action": "  "} if i == 0 else r
                                              for i, r in enumerate(handover_answer(p)["risks"])]},   # blank action
])
def test_invalid_handover_is_never_saved(platform, store_file, fake_gateway, answer):
    rid = _to_lead(platform, store_file)["id"]
    fake_gateway.handovers.append(answer)
    assert _handover(platform, rid).status_code == 200
    rnd = _get(platform, rid)
    assert rnd["ai"]["runs"]["handover"]["status"] == "FAILED" and rnd["ai"]["runs"]["handover"]["error"] == INVALID
    assert rnd["ai"]["notes"]["handover"] is None


def test_handover_blocked_by_consent(platform, store_file, fake_gateway):
    rid = _to_lead(platform, store_file, scope="NONE")["id"]
    r = _handover(platform, rid)
    assert r.status_code == 409 and r.json()["detail"] == NO_CONSENT and _calls(fake_gateway, "handover") == []


# ------------------------------------------------------------------ stop and recover


def test_stop_covers_new_kinds(platform, platform_as, store_file):
    rid = create_round(platform, store_file)["id"]
    plan_run = _insert_run(rid, "PLAN")
    r = platform_as(DRAFT).post(f"/api/rounds/{rid}/ai/stop")
    assert r.status_code == 404   # a drafter cannot see an intake round
    r = platform_as(SIGNOFF).post(f"/api/rounds/{rid}/ai/stop")
    assert r.status_code == 403 and r.json()["detail"] == "Missing permission: one of qg.intake, qg.draft, qg.lead"
    assert platform_as(LEAD, uid="u-lead").post(f"/api/rounds/{rid}/ai/stop").status_code == 200
    assert _run_status(plan_run) == "STOPPED"
    handover_run = _insert_run(rid, "HANDOVER")
    r = platform_as(INTAKE).post(f"/api/rounds/{rid}/ai/stop")
    assert r.status_code == 403 and r.json()["detail"] == "Missing permission: qg.lead"
    assert platform_as(LEAD, uid="u-lead").post(f"/api/rounds/{rid}/ai/stop").status_code == 200
    assert _run_status(handover_run) == "STOPPED"


def test_stop_a_chosen_kind(platform, store_file):
    rid = create_round(platform, store_file)["id"]
    read_run = _insert_run(rid, "READ_REDLINES")
    plan_run = _insert_run(rid, "PLAN")
    r = platform.post(f"/api/rounds/{rid}/ai/stop", json={"kind": "read"})
    assert r.status_code == 200, r.text
    assert (_run_status(read_run), _run_status(plan_run)) == ("STOPPED", "RUNNING")
    assert r.json()["ai"]["runs"]["plan"]["status"] == "RUNNING"
    r = platform.post(f"/api/rounds/{rid}/ai/stop", json={"kind": "read"})
    assert r.status_code == 409 and r.json()["detail"] == "No AI run is going on for this round."
    assert platform.post(f"/api/rounds/{rid}/ai/stop", json={"kind": "everything"}).status_code == 422
    assert platform.post(f"/api/rounds/{rid}/ai/stop", json={"kind": "plan"}).status_code == 200
    assert _run_status(plan_run) == "STOPPED"


def test_late_result_after_stop_is_dropped(client, store_file, fake_gateway):
    rid = _scanned(client, store_file)["id"]

    def stop_then_answer(payload):
        with db.get_engine().begin() as conn:
            ai.stop(conn, None, rid, ai.PLAN)
        return plan_answer(payload)
    fake_gateway.plans.append(stop_then_answer)
    assert _plan(client, rid).status_code == 200
    rnd = _get(client, rid)
    assert rnd["ai"]["runs"]["plan"]["status"] == "STOPPED" and rnd["ai"]["notes"]["plan"] is None


def test_recover_covers_new_kinds(platform, store_file):
    rid = create_round(platform, store_file)["id"]
    runs = [_insert_run(rid, "PLAN"), _insert_run(rid, "HANDOVER")]
    with db.get_engine().begin() as conn:
        assert ai.recover(conn) == 2
    assert [_run_status(r) for r in runs] == ["FAILED", "FAILED"]


# ------------------------------------------------------------------ approved rule pack


def test_approved_pack(tmp_path, monkeypatch):
    monkeypatch.setattr(documents, "RULE_PACKS_DIR", tmp_path)
    assert documents.approved_pack("Demo Homes", "VIC") == {"status": "NO_APPROVED_PACK"}
    path = tmp_path / "demo_homes__vic.json"
    for body in ('{"version": "v1", "approved": false, "text_checks": []}',
                 '{"approved": true, "text_checks": []}',
                 "not json"):
        path.write_text(body, encoding="utf-8")
        assert documents.approved_pack("Demo Homes", "VIC") == {"status": "NO_APPROVED_PACK"}
    checks = [{"name": f"Check {i}", "required_pattern": f"R{i}"} for i in range(35)]
    raw = json.dumps({"version": "v2", "approved": True, "approved_by": "Technical owner",
                      "references": [f"Ref {i}" for i in range(35)], "text_checks": checks}).encode()
    path.write_bytes(raw)
    pack = documents.approved_pack("Demo Homes", "VIC")
    assert pack == {"status": "APPROVED_PACK", "version": "v2", "sha256": hashlib.sha256(raw).hexdigest(),
                    "references": [f"Ref {i}" for i in range(30)], "text_checks": checks[:30]}
    assert documents.approved_pack("Simonds Homes", "VIC") == {"status": "NO_APPROVED_PACK"}


# ------------------------------------------------------------------ reports


def test_reports_include_the_notes(platform, store_file, fake_gateway):
    rid = _scanned(platform, store_file)["id"]
    assert _plan(platform, rid).status_code == 200
    assert platform.post(f"/api/rounds/{rid}/tasks", json={"page": 1, "description": "Add a linen cupboard"}
                         ).status_code == 200                                   # the plan is now out of date
    _to_lead(platform, store_file, rid=rid)
    assert _handover(platform, rid).status_code == 200
    r = platform.get(f"/api/rounds/{rid}/report.pdf")
    assert r.status_code == 200
    text = "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(r.content)).pages)
    flat = " ".join(text.split())
    assert "AI task plan (advisory)" in flat and "AI Team Leader handover (advisory)" in flat
    assert "fake-vl" in flat and "rcn-qg-ai-1.0" in flat
    assert "Out of date: the change list changed" in flat and "Out of date: the checks changed" not in flat
    assert "Confirm the new door width with the client." in flat and "Compare each change with the client" in flat
    assert "compliant" not in flat.lower()

    r = platform.get(f"/api/rounds/{rid}/report.csv")
    rows = list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig"))))
    tasks = _get(platform, rid)["tasks"]
    assert [x["record"] for x in rows[:len(tasks)]] == ["change"] * len(tasks)
    plan_rows = [x for x in rows if x["record"] == "ai_plan"]
    hand_rows = [x for x in rows if x["record"] == "ai_handover"]
    assert len(plan_rows) == 3 + 1                         # three planned changes and one question
    assert {x["ai_status"] for x in plan_rows} == {"STALE"} and {x["ai_status"] for x in hand_rows} == {"READY"}
    assert all(x["ai_model"] == "fake-vl" and x["ai_prompt_version"] == "rcn-qg-ai-1.0" for x in plan_rows + hand_rows)
    assert any("Done when: Sheet 1 shows the change" in x["ai_detail"] for x in plan_rows)
    assert any(x["change"] == "Summary" for x in hand_rows) and any(x["change_no"].startswith("C") for x in hand_rows)


def test_report_without_notes_has_no_ai_sections(platform, store_file):
    rnd = create_round(platform, store_file)
    text = "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(
        platform.get(f"/api/rounds/{rnd['id']}/report.pdf").content)).pages)
    assert "AI task plan" not in text and "AI Team Leader handover" not in text
