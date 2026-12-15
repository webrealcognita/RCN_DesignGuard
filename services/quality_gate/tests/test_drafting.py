import sqlalchemy as sa

from app import db
from qg_fixtures import JOB, MARKUP, approved_round, blank_pdf, create_round, make_pdf, sample

DRAFTER = ["qg.view", "qg.draft"]
REVISED = make_pdf([["REV B | SHEET A101 | SCALE 1:100", "Door moved 250 mm east", "W03 now 1200 mm"]])


def _drafting(c, store_file, **kw) -> dict:
    rnd = approved_round(c, store_file, **kw)
    r = c.post(f"/api/rounds/{rnd['id']}/start")
    assert r.status_code == 200, r.text
    return r.json()


def _revise(c, store_file, rid, files):
    return c.post(f"/api/rounds/{rid}/revisions",
                  json={"files": [{"key": store_file(JOB, data), "filename": name} for name, data in files]})


def _tick_all(c, rnd):
    for t in rnd["tasks"]:
        r = c.patch(f"/api/rounds/{rnd['id']}/tasks/{t['id']}", json={"done": True, "note": "Updated on sheet A101"})
        assert r.status_code == 200, r.text
    return r.json()


def _rdms_rows() -> list[dict]:
    with db.get_engine().connect() as conn:
        return [dict(r) for r in conn.execute(sa.select(db.rdms_sync)).mappings()]


def test_start(platform, platform_as, store_file):
    early = create_round(platform, store_file)
    assert platform.post(f"/api/rounds/{early['id']}/start").status_code == 409
    rnd = approved_round(platform, store_file)
    drafter = platform_as(DRAFTER, name="Drew Drafter", uid="u-2")
    assert drafter.get(f"/api/rounds/{rnd['id']}").status_code == 200
    assert platform_as(["qg.view"]).post(f"/api/rounds/{rnd['id']}/start").status_code == 403
    r = drafter.post(f"/api/rounds/{rnd['id']}/start")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "IN_PROGRESS" and body["events"][0]["kind"] == "drafting_started"
    assert [c["key"] for c in body["checklist"]] == ["tasks_done", "timers", "revised"]
    assert drafter.post(f"/api/rounds/{rnd['id']}/start").status_code == 409


def test_one_timer_per_user(platform_as, store_file):
    me = platform_as(["qg.view", "qg.intake", "qg.draft"], name="Drew Drafter", uid="u-2")
    rnd = _drafting(me, store_file)
    t1, t2 = rnd["tasks"][0]["id"], rnd["tasks"][1]["id"]
    started = me.post(f"/api/rounds/{rnd['id']}/tasks/{t1}/clock/start")
    assert started.status_code == 200
    task = started.json()["tasks"][0]
    assert task["running"] and task["running_mine"] and task["running_since"]
    assert started.json()["events"][0]["kind"] == "clock_started"
    second = me.post(f"/api/rounds/{rnd['id']}/tasks/{t2}/clock/start")
    assert second.status_code == 409 and "change 1" in second.json()["detail"]
    other = platform_as(DRAFTER, name="Dana Drafter", uid="u-9")
    r = other.post(f"/api/rounds/{rnd['id']}/tasks/{t2}/clock/start")
    assert r.status_code == 200
    assert r.json()["tasks"][0]["running"] and not r.json()["tasks"][0]["running_mine"]


def test_tick_blocked_while_timer_runs(platform, store_file):
    rnd = _drafting(platform, store_file)
    rid, tid = rnd["id"], rnd["tasks"][0]["id"]
    platform.post(f"/api/rounds/{rid}/tasks/{tid}/clock/start")
    r = platform.patch(f"/api/rounds/{rid}/tasks/{tid}", json={"done": True, "note": "Done"})
    assert r.status_code == 409 and "timer" in r.json()["detail"]
    platform.post(f"/api/rounds/{rid}/tasks/{tid}/clock/stop")
    r = platform.patch(f"/api/rounds/{rid}/tasks/{tid}", json={"done": True, "note": "Moved door on A101"})
    assert r.status_code == 200
    task = r.json()["tasks"][0]
    assert task["done"] and task["done_note"] == "Moved door on A101" and task["done_by"]
    assert r.json()["done_count"] == 1 and r.json()["events"][0]["kind"] == "task_done"
    assert platform.post(f"/api/rounds/{rid}/tasks/{tid}/clock/start").status_code == 409
    reopened = platform.patch(f"/api/rounds/{rid}/tasks/{tid}", json={"done": False}).json()["tasks"][0]
    assert not reopened["done"] and reopened["done_note"] is None
    assert platform.patch(f"/api/rounds/{rid}/tasks/{tid}", json={"description": "New text"}).status_code == 409


def test_stop_timer_queues_rdms(platform_as, store_file):
    me = platform_as(["qg.view", "qg.intake", "qg.draft"], name="Drew Drafter", uid="u-2")
    rnd = _drafting(me, store_file, rdms_job_id="RDMS-77")
    rid, tid = rnd["id"], rnd["tasks"][1]["id"]
    assert me.post(f"/api/rounds/{rid}/tasks/{tid}/clock/stop").status_code == 409   # nothing running
    me.post(f"/api/rounds/{rid}/tasks/{tid}/clock/start")
    r = me.post(f"/api/rounds/{rid}/tasks/{tid}/clock/stop")
    assert r.status_code == 200
    body = r.json()
    entry = body["time_entries"][0]
    assert entry["minutes"] == 1 and entry["stopped_at"] and entry["task_seq"] == 2
    assert entry["user_name"] == "Drew Drafter" and entry["user_id"] == "u-2"
    assert body["events"][0]["kind"] == "clock_stopped" and body["minutes_total"] == 1
    assert body["tasks"][1]["minutes"] == 1 and not body["tasks"][1]["running"]
    [row] = _rdms_rows()
    assert row["status"] == "PENDING" and row["time_entry_id"] == entry["id"]
    p = row["payload"]
    assert (p["rdms_job_id"], p["job_ref"], p["task_seq"], p["user"], p["minutes"]) == \
        ("RDMS-77", JOB, 2, "Drew Drafter", 1)
    assert p["started_at"] == entry["started_at"]


def test_verify_preconditions(platform, store_file):
    rnd = _drafting(platform, store_file)
    rid, t1 = rnd["id"], rnd["tasks"][0]["id"]
    platform.post(f"/api/rounds/{rid}/tasks/{t1}/clock/start")
    timers = platform.post(f"/api/rounds/{rid}/verify")
    platform.post(f"/api/rounds/{rid}/tasks/{t1}/clock/stop")
    unticked = platform.post(f"/api/rounds/{rid}/verify")
    _tick_all(platform, rnd)
    no_revision = platform.post(f"/api/rounds/{rid}/verify")
    responses = [timers, unticked, no_revision]
    assert [r.status_code for r in responses] == [409, 409, 409]
    assert len({r.json()["detail"] for r in responses}) == 3
    assert platform.get(f"/api/rounds/{rid}").json()["status"] == "IN_PROGRESS"


def test_verify_output(platform, store_file):
    original = sample("original_markup_DEMO.pdf")
    rnd = _drafting(platform, store_file, files=[("markup.pdf", original)])
    rid = rnd["id"]
    _tick_all(platform, rnd)
    assert _revise(platform, store_file, rid, [("markup_rev.pdf", original)]).status_code == 200
    r = platform.post(f"/api/rounds/{rid}/verify")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "READY_FOR_LEAD" and body["events"][0]["kind"] == "verified"
    redline = [c for c in body["checks"] if c["kind"] == "redline_verification"]
    assert len(redline) == len(body["tasks"]) == 3
    assert all(c["result"] == "REVIEW" and c["task_id"] and c["task_seq"] for c in redline)
    assert redline[0]["explanation"] == ("Automated visual comparison not run. Qualified checker must compare revised "
                                         "drawings with the original client redlines.")
    unchanged = [c for c in body["checks"] if c["kind"] == "unchanged_original"]
    assert len(unchanged) == 1 and unchanged[0]["result"] == "REVIEW" and "markup_rev.pdf" in unchanged[0]["explanation"]
    assert any(c["title"] == "No approved client/region rule pack" for c in body["checks"])
    assert all(c["title"] and c["explanation"] for c in body["checks"])
    assert [c["key"] for c in body["checklist"]] == ["no_fail", "lead"]


def test_new_revision_supersedes_and_clears_checks(platform, store_file):
    rnd = _drafting(platform, store_file)
    rid = rnd["id"]
    _tick_all(platform, rnd)
    assert _revise(platform, store_file, rid, [("rev1.pdf", REVISED)]).status_code == 200
    second = _revise(platform, store_file, rid, [("rev2.pdf", REVISED)]).json()
    kinds = {d["filename"]: (d["kind"], d["superseded"]) for d in second["documents"]}
    assert kinds == {"markup.pdf": ("ORIGINAL", False), "rev1.pdf": ("REVISED", True), "rev2.pdf": ("REVISED", False)}
    assert second["events"][0]["kind"] == "revisions_uploaded"
    assert platform.post(f"/api/rounds/{rid}/verify").json()["checks"]
    returned = platform.post(f"/api/rounds/{rid}/lead-decision", json={"approved": False, "note": "Fix the door tag"})
    assert returned.json()["status"] == "IN_PROGRESS" and returned.json()["checks"]
    third = _revise(platform, store_file, rid, [("rev3.pdf", REVISED)]).json()
    assert third["checks"] == []
    assert {d["filename"] for d in third["documents"] if d["kind"] == "REVISED" and not d["superseded"]} == {"rev3.pdf"}


def test_revision_upload_rules(platform, store_file):
    rnd = _drafting(platform, store_file)
    rid = rnd["id"]
    dupes = _revise(platform, store_file, rid, [("Rev.pdf", REVISED), ("rev.PDF", REVISED)])
    assert dupes.status_code == 422
    bad = _revise(platform, store_file, rid, [("ok.pdf", REVISED), ("long.pdf", blank_pdf(301))])
    assert bad.status_code == 422 and bad.json()["detail"].startswith("long.pdf:")
    assert [d["kind"] for d in platform.get(f"/api/rounds/{rid}").json()["documents"]] == ["ORIGINAL"]
    early = create_round(platform, store_file)
    assert _revise(platform, store_file, early["id"], [("r.pdf", REVISED)]).status_code == 409


def test_document_download(platform, platform_as, store_file):
    data = make_pdf([MARKUP])
    rnd = create_round(platform, store_file, files=[("Sheet A101.pdf", data)])
    doc = rnd["documents"][0]
    r = platform.get(f"/api/rounds/{rnd['id']}/documents/{doc['id']}")
    assert r.status_code == 200 and r.content == data
    assert r.headers["content-type"] == "application/pdf"
    assert "Sheet%20A101.pdf" in r.headers["content-disposition"]
    drafter = platform_as(DRAFTER, uid="u-2")
    assert drafter.get(f"/api/rounds/{rnd['id']}/documents/{doc['id']}").status_code == 404
    assert platform.get(f"/api/rounds/{rnd['id']}/documents/{'a' * 32}").status_code == 404
