import os
import re
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import filestore
from app.config import SAMPLES_DIR
from app.main import app

from conftest import ALL_DG_PERMS


@pytest.fixture(autouse=True)
def _restore_reference_file():
    """Verifying the R-Codes reference edits a shared file; put it back so other tests see it unverified."""
    ref = Path(os.environ["DG_REFERENCE_FILE"])
    before = ref.read_bytes()
    yield
    ref.write_bytes(before)
    Path(os.environ["DG_REFERENCE_VERIFY_FILE"]).unlink(missing_ok=True)


DRAFTER = ["jobs.view", "designguard.view", "designguard.assess"]


def test_permission_matrix(platform_as):
    est = platform_as(["jobs.view"])
    assert est.get("/api/meta").status_code == 200
    assert est.get("/api/projects").status_code == 403
    drafter = platform_as(DRAFTER)
    pid = drafter.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26"}).json()["id"]
    assert drafter.post(f"/api/projects/{pid}/assess").status_code == 200
    assert drafter.post("/api/reference/wa-rcodes/verify", json={"by": "x"}).status_code == 403
    assert drafter.post("/api/guides/g-missing/publish", json={"by": "x"}).status_code == 403


def test_signed_in_user_required_in_platform_mode(platform_no_user):
    assert platform_no_user.get("/api/projects").json()["detail"] == "Signed-in user required"
    assert platform_no_user.get("/api/meta").status_code == 200


def test_typed_reviewer_ignored_in_platform_mode(platform_as):
    rev = platform_as(ALL_DG_PERMS, name="Riley Reviewer (training)")
    lib = rev.post("/api/reference/wa-rcodes/verify", json={"by": "Someone Else"}).json()
    assert lib["verified_by"] == "Riley Reviewer (training)"
    assert rev.get("/api/activity").json()[0]["actor"] == "Riley Reviewer (training)"


def test_closing_action_needs_signoff_permission(platform_as):
    drafter = platform_as(DRAFTER, name="Dana Drafter (training)", uid="u-2")
    pid = drafter.post("/api/projects", json={"state": "VIC", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4())
    key = filestore.job_key("A1-0001-26", fid)
    filestore.write(key, (SAMPLES_DIR / "RCN_training_drawings.pdf").read_bytes())
    assert drafter.post(f"/api/projects/{pid}/stored-files",
                        json={"file_id": fid, "key": key, "name": "RCN_training_drawings.pdf"}).status_code == 200
    findings = drafter.post(f"/api/projects/{pid}/assess").json()["findings"]
    assert findings
    a = drafter.post(f"/api/projects/{pid}/actions", json={"fid": findings[0]["fid"]}).json()
    body = {"status": "Closed", "signed_off_by": "Someone Else"}
    assert drafter.put(f"/api/projects/{pid}/actions/{a['id']}", json=body).status_code == 403
    rev = platform_as(ALL_DG_PERMS, name="Riley Reviewer (training)")
    r = rev.put(f"/api/projects/{pid}/actions/{a['id']}", json=body)
    assert r.status_code == 200
    assert r.json()["signed_off_by"] == "Riley Reviewer (training)"


def test_drafter_cannot_reopen_closed_action(platform_as):
    drafter = platform_as(DRAFTER)
    pid = drafter.post("/api/projects", json={"state": "VIC", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4())
    key = filestore.job_key("A1-0001-26", fid)
    filestore.write(key, (SAMPLES_DIR / "RCN_training_drawings.pdf").read_bytes())
    drafter.post(f"/api/projects/{pid}/stored-files", json={"file_id": fid, "key": key, "name": "RCN_training_drawings.pdf"})
    findings = drafter.post(f"/api/projects/{pid}/assess").json()["findings"]
    a = drafter.post(f"/api/projects/{pid}/actions", json={"fid": findings[0]["fid"]}).json()
    url = f"/api/projects/{pid}/actions/{a['id']}"
    rev = platform_as(ALL_DG_PERMS, name="Riley Reviewer (training)")
    assert rev.put(url, json={"status": "Closed"}).status_code == 200
    assert drafter.put(url, json={"status": "Open"}).status_code == 403
    assert rev.put(url, json={"status": "Open"}).status_code == 200


def test_standalone_mode_keeps_typed_names():
    c = TestClient(app)
    lib = c.post("/api/reference/wa-rcodes/verify", json={"by": "Training Reviewer"}).json()
    assert lib["verified_by"] == "Training Reviewer"


def test_reclose_never_reuses_stored_signoff(platform_as):
    drafter = platform_as(DRAFTER)
    pid = drafter.post("/api/projects", json={"state": "VIC", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4())
    key = filestore.job_key("A1-0001-26", fid)
    filestore.write(key, (SAMPLES_DIR / "RCN_training_drawings.pdf").read_bytes())
    drafter.post(f"/api/projects/{pid}/stored-files", json={"file_id": fid, "key": key, "name": "RCN_training_drawings.pdf"})
    findings = drafter.post(f"/api/projects/{pid}/assess").json()["findings"]
    a = drafter.post(f"/api/projects/{pid}/actions", json={"fid": findings[0]["fid"]}).json()
    url = f"/api/projects/{pid}/actions/{a['id']}"
    rev_a = platform_as(ALL_DG_PERMS, name="Riley Reviewer (training)")
    assert rev_a.put(url, json={"status": "Closed"}).json()["signed_off_by"] == "Riley Reviewer (training)"
    assert rev_a.put(url, json={"status": "Re-check"}).status_code == 200
    nameless = platform_as(ALL_DG_PERMS, name="", uid="u-9")
    r = nameless.put(url, json={"status": "Closed"})
    assert r.status_code == 422 and r.json()["detail"] == "Closing an action needs a named reviewer sign-off."
    stored = next(x for x in rev_a.get("/api/actions").json() if x["id"] == a["id"])
    assert stored["signed_off_by"] == "Riley Reviewer (training)" and stored["status"] == "Re-check"


V, A, GV, GP = ("designguard.view", "designguard.assess", "designguard.guide.verify", "designguard.guide.publish")
RE, RV = "designguard.rules.edit", "designguard.rules.validate"
LV, AR = "designguard.library.view", "designguard.accuracy.run"
ROUTES = [
    ("GET", "/api/projects", V), ("POST", "/api/projects", A), ("GET", "/api/jobs/A1-0001-26/project", V),
    ("GET", "/api/projects/p1", V), ("PUT", "/api/projects/p1", A), ("DELETE", "/api/projects/p1", A),
    ("GET", "/api/projects/p1/rules", V), ("POST", "/api/projects/p1/files", A),
    ("POST", "/api/projects/p1/stored-files", A), ("DELETE", "/api/projects/p1/files/f1", A),
    ("GET", "/api/projects/p1/measurements", V), ("PUT", "/api/projects/p1/measurements", A),
    ("POST", "/api/projects/p1/assess", A), ("GET", "/api/projects/p1/report.pdf", V),
    ("GET", "/api/projects/p1/report.csv", V), ("GET", "/api/projects/p1/annotated/f1.pdf", V),
    ("GET", "/api/projects/p1/files/f1", V), ("POST", "/api/demo", A), ("GET", "/api/rules", LV),
    ("POST", "/api/projects/p1/revisions", A), ("GET", "/api/projects/p1/compare/r1/n1", V),
    ("POST", "/api/accuracy/runs", AR), ("GET", "/api/accuracy/runs", LV), ("GET", "/api/accuracy/runs/r1", LV),
    ("GET", "/api/activity", V), ("POST", "/api/activity", A), ("GET", "/api/actions", V),
    ("POST", "/api/projects/p1/actions", A), ("PUT", "/api/projects/p1/actions/a1", A),
    ("GET", "/api/reference/wa-rcodes", V), ("POST", "/api/reference/wa-rcodes/verify", GV),
    ("GET", "/api/guides", V), ("POST", "/api/guides", GV), ("GET", "/api/guides/g1", V),
    ("GET", "/api/guides/accuracy", V), ("GET", "/api/guides/g1/accuracy", V),
    ("PATCH", "/api/guides/g1", GV), ("DELETE", "/api/guides/g1", GV), ("GET", "/api/guides/g1/file", V), ("GET", "/api/guides/g1/report.pdf", V),
    ("GET", "/api/state-guides", V), ("GET", "/api/state-guides/s1", V), ("POST", "/api/limits", V), ("GET", "/api/state-guides/s1/guide.pdf", V),
    ("PUT", "/api/guides/g1/rows", GV), ("POST", "/api/guides/g1/compare", GV), ("PUT", "/api/guides/g1/review", GV),
    ("POST", "/api/guides/g1/publish", GP), ("POST", "/api/guides/g1/accept-matches", GV),
    ("GET", "/api/rules/l1/r1", LV), ("POST", "/api/rules/l1/r1/versions", RE),
    ("POST", "/api/rules/l1/r1/versions/n1/submit", RE), ("POST", "/api/rules/l1/r1/versions/n1/validate", RV),
    ("POST", "/api/rules/l1/r1/versions/n1/reject", RV), ("POST", "/api/rules/l1", RE),
    ("POST", "/api/rules/l1/r1/verify", RV), ("GET", "/api/sources", LV), ("POST", "/api/sources", RE),
    ("GET", "/api/sources/s1", LV), ("PATCH", "/api/sources/s1", RE), ("POST", "/api/sources/s1/checked", RE),
    ("POST", "/api/sources/s1/supersede", RV), ("POST", "/api/sources/s1/watch/reviewed", RE),
    ("GET", "/api/source-watch", LV), ("POST", "/api/source-watch", RE),
    ("POST", "/api/guides/g1/edition", GV), ("GET", "/api/projects/p1/issue", V),
    ("POST", "/api/projects/p1/issue", "designguard.action.signoff"), ("GET", "/api/projects/p1/issue-pack.pdf", V),
]


@pytest.mark.parametrize("method,path,perm", ROUTES)
def test_route_needs_its_permission(platform_as, method, path, perm):
    c = platform_as([p for p in ALL_DG_PERMS if p != perm])
    r = c.request(method, path)
    assert r.status_code == 403 and r.json()["detail"] == f"Missing permission: {perm}"


def test_every_api_route_is_in_the_table():
    declared = {(m, p) for m, p, _ in ROUTES} | {("GET", "/api/meta")}
    def norm(path):
        return re.sub(r"\{\w+\}", "X", path).replace("A1-0001-26", "X")
    actual = {(m, norm(r.path)) for r in app.routes if getattr(r, "methods", None) and r.path.startswith("/api/")
              for m in r.methods if m not in ("HEAD", "OPTIONS")}
    tbl = {(m, norm(re.sub(r"/(p1|f1|a1|g1|l1|r1|n1|s1)(?=/|\.|$)", "/X", p)).replace("X.pdf", "X.pdf")) for m, p in declared}
    assert {(m, re.sub(r"/\w+\.pdf$", "/X.pdf", p)) for m, p in actual} == {(m, re.sub(r"/\w+\.pdf$", "/X.pdf", p)) for m, p in tbl}
