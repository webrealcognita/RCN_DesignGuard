import uuid

import pytest
from fastapi.testclient import TestClient

import app.main
from app import filestore
from app.config import SAMPLES_DIR


def test_create_and_find_project_by_job(platform):
    r = platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26", "name": "Single storey home (training)"})
    assert r.status_code == 200
    assert platform.get("/api/jobs/A1-0001-26/project").json()["id"] == r.json()["id"]
    assert platform.get("/api/jobs/A1-0009-26/project").status_code == 404
    assert platform.get("/api/jobs/a1-0001-26/project").status_code == 404


def test_second_project_for_job_is_409(platform):
    body = {"state": "WA", "job_ref": "A1-0001-26"}
    assert platform.post("/api/projects", json=body).status_code == 200
    r = platform.post("/api/projects", json=body)
    assert r.status_code == 409
    assert r.json() == {"detail": "This job already has a DesignGuard project"}


def test_job_ref_required_and_validated_in_platform_mode(platform):
    r = platform.post("/api/projects", json={"state": "WA"})
    assert r.status_code == 422 and "job_ref is required" in r.text
    assert platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-1-26"}).status_code == 422


def test_put_keeps_job_ref_and_does_not_require_it(platform):
    pid = platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26"}).json()["id"]
    r = platform.put(f"/api/projects/{pid}", json={"state": "VIC", "job_ref": "A1-0002-26", "name": "Renamed"})
    assert r.json()["job_ref"] == "A1-0001-26" and r.json()["name"] == "Renamed"
    r = platform.put(f"/api/projects/{pid}", json={"state": "VIC"})
    assert r.status_code == 200 and r.json()["job_ref"] == "A1-0001-26"


def test_standalone_projects_need_no_job_ref():
    c = TestClient(app.main.app)
    assert c.post("/api/projects", json={"state": "WA"}).status_code == 200
    assert c.post("/api/projects", json={"state": "WA"}).status_code == 200


def test_stored_file_is_read_by_key(platform):
    pid = platform.post("/api/projects", json={"state": "VIC", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4())
    key = filestore.job_key("A1-0001-26", fid)
    filestore.write(key, (SAMPLES_DIR / "RCN_training_drawings.pdf").read_bytes())
    rec = platform.post(f"/api/projects/{pid}/stored-files", json={"file_id": fid, "key": key, "name": "RCN_training_drawings.pdf"}).json()
    assert rec["id"] == fid and rec["key"] == key and rec["pages"] >= 1
    assert platform.post(f"/api/projects/{pid}/assess").json()["outcome"] in {"ACTION_REQUIRED", "REVIEW_REQUIRED", "NO_BREACHES"}


def _stored(platform, pid: str, sample: str, name: str) -> str:
    fid = str(uuid.uuid4())
    key = filestore.job_key("A1-0001-26", fid)
    filestore.write(key, (SAMPLES_DIR / sample).read_bytes())
    assert platform.post(f"/api/projects/{pid}/stored-files", json={"file_id": fid, "key": key, "name": name}).status_code == 200
    return fid


def test_original_pdf_opens_inline_and_dxf_downloads(platform):
    pid = platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26"}).json()["id"]
    pdf = platform.get(f"/api/projects/{pid}/files/{_stored(platform, pid, 'RCN_training_drawings.pdf', 'plan.pdf')}")
    assert pdf.status_code == 200 and pdf.headers["content-type"] == "application/pdf"
    assert pdf.headers["content-disposition"].startswith("inline;") and 'filename="plan.pdf"' in pdf.headers["content-disposition"]
    dxf = platform.get(f"/api/projects/{pid}/files/{_stored(platform, pid, 'RCN_training_site.dxf', 'site.dxf')}")
    assert dxf.status_code == 200 and dxf.headers["content-disposition"].startswith("attachment;")


def test_registering_same_file_twice_is_idempotent(platform):
    pid = platform.post("/api/projects", json={"state": "VIC", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4())
    key = filestore.job_key("A1-0001-26", fid)
    filestore.write(key, (SAMPLES_DIR / "RCN_training_drawings.pdf").read_bytes())
    body = {"file_id": fid, "key": key, "name": "RCN_training_drawings.pdf"}
    first = platform.post(f"/api/projects/{pid}/stored-files", json=body)
    second = platform.post(f"/api/projects/{pid}/stored-files", json=body)
    assert first.status_code == 200 and second.status_code == 200
    assert second.json() == first.json()
    assert [f["id"] for f in platform.get(f"/api/projects/{pid}").json()["files"]] == [fid]


def test_stored_file_key_must_match_job(platform):
    pid = platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4())
    for key in (filestore.job_key("A1-0002-26", fid), "jobs/A1-0001-26/../../x", "/etc/passwd"):
        assert platform.post(f"/api/projects/{pid}/stored-files", json={"file_id": fid, "key": key, "name": "a.pdf"}).status_code == 400


def test_stored_file_missing_is_404_and_bad_id_is_422(platform):
    pid = platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4())
    body = {"file_id": fid, "key": filestore.job_key("A1-0001-26", fid), "name": "a.pdf"}
    assert platform.post(f"/api/projects/{pid}/stored-files", json=body).status_code == 404
    assert platform.post(f"/api/projects/{pid}/stored-files", json={**body, "file_id": "not-a-uuid"}).status_code == 422


def test_unreadable_stored_file_is_422(platform):
    pid = platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4())
    key = filestore.job_key("A1-0001-26", fid)
    filestore.write(key, b"%PDF-1.4 not really a pdf")
    assert platform.post(f"/api/projects/{pid}/stored-files", json={"file_id": fid, "key": key, "name": "bad.pdf"}).status_code == 422


def test_direct_upload_and_demo_refused_in_platform_mode(platform):
    assert platform.post("/api/demo").status_code == 403
    pid = platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26"}).json()["id"]
    r = platform.post(f"/api/projects/{pid}/files", files={"file": ("a.pdf", b"x", "application/pdf")})
    assert r.status_code == 403 and r.json()["detail"] == "Upload drawings through RDMS Modules"


def test_filestore_rejects_bad_keys():
    for bad in ("jobs/../../x", "jobs/A1-0001-26/../../x", "jobs/a1-0001-26/abcd1234", "/abs/path", "standalone/../x/abcd1234", ""):
        with pytest.raises(ValueError):
            filestore.path_for(bad)
