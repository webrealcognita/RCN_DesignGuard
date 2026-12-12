import csv
import io
import uuid

import sqlalchemy as sa
from pypdf import PdfReader

from app import db
from conftest import ALL_QG_PERMS
from qg_fixtures import JOB, approved_round, create_round, make_pdf

FOOTER = "Internal documentation-control record. Not a statutory certification."
REVISED = make_pdf([["REV B | SHEET A101 | SCALE 1:100", "Door moved 250 mm east"]])
LEAD = ["qg.view", "qg.lead"]
QA = ["qg.view", "qg.signoff"]


def _ready_for_lead(c, store_file, extra_files=(), **kw) -> dict:
    rnd = approved_round(c, store_file, **kw)
    rid = rnd["id"]
    assert c.post(f"/api/rounds/{rid}/start").status_code == 200
    for t in rnd["tasks"]:
        c.patch(f"/api/rounds/{rid}/tasks/{t['id']}", json={"done": True, "note": "Updated on sheet A101"})
    files = [("revised.pdf", REVISED), *extra_files]
    r = c.post(f"/api/rounds/{rid}/revisions",
               json={"files": [{"key": store_file(rnd["job_ref"], data), "filename": name} for name, data in files]})
    assert r.status_code == 200, r.text
    r = c.post(f"/api/rounds/{rid}/verify")
    assert r.status_code == 200, r.text
    return r.json()


def _evidence(rnd) -> dict:
    return {c["id"]: "Checked sheet A101 against the client redline" for c in rnd["checks"] if c["result"] == "REVIEW"}


def _lead(c, rid, approved=True, note="Reviewed every change"):
    return c.post(f"/api/rounds/{rid}/lead-decision", json={"approved": approved, "note": note})


def _qa(c, rid, evidence=None, approved=True, note="Independent QA complete"):
    return c.post(f"/api/rounds/{rid}/qa-decision",
                  json={"approved": approved, "note": note, "review_evidence": evidence or {}})


def _closed_round(platform, platform_as, store_file) -> dict:
    rnd = _ready_for_lead(platform, store_file)
    rid = rnd["id"]
    assert _lead(platform_as(LEAD, name="Lee Lead", uid="u-lead"), rid).status_code == 200
    assert _qa(platform_as(QA, name="Quinn QA", uid="u-qa"), rid, _evidence(rnd)).status_code == 200
    nid = platform.post(f"/api/rounds/{rid}/notify-client", json={"note": ""}).json()["notifications"][0]["id"]
    r = platform.post(f"/api/rounds/{rid}/notifications/{nid}/sent", json={"note": "Sent from the shared mailbox"})
    assert r.status_code == 200, r.text
    return r.json()


def test_fail_blocks_lead_and_qa(platform, platform_as, store_file):
    boq = b"Item,Qty,Unit Rate,Amount\nWindow,2,250,490\n"
    rnd = _ready_for_lead(platform, store_file, extra_files=[("estimate.csv", boq)])
    rid = rnd["id"]
    assert any(c["result"] == "FAIL" for c in rnd["checks"])
    assert rnd["checklist"][0] == {"key": "no_fail", "label": "No FAIL checks", "done": False}
    lead = platform_as(LEAD, name="Lee Lead", uid="u-lead")
    blocked = _lead(lead, rid)
    assert blocked.status_code == 409 and "FAIL" in blocked.json()["detail"]
    assert platform_as(QA, uid="u-qa").post(f"/api/rounds/{rid}/lead-decision",
                                            json={"approved": True}).status_code == 403

    ok = _ready_for_lead(platform, store_file, job_ref="B2-0002-26")
    assert _lead(lead, ok["id"]).status_code == 200
    with db.get_engine().begin() as conn:
        conn.execute(db.checks.insert().values(id=uuid.uuid4().hex, round_id=ok["id"], seq=99, kind="estimate_arithmetic",
                                               result="FAIL", title="Injected", explanation="Injected FAIL"))
    r = _qa(platform_as(QA, uid="u-qa"), ok["id"], _evidence(ok))
    assert r.status_code == 409 and "FAIL" in r.json()["detail"]


def test_qa_evidence_missing_or_short(platform, platform_as, store_file):
    rnd = _ready_for_lead(platform, store_file)
    rid = rnd["id"]
    approved = _lead(platform_as(LEAD, name="Lee Lead", uid="u-lead"), rid, note="All changes look right")
    assert approved.status_code == 200
    lead = approved.json()["lead"]
    assert (lead["by"], lead["by_id"], lead["note"]) == ("Lee Lead", "u-lead", "All changes look right") and lead["at"]
    assert approved.json()["status"] == "READY_FOR_QA"
    qa = platform_as(QA, name="Quinn QA", uid="u-qa")
    evidence = _evidence(rnd)
    missing = _qa(qa, rid, dict(list(evidence.items())[1:]))
    short = _qa(qa, rid, {k: "ok" for k in evidence})
    extra = _qa(qa, rid, evidence | {"f" * 32: "Not a REVIEW check at all"})
    assert [r.status_code for r in (missing, short, extra)] == [409, 409, 409]
    assert "12 characters" in short.json()["detail"]
    r = _qa(qa, rid, evidence)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "READY_TO_NOTIFY" and body["events"][0]["kind"] == "qa_approved"
    assert (body["qa"]["by"], body["qa"]["by_id"], body["qa"]["note"]) == ("Quinn QA", "u-qa", "Independent QA complete")
    reviewed = [c for c in body["checks"] if c["result"] == "REVIEW"]
    assert all(c["qa_evidence"] == evidence[c["id"]] and c["qa_by"] == "Quinn QA" and c["qa_at"] for c in reviewed)


def test_qa_must_differ_from_team_leader(platform, platform_as, store_file):
    rnd = _ready_for_lead(platform, store_file)
    both = platform_as(ALL_QG_PERMS, name="Pat Both", uid="u-both")
    assert _lead(both, rnd["id"]).status_code == 200
    r = _qa(both, rnd["id"], _evidence(rnd))
    assert r.status_code == 409
    assert r.json()["detail"] == "QA/QC must be independent of the Team Leader who approved this round."
    assert both.get(f"/api/rounds/{rnd['id']}").json()["status"] == "READY_FOR_QA"


def test_return_paths(platform, platform_as, store_file):
    rnd = _ready_for_lead(platform, store_file)
    rid = rnd["id"]
    lead = platform_as(LEAD, name="Lee Lead", uid="u-lead")
    back = _lead(lead, rid, approved=False, note="Door tag missing")
    assert back.json()["status"] == "IN_PROGRESS" and back.json()["lead"] is None
    assert back.json()["events"][0]["kind"] == "lead_returned"
    assert platform.post(f"/api/rounds/{rid}/verify").status_code == 200
    assert _lead(lead, rid).status_code == 200
    qa_back = _qa(platform_as(QA, uid="u-qa"), rid, approved=False, note="Window size wrong")
    body = qa_back.json()
    assert body["status"] == "IN_PROGRESS" and body["lead"] is None and body["qa"] is None
    assert body["events"][0]["kind"] == "qa_returned"


def test_notify_gives_preview_and_status_stays(platform, platform_as, store_file):
    rnd = _ready_for_lead(platform, store_file)
    rid = rnd["id"]
    assert platform.post(f"/api/rounds/{rid}/notify-client", json={}).status_code == 409   # not signed off yet
    _lead(platform_as(LEAD, uid="u-lead"), rid)
    _qa(platform_as(QA, uid="u-qa"), rid, _evidence(rnd))
    r = platform.post(f"/api/rounds/{rid}/notify-client", json={"note": "Drawings attached"})
    assert r.status_code == 200
    body = r.json()
    note = body["notifications"][0]
    assert note["kind"] == "client_completion" and note["status"] == "PREVIEW"
    assert "Completed items (2)" in note["body"] and "Drawings attached" in note["body"]
    assert "compliant" not in note["body"].lower()
    assert body["status"] == "READY_TO_NOTIFY" and body["events"][0]["kind"] == "client_notification_prepared"
    assert body["checklist"][0] == {"key": "message", "label": "Completion message prepared", "done": True}


def test_record_sent_closes(platform, platform_as, store_file):
    rnd = _ready_for_lead(platform, store_file)
    rid = rnd["id"]
    approval = next(n for n in rnd["notifications"] if n["kind"] == "client_approval")
    intake = platform_as(["qg.view", "qg.intake"], name="Ivy Intake", uid="u-intake")
    r = intake.post(f"/api/rounds/{rid}/notifications/{approval['id']}/sent", json={"note": "Emailed to client"})
    assert r.status_code == 200 and r.json()["status"] == "READY_FOR_LEAD"
    sent = next(n for n in r.json()["notifications"] if n["id"] == approval["id"])
    assert sent["status"] == "SENT" and sent["sent_by"] == "Ivy Intake" and sent["sent_note"] == "Emailed to client"

    _lead(platform_as(LEAD, uid="u-lead"), rid)
    _qa(platform_as(QA, uid="u-qa"), rid, _evidence(rnd))
    nid = platform.post(f"/api/rounds/{rid}/notify-client", json={}).json()["notifications"][0]["id"]
    assert intake.post(f"/api/rounds/{rid}/notifications/{nid}/sent", json={"note": "Sent it"}).status_code == 403
    assert platform.post(f"/api/rounds/{rid}/notifications/{nid}/sent", json={"note": "ab"}).status_code == 422
    r = platform_as(QA, name="Quinn QA", uid="u-qa").post(f"/api/rounds/{rid}/notifications/{nid}/sent",
                                                          json={"note": "Sent from the shared mailbox"})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "CLOSED" and body["closed_at"]
    assert [e["kind"] for e in body["events"][:2]] == ["round_closed", "notification_sent"]
    assert platform.post(f"/api/rounds/{rid}/notifications/{nid}/sent", json={"note": "Again"}).status_code == 409


def test_report_pdf(platform, platform_as, store_file):
    rnd = _closed_round(platform, platform_as, store_file)
    r = platform.get(f"/api/rounds/{rnd['id']}/report.pdf")
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF")
    reader = PdfReader(io.BytesIO(r.content))
    text = "\n".join(p.extract_text() for p in reader.pages)
    assert FOOTER in text and f"Page 1 of {len(reader.pages)}" in text
    assert JOB in text and "Lee Lead" in text and "Quinn QA" in text
    assert "compliant" not in text.lower()
    early = create_round(platform, store_file, job_ref="B2-0002-26")
    assert platform.get(f"/api/rounds/{early['id']}/report.pdf").status_code == 200


def test_report_csv(platform, platform_as, store_file):
    rnd = _closed_round(platform, platform_as, store_file)
    r = platform.get(f"/api/rounds/{rnd['id']}/report.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert rows[0][:3] == ["client", "job_ref", "round"] and len(rows) == 1 + len(rnd["tasks"])
    assert rows[1][1] == JOB


def test_rdms_export(platform, platform_as, store_file):
    rnd = approved_round(platform, store_file, rdms_job_id="RDMS-5")
    rid, tid = rnd["id"], rnd["tasks"][0]["id"]
    platform.post(f"/api/rounds/{rid}/start")
    platform.post(f"/api/rounds/{rid}/tasks/{tid}/clock/start")
    platform.post(f"/api/rounds/{rid}/tasks/{tid}/clock/stop")
    assert platform_as(["qg.view", "qg.draft"]).get("/api/rdms/export.csv").status_code == 403
    lead = platform_as(LEAD, uid="u-lead")
    first = lead.get("/api/rdms/export.csv")
    assert first.status_code == 200 and first.headers["content-type"].startswith("text/csv")
    rows = list(csv.DictReader(io.StringIO(first.content.decode("utf-8-sig"))))
    assert len(rows) == 1 and rows[0]["rdms_job_id"] == "RDMS-5" and rows[0]["minutes"] == "1"
    with db.get_engine().connect() as conn:
        assert conn.execute(sa.select(db.rdms_sync.c.status)).scalar() == "EXPORTED"
    second = lead.get("/api/rdms/export.csv")
    assert list(csv.DictReader(io.StringIO(second.content.decode("utf-8-sig")))) == []
    assert lead.get(f"/api/rounds/{rid}").json()["events"][0]["kind"] == "rdms_exported"


def test_metrics_counts(platform, platform_as, store_file):
    create_round(platform, store_file)                                    # intake (hidden from drafters)
    rnd = approved_round(platform, store_file, job_ref="B2-0002-26")       # approved for drafting
    platform.post(f"/api/rounds/{rnd['id']}/start")
    platform.post(f"/api/rounds/{rnd['id']}/tasks/{rnd['tasks'][0]['id']}/clock/start")
    platform.post(f"/api/rounds/{rnd['id']}/tasks/{rnd['tasks'][0]['id']}/clock/stop")
    _closed_round(platform, platform_as, store_file)
    m = platform.get("/api/metrics").json()
    assert set(m) == {"active", "awaiting_client", "drafting", "awaiting_signoff", "closed_30d", "minutes_captured",
                      "by_status"}
    assert (m["active"], m["awaiting_client"], m["drafting"], m["awaiting_signoff"], m["closed_30d"]) == (2, 0, 1, 0, 1)
    assert m["minutes_captured"] == 1 and m["by_status"]["INTAKE_REVIEW"] == 1 and m["by_status"]["CLOSED"] == 1
    assert set(m["by_status"]) == {"INTAKE_REVIEW", "AWAITING_CLIENT_APPROVAL", "APPROVED_FOR_DRAFTING", "IN_PROGRESS",
                                   "READY_FOR_LEAD", "READY_FOR_QA", "READY_TO_NOTIFY", "CLOSED"}
    drafter = platform_as(["qg.view", "qg.draft"], uid="u-2").get("/api/metrics").json()
    assert drafter["active"] == 1 and drafter["by_status"]["INTAKE_REVIEW"] == 0


def test_delete_job_rounds_returns_file_keys(platform, platform_as, store_file):
    a1 = create_round(platform, store_file)
    a2 = approved_round(platform, store_file)
    other = create_round(platform, store_file, job_ref="B2-0002-26")
    with db.get_engine().connect() as conn:
        keys = set(conn.execute(sa.select(db.documents.c.file_key)
                                .where(db.documents.c.round_id.in_([a1["id"], a2["id"]]))).scalars())
    assert platform_as(["qg.view", "qg.intake"]).delete(f"/api/jobs/{JOB}/rounds").status_code == 403
    r = platform_as(["jobs.delete"], uid="u-admin").delete(f"/api/jobs/{JOB}/rounds")
    assert r.status_code == 200
    assert r.json()["deleted"] == 2 and set(r.json()["file_keys"]) == keys
    assert platform.get(f"/api/rounds/{a1['id']}").status_code == 404
    assert [x["id"] for x in platform.get("/api/rounds").json()] == [other["id"]]
    with db.get_engine().connect() as conn:
        for table in (db.documents, db.tasks, db.events, db.notifications):
            ids = set(conn.execute(sa.select(table.c.round_id)).scalars())
            assert not ids & {a1["id"], a2["id"]}
    assert platform_as(["jobs.delete"]).delete(f"/api/jobs/{JOB}/rounds").json() == {"deleted": 0, "file_keys": []}
