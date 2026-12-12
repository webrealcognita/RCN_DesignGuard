"""Intelligence knowledge base: entries, review (never by the last editor), versions, AI context and historical errors."""
import json
import uuid
from datetime import date, timedelta

import pytest
import sqlalchemy as sa

from app import db, documents, knowledge
from qg_fixtures import JOB
from test_accuracy import use as use_perfect_ai
from test_ai_notes import _calls, _get, _scanned, _to_lead

VIEW = ["qg.view"]
EDIT = ["qg.view", "qg.kb.edit"]
REVIEW = ["qg.view", "qg.kb.review"]
BOTH = ["qg.view", "qg.kb.edit", "qg.kb.review"]
CLIENT, REGION = "Demo Homes (fictional)", "VIC"


def entry(**over) -> dict:
    return {"kind": "CLIENT_STANDARD", "client": CLIENT, "region": REGION, "title": "Garage doors are 2400 wide",
            "body": "Sample Homes (fictional) garages use 2400 mm doors unless the client says otherwise.",
            "source": "Client drafting standard v3 (fictional)", "owner": "Design team", **over}


@pytest.fixture
def ed(platform_as):
    return platform_as(EDIT, name="Morgan Manager (training)", uid="u-dm")


@pytest.fixture
def rv(platform_as):
    return platform_as(BOTH, name="Quinn QA Reviewer (training)", uid="u-qa")


def _create(c, **over) -> dict:
    r = c.post("/api/kb", json=entry(**over))
    assert r.status_code == 201, r.text
    return r.json()


def _review(c, e: dict):
    return c.post(f"/api/kb/{e['id']}/review", json={"expected_version": e["version"]})


def _reviewed(ed, rv, **over) -> dict:
    r = _review(rv, _create(ed, **over))
    assert r.status_code == 200, r.text
    return r.json()


def _edit(c, e: dict, **over):
    body = {k: e[k] for k in ("kind", "client", "region", "title", "body", "source", "owner", "review_due")}
    return c.put(f"/api/kb/{e['id']}", json=body | over | {"expected_version": e["version"]})


def _set_due(eid: str, due: date) -> None:
    with db.get_engine().begin() as conn:
        conn.execute(db.kb_entries.update().where(db.kb_entries.c.id == eid).values(review_due=due))


def _for_ai(client=CLIENT, region=REGION, pack=None):
    with db.get_engine().connect() as conn:
        return knowledge.for_ai(conn, client, region, pack)


# ------------------------------------------------------------------ entries, permissions, validation

def test_new_entry_is_a_draft_at_version_1(ed):
    e = _create(ed, client="  ", region="", owner=None)
    assert (e["status"], e["state"], e["version"]) == ("DRAFT", "DRAFT", 1)
    assert e["client"] is None and e["region"] is None and e["owner"] is None
    assert e["review_due"] == (knowledge.today() + timedelta(days=365)).isoformat()
    assert (e["created_by"], e["last_edited_by"], e["last_edited_by_id"]) == (
        "Morgan Manager (training)", "Morgan Manager (training)", "u-dm")
    assert e["reviewed_by"] is None and e["reviewed_on"] is None
    [h] = ed.get(f"/api/kb/{e['id']}/history").json()
    assert (h["version"], h["action"], h["status"], h["by"]) == (1, "created", "DRAFT", "Morgan Manager (training)")
    assert h["snapshot"]["title"] == e["title"]


@pytest.mark.parametrize("over,field", [
    ({"title": "ab"}, "Title"), ({"body": ""}, "Text"), ({"source": " "}, "Source"), ({"kind": "REGULATION"}, "Kind"),
    ({"client": "x" * 151}, "Client"), ({"title": "x" * 201}, "Title"), ({"body": "x" * 4001}, "Text"),
])
def test_entry_fields_are_validated(ed, over, field):
    r = ed.post("/api/kb", json=entry(**over))
    assert r.status_code == 422 and r.json()["detail"].startswith(field), r.text


def test_a_review_date_in_the_past_is_refused(ed):
    r = ed.post("/api/kb", json=entry(review_due=(knowledge.today() - timedelta(days=1)).isoformat()))
    assert r.status_code == 422 and r.json()["detail"] == knowledge.DUE_PAST


def test_routes_need_their_permissions(platform_as, ed, rv):
    e = _create(ed)
    viewer, outsider = platform_as(VIEW, uid="u-v"), platform_as(["jobs.view", "qg.kb.edit", "qg.kb.review"], uid="u-o")
    assert viewer.get("/api/kb").status_code == 200 and viewer.get(f"/api/kb/{e['id']}").status_code == 200
    assert viewer.get(f"/api/kb/{e['id']}/history").status_code == 200
    assert viewer.get("/api/rule-packs").status_code == 200
    assert viewer.post("/api/kb", json=entry()).status_code == 403
    assert _edit(viewer, e, title="Changed title").status_code == 403
    assert _review(viewer, e).status_code == 403
    assert viewer.post(f"/api/kb/{e['id']}/retire", json={"expected_version": 1}).status_code == 403
    # An editor without qg.kb.review can neither review nor retire.
    assert _review(ed, e).status_code == 403
    assert ed.post(f"/api/kb/{e['id']}/retire", json={"expected_version": 1}).status_code == 403
    # A reviewer without qg.kb.edit cannot write entries.
    reviewer_only = platform_as(REVIEW, uid="u-r")
    assert reviewer_only.post("/api/kb", json=entry()).status_code == 403
    assert _edit(reviewer_only, e, title="Changed title").status_code == 403
    # Without qg.view nothing is readable.
    assert outsider.get("/api/kb").status_code == 403 and outsider.get("/api/rule-packs").status_code == 403
    assert ed.get(f"/api/kb/{uuid.uuid4().hex}").status_code == 404


# ------------------------------------------------------------------ review, versions, retire

def test_the_last_editor_can_never_review(ed, rv):
    e = _create(rv)                                  # the reviewer wrote it
    r = _review(rv, e)
    assert r.status_code == 409 and r.json()["detail"] == knowledge.SAME_PERSON
    e = _edit(ed, e, body="Edited by the design manager.").json()   # now someone else is the last editor
    assert e["last_edited_by_id"] == "u-dm" and e["version"] == 2
    r = _review(rv, e)
    assert r.status_code == 200 and r.json()["reviewed_by"] == "Quinn QA Reviewer (training)"


def test_same_person_is_matched_by_id_not_name(platform_as, ed):
    e = _create(ed)
    twin = platform_as(BOTH, name="Morgan Manager (training)", uid="u-other")
    assert _review(twin, e).status_code == 200


def test_editing_a_reviewed_entry_sends_it_back_to_draft_as_a_new_version(ed, rv):
    e = _reviewed(ed, rv)
    assert (e["status"], e["version"], e["reviewed_by"]) == ("REVIEWED", 1, "Quinn QA Reviewer (training)")
    r = _edit(ed, e, body="Garages use 2700 mm doors on corner lots (fictional).")
    assert r.status_code == 200, r.text
    after = r.json()
    assert (after["status"], after["state"], after["version"]) == ("DRAFT", "DRAFT", 2)
    assert after["reviewed_by"] is None and after["reviewed_on"] is None
    hist = ed.get(f"/api/kb/{e['id']}/history").json()
    assert [(h["version"], h["action"]) for h in hist] == [(2, "edited"), (1, "reviewed"), (1, "created")]
    assert hist[0]["changed"] == ["body"] and hist[1]["by"] == "Quinn QA Reviewer (training)"


def test_every_saved_edit_is_a_new_version_and_a_no_op_save_changes_nothing(ed):
    e = _create(ed)
    e2 = _edit(ed, e, title="Garage doors are 2700 wide").json()
    assert e2["version"] == 2 and e2["status"] == "DRAFT"
    same = _edit(ed, e2).json()
    assert same["version"] == 2 and len(ed.get(f"/api/kb/{e['id']}/history").json()) == 2


def test_a_stale_page_gets_409(ed, rv):
    e = _create(ed)
    assert _edit(ed, e, title="First edit wins").status_code == 200
    r = _edit(ed, e, title="Second edit from an old page")
    assert r.status_code == 409 and r.json()["detail"] == knowledge.STALE
    assert _review(rv, e).status_code == 409                       # reviewing what you saw, not what is there now
    assert rv.post(f"/api/kb/{e['id']}/retire", json={"expected_version": 1}).status_code == 409
    assert ed.get(f"/api/kb/{e['id']}").json()["title"] == "First edit wins"


def test_a_reviewed_version_cannot_be_reviewed_again(ed, rv, platform_as):
    e = _reviewed(ed, rv)
    r = _review(platform_as(BOTH, uid="u-third"), e)
    assert r.status_code == 409 and r.json()["detail"] == knowledge.ALREADY


def test_retired_entries_never_change_again(ed, rv):
    e = _reviewed(ed, rv)
    r = rv.post(f"/api/kb/{e['id']}/retire", json={"expected_version": 1})
    assert r.status_code == 200 and r.json()["state"] == "RETIRED" and r.json()["retired_by"]
    assert _edit(ed, e, title="Too late").json()["detail"] == knowledge.IS_RETIRED
    assert _review(rv, e).status_code == 409
    assert _for_ai() == ([], [])
    assert [h["action"] for h in ed.get(f"/api/kb/{e['id']}/history").json()][0] == "retired"


def test_past_its_review_date_an_entry_is_review_overdue_and_cannot_be_reviewed(ed, rv):
    e = _reviewed(ed, rv)
    _set_due(e["id"], knowledge.today() - timedelta(days=1))
    got = ed.get(f"/api/kb/{e['id']}").json()
    assert (got["status"], got["state"]) == ("REVIEWED", "OVERDUE")
    assert [x["id"] for x in ed.get("/api/kb?status=OVERDUE").json()] == [e["id"]]
    assert ed.get("/api/kb?status=REVIEWED").json() == []
    r = _review(rv, got)
    assert r.status_code == 409 and r.json()["detail"] == knowledge.DUE_PASSED
    # The way back: edit with a new review date (a new draft version), then a different person reviews it.
    r = _edit(ed, got, review_due=(knowledge.today() + timedelta(days=30)).isoformat())
    assert r.status_code == 200 and r.json()["state"] == "DRAFT" and r.json()["version"] == 2
    assert _review(rv, r.json()).json()["state"] == "REVIEWED"


def test_an_edit_of_an_overdue_entry_must_move_the_review_date(ed, rv):
    e = _reviewed(ed, rv)
    _set_due(e["id"], knowledge.today() - timedelta(days=1))
    got = ed.get(f"/api/kb/{e['id']}").json()
    r = _edit(ed, got, title="A new title, same old date")
    assert r.status_code == 422 and r.json()["detail"] == knowledge.DUE_PAST


def test_list_filters(ed, rv):
    a = _reviewed(ed, rv)
    b = _create(ed, kind="INTERNAL_PROCEDURE", client=None, title="Check the door schedule")
    c = _create(ed, kind="REGIONAL_REQUIREMENT", client="Other Homes (fictional)", title="Bushfire notes")
    ids = lambda **q: [x["id"] for x in ed.get("/api/kb", params=q).json()]
    assert ids() == [c["id"], b["id"], a["id"]]                       # newest change first
    assert ids(kind="INTERNAL_PROCEDURE") == [b["id"]]
    assert ids(client=CLIENT) == [a["id"]]
    assert ids(status="REVIEWED") == [a["id"]] and ids(status="DRAFT") == [c["id"], b["id"]]
    assert ed.get("/api/kb?kind=NOPE").status_code == 422 and ed.get("/api/kb?status=NOPE").status_code == 422


# ------------------------------------------------------------------ what reaches the AI

def test_only_reviewed_in_date_entries_for_this_client_and_region_reach_the_ai(ed, rv):
    sent = {
        "generic": _reviewed(ed, rv, client=None, region=None, title="Generic procedure"),
        "client any region": _reviewed(ed, rv, region=None, title="Client standard, every region"),
        "client and region": _reviewed(ed, rv, title="Client standard in VIC"),
        "region any client": _reviewed(ed, rv, client=None, title="VIC requirement for every client"),
    }
    not_sent = {
        "other region": _reviewed(ed, rv, region="NSW", title="Client standard in NSW"),
        "other client": _reviewed(ed, rv, client="Other Homes (fictional)", title="Another client's standard"),
        "not exactly the client": _reviewed(ed, rv, client="demo homes (fictional)", title="Lower-case client name"),
        "draft": _create(ed, title="Draft for this very client"),
        "retired": _reviewed(ed, rv, title="Retired standard"),
        "overdue": _reviewed(ed, rv, title="Overdue standard"),
    }
    rv.post(f"/api/kb/{not_sent['retired']['id']}/retire", json={"expected_version": 1})
    _set_due(not_sent["overdue"]["id"], knowledge.today() - timedelta(days=1))
    items, refs = _for_ai()
    assert {r["id"] for r in refs} == {e["id"] for e in sent.values()}
    assert [r["title"] for r in refs] == [e["title"] for e in reversed(list(sent.values()))]   # newest review first
    assert all(set(i) == {"kind", "title", "body", "source", "version"} for i in items)
    assert refs[0] == {"id": sent["region any client"]["id"], "version": 1, "title": "VIC requirement for every client"}
    _, other_refs = _for_ai(client="Other Homes (fictional)", region=REGION)
    assert {r["id"] for r in other_refs} == {sent["generic"]["id"], sent["region any client"]["id"],
                                             not_sent["other client"]["id"]}


def test_at_most_30_entries_and_bodies_cut_to_1000(ed, rv):
    for n in range(32):
        _reviewed(ed, rv, client=None, title=f"Entry {n:02d}", body="b" * 40)
    items, refs = _for_ai()
    assert len(items) == len(refs) == 30 and refs[0]["title"] == "Entry 31"
    _reviewed(ed, rv, client=None, title="Long body", body="x" * 4000)
    items, _ = _for_ai()
    assert items[0]["title"] == "Long body" and len(items[0]["body"]) == 1000


def test_knowledge_fits_the_context_cap_with_the_pack(ed, rv):
    for n in range(25):
        _reviewed(ed, rv, client=None, title=f"Big entry {n:02d}", body=f"{n:02d}" + "z" * 3998)
    pack = {"status": "APPROVED_PACK", "version": "v1", "references": ["r" * 6000]}
    items, refs = _for_ai(pack=pack)
    used = len(json.dumps(pack)) + len(json.dumps(items))
    assert 0 < len(items) < 25 and used <= knowledge.CONTEXT_CAP
    # Every entry is the same size here, so one more copy of the last one is the size of the next one left out.
    assert len(json.dumps(pack)) + len(json.dumps(items + items[-1:])) > knowledge.CONTEXT_CAP
    assert len(_for_ai()[0]) > len(items)                              # without a pack more fit


def test_plan_sends_reviewed_knowledge_and_the_note_records_it(platform, store_file, fake_gateway, ed, rv):
    e = _reviewed(ed, rv)
    _create(ed, title="A draft never reaches the AI")
    rid = _scanned(platform, store_file)["id"]
    assert platform.post(f"/api/rounds/{rid}/ai/plan").status_code == 200
    [p] = _calls(fake_gateway, "plan")
    assert p["knowledge"] == [{"kind": "CLIENT_STANDARD", "title": e["title"], "body": e["body"],
                               "source": e["source"], "version": 1}]
    note = _get(platform, rid)["ai"]["notes"]["plan"]
    assert note["knowledge"] == [{"id": e["id"], "version": 1, "title": e["title"]}]


def test_without_reviewed_knowledge_nothing_is_sent(platform, store_file, fake_gateway, ed):
    _create(ed)   # a draft only
    rid = _scanned(platform, store_file)["id"]
    assert platform.post(f"/api/rounds/{rid}/ai/plan").status_code == 200
    [p] = _calls(fake_gateway, "plan")
    assert "knowledge" not in p
    assert _get(platform, rid)["ai"]["notes"]["plan"]["knowledge"] == []


def test_checks_send_knowledge_and_the_handover_records_what_the_opinions_used(platform, store_file, fake_gateway,
                                                                               ed, rv):
    e = _reviewed(ed, rv, client=None, region=None, kind="HISTORICAL_ERROR", title="Door schedules lag the plan")
    rnd = _to_lead(platform, store_file)
    checks = _calls(fake_gateway, "check")
    assert checks and all(p["knowledge"] == [{"kind": "HISTORICAL_ERROR", "title": e["title"], "body": e["body"],
                                              "source": e["source"], "version": 1}] for p in checks)
    ref = {"id": e["id"], "version": 1, "title": e["title"]}
    opinions = [c for c in rnd["checks"] if c["ai_result"] and c["ai_result"] != "SKIPPED"]
    assert opinions and all(c["ai_knowledge"] == [ref] for c in opinions)
    assert platform.post(f"/api/rounds/{rnd['id']}/ai/handover").status_code == 200
    [h] = _calls(fake_gateway, "handover")
    assert "knowledge" not in h                                         # the handover job itself gets none
    assert _get(platform, rnd["id"])["ai"]["notes"]["handover"]["knowledge"] == [ref]


def test_accuracy_runs_never_send_knowledge(platform_as, fake_gateway, ed, rv):
    _reviewed(ed, rv, client=None, region=None)
    use_perfect_ai(fake_gateway)
    qa = platform_as(["qg.view", "qg.accuracy.run"], uid="u-acc")
    assert qa.post("/api/accuracy/runs").status_code == 201
    checks = _calls(fake_gateway, "check")
    assert checks and all("knowledge" not in p for p in checks)


# ------------------------------------------------------------------ historical errors from a round

PEOPLE = ("Morgan", "Manager (training)", "Quinn", "Riley", "Lee Lead", "Dana")


def test_add_a_review_check_as_a_draft_historical_error_without_names(platform, store_file, fake_gateway, ed):
    rnd = _to_lead(platform, store_file)
    check = next(c for c in rnd["checks"] if c["kind"] == "redline_verification")
    task = next(t for t in rnd["tasks"] if t["id"] == check["task_id"])
    r = ed.post(f"/api/rounds/{rnd['id']}/kb-from-check", json={"check_id": check["id"]})
    assert r.status_code == 201, r.text
    e = r.json()
    assert (e["kind"], e["status"], e["version"], e["client"], e["region"]) == (
        "HISTORICAL_ERROR", "DRAFT", 1, CLIENT, REGION)
    assert e["title"] == f"{JOB} R1: {check['title']}" and e["source"] == f"Quality Gate round {JOB} R1"
    assert e["body"].splitlines() == [f"Job: {JOB} R1", f"Check: {check['title']} (REVIEW)",
                                      f"Change: {task['description']}", f"Cause: {check['explanation']}",
                                      f"Fix: {knowledge.FIX_TODO}"]
    assert not any(n in e["body"] + e["title"] for n in PEOPLE)
    assert e["created_by"] == "Morgan Manager (training)"           # who wrote it is on the entry, not in its text
    assert "kb_draft_added" in [x["kind"] for x in _get(platform, rnd["id"])["events"]]


def test_a_return_note_becomes_the_cause_with_names_and_emails_removed(platform, platform_as, store_file,
                                                                        fake_gateway, ed):
    rnd = _to_lead(platform, store_file)
    lead = platform_as(["qg.view", "qg.lead"], name="Lee Lead", uid="u-lead")
    note = ("Lee Lead here: Riley Reviewer (training) missed the W03 schedule update, see riley@example.com. "
            "Morgan to brief the team.")
    assert lead.post(f"/api/rounds/{rnd['id']}/lead-decision", json={"approved": False, "note": note}).status_code == 200
    ev = next(x for x in _get(platform, rnd["id"])["events"] if x["kind"] == "lead_returned")
    e = ed.post(f"/api/rounds/{rnd['id']}/kb-from-check", json={"event_id": ev["id"]}).json()
    assert e["title"] == f"{JOB} R1: Team Leader return"
    assert e["body"].startswith(f"Job: {JOB} R1\nReturned by: Team Leader\nCause: ")
    assert "missed the W03 schedule update" in e["body"] and "[email removed]" in e["body"]
    assert not any(n in e["body"] for n in ("Lee", "Riley", "Morgan", "@example.com"))


def test_only_fail_or_review_checks_and_returns_can_be_added(platform, platform_as, store_file, fake_gateway, ed):
    rnd = _to_lead(platform, store_file)
    rid = rnd["id"]
    with db.get_engine().begin() as conn:
        cid = conn.execute(sa.select(db.checks.c.id).where(db.checks.c.round_id == rid).limit(1)).scalar()
        conn.execute(db.checks.update().where(db.checks.c.id == cid).values(result="PASS"))
    r = ed.post(f"/api/rounds/{rid}/kb-from-check", json={"check_id": cid})
    assert r.status_code == 409 and r.json()["detail"] == knowledge.NOT_OPEN
    assert ed.post(f"/api/rounds/{rid}/kb-from-check", json={"check_id": uuid.uuid4().hex}).status_code == 404
    other = next(x for x in _get(platform, rid)["events"] if x["kind"] == "verified")
    r = ed.post(f"/api/rounds/{rid}/kb-from-check", json={"event_id": other["id"]})
    assert r.status_code == 404 and r.json()["detail"] == knowledge.NOT_RETURN
    assert ed.post(f"/api/rounds/{rid}/kb-from-check", json={}).status_code == 422
    assert ed.post(f"/api/rounds/{rid}/kb-from-check", json={"check_id": cid, "event_id": other["id"]}).status_code == 422
    assert platform_as(["qg.view", "qg.lead"]).post(f"/api/rounds/{rid}/kb-from-check",
                                                     json={"check_id": cid}).status_code == 403
    assert ed.get("/api/kb").json() == []


def test_a_hidden_round_is_not_found(platform, platform_as, store_file):
    rid = _scanned(platform, store_file)["id"]   # still at intake: hidden from people without intake/lead/sign-off
    r = platform_as(EDIT).post(f"/api/rounds/{rid}/kb-from-check", json={"event_id": 1})
    assert r.status_code == 404 and r.json()["detail"] == "Round not found."


# ------------------------------------------------------------------ installed rule packs (read-only)

def test_rule_packs_are_listed_read_only(platform_as, tmp_path, monkeypatch):
    (tmp_path / "demo_homes__vic.json").write_text(json.dumps({"version": "2026-12", "approved": True}))
    (tmp_path / "demo_homes__nsw.json").write_text(json.dumps({"version": "draft", "approved": False}))
    (tmp_path / "other__wa.json").write_text(json.dumps({"approved": True}))   # no version: not approved
    (tmp_path / "simonds_homes__vic.example.json").write_text(json.dumps({"version": "x", "approved": True}))
    (tmp_path / "broken__qld.json").write_text("{not json")
    (tmp_path / "notes.txt").write_text("ignored")
    monkeypatch.setattr(documents, "RULE_PACKS_DIR", tmp_path)
    got = {p["file"]: p for p in platform_as(VIEW).get("/api/rule-packs").json()}
    assert set(got) == {"demo_homes__vic.json", "demo_homes__nsw.json", "other__wa.json",
                        "simonds_homes__vic.example.json", "broken__qld.json"}
    assert got["demo_homes__vic.json"] == {"file": "demo_homes__vic.json", "client": "demo_homes", "region": "vic",
                                           "version": "2026-12", "approved": True, "example": False}
    assert not got["demo_homes__nsw.json"]["approved"] and not got["other__wa.json"]["approved"]
    assert got["simonds_homes__vic.example.json"]["example"] and got["simonds_homes__vic.example.json"]["client"] == "simonds_homes"
    assert got["broken__qld.json"]["version"] is None and not got["broken__qld.json"]["approved"]


def test_the_installed_example_pack_is_listed():
    files = {p["file"]: p for p in documents.installed_packs()}
    assert files["simonds_homes__vic.example.json"]["example"] is True
