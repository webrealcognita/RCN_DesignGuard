import os
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import filestore
from app.config import SAMPLES_DIR
from app.main import app

ALL_DG_PERMS = ["jobs.view", "designguard.view", "designguard.assess", "designguard.action.signoff",
                "designguard.guide.verify", "designguard.guide.publish"]


@pytest.fixture(autouse=True)
def _restore_reference_file():
    """Verifying the R-Codes reference edits a shared file; put it back so other tests see it unverified."""
    ref = Path(os.environ["DG_REFERENCE_FILE"])
    before = ref.read_bytes()
    yield
    ref.write_bytes(before)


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


def test_standalone_mode_keeps_typed_names():
    c = TestClient(app)
    lib = c.post("/api/reference/wa-rcodes/verify", json={"by": "Training Reviewer"}).json()
    assert lib["verified_by"] == "Training Reviewer"
