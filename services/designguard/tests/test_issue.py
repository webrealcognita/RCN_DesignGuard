"""Ready for issue: reviewer sign-off of a clear revision, and the issue pack."""
import io

from pypdf import PdfReader

from app import storage
from tests.test_revisions import _project, _stored

CLEAR = "No breaches found against the configured rules. This is not a certification of compliance."


def _checked(platform, clear=True):
    pid = _project(platform)
    _stored(platform, pid)
    assert platform.post(f"/api/projects/{pid}/assess").status_code == 200
    if clear:  # the training drawing has open findings; stand in for a corrected revision
        p = storage.load(pid)
        r = p["results"]
        for f in r["findings"]:
            f["status"] = "PASS"
        r["summary"] = {"FAIL": 0, "REVIEW": 0, "VERIFY": 0, "PASS": len(r["findings"])}
        r["outcome"], r["outcome_text"] = "NO_BREACHES", CLEAR
        storage.save(p)
    return pid


def test_open_findings_block_sign_off(platform):
    pid = _checked(platform, clear=False)
    s = platform.get(f"/api/projects/{pid}/issue").json()
    assert s["ready"] is False and s["issued"] is None and "finding(s)" in s["blockers"][0]
    r = platform.post(f"/api/projects/{pid}/issue", json={})
    assert r.status_code == 409 and "Not ready for issue" in r.json()["detail"]
    assert platform.get(f"/api/projects/{pid}/issue-pack.pdf").status_code == 409


def test_no_check_blocks_sign_off(platform):
    pid = _project(platform)
    assert platform.get(f"/api/projects/{pid}/issue").json()["blockers"] == ["Add the drawings for this revision."]
    _stored(platform, pid)
    assert platform.get(f"/api/projects/{pid}/issue").json()["blockers"] == ["Run the check on the current drawings."]


def test_open_action_blocks_sign_off(platform):
    pid = _checked(platform)
    fid = storage.load(pid)["results"]["findings"][0]["fid"]
    platform.post(f"/api/projects/{pid}/actions", json={"fid": fid})
    assert platform.get(f"/api/projects/{pid}/issue").json()["blockers"] == [
        "Close 1 tracked action(s) with a reviewer sign-off."]


def test_sign_off_and_pack(platform):
    pid = _checked(platform)
    s = platform.post(f"/api/projects/{pid}/issue", json={"by": "ignored in platform mode", "note": "Rev A to client"}).json()
    assert s["ready"] is True and s["issued"]["by"] == "Riley Reviewer (training)"
    assert s["issued"]["revision"] == "A" and s["issued"]["note"] == "Rev A to client"
    r = platform.get(f"/api/projects/{pid}/issue-pack.pdf")
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    pages = PdfReader(io.BytesIO(r.content)).pages
    first = pages[0].extract_text()
    assert "Ready for issue: reviewer sign-off" in first and "Riley Reviewer" in first
    assert "compliant" not in first.lower().replace("not a certification of compliance", "")
    assert len(pages) >= 3   # sign-off, report, marked-up drawing
    kinds = {a["kind"] for a in platform.get("/api/activity").json()}
    assert {"issue_signoff", "issue_pack"} <= kinds


def test_new_check_or_revision_replaces_the_sign_off(platform):
    pid = _checked(platform)
    platform.post(f"/api/projects/{pid}/issue", json={})
    p = storage.load(pid)
    p["results"]["assessed_at"] = "2099-01-01T00:00:00"   # a later check
    storage.save(p)
    assert platform.get(f"/api/projects/{pid}/issue").json()["issued"] is None


def test_new_revision_keeps_the_sign_off_as_a_record(platform):
    pid = _checked(platform)
    platform.post(f"/api/projects/{pid}/issue", json={})
    p = platform.post(f"/api/projects/{pid}/revisions", json={}).json()
    assert p["revisions"][0]["issued"]["revision"] == "A"
    assert platform.get(f"/api/projects/{pid}/issue").json()["issued"] is None


def test_sign_off_needs_the_permission(platform_as, platform):
    pid = _checked(platform)
    drafter = platform_as(["designguard.view", "designguard.assess"], name="Dee Drafter", uid="u-2")
    assert drafter.post(f"/api/projects/{pid}/issue", json={}).status_code == 403
    assert drafter.get(f"/api/projects/{pid}/issue").status_code == 200
