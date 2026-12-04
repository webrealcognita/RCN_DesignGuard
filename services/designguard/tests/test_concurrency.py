"""Doc writes are serialised per project: concurrent work never drops a drawing or resurrects a deleted project."""
import threading
import uuid

import pytest

import app.main
from app import extraction, filestore, storage
from app.config import SAMPLES_DIR

SAMPLE = (SAMPLES_DIR / "RCN_training_drawings.pdf").read_bytes()


def _project(client, job_ref="A1-0001-26") -> str:
    return client.post("/api/projects", json={"state": "VIC", "job_ref": job_ref}).json()["id"]


def _stored(job_ref="A1-0001-26") -> dict:
    fid = str(uuid.uuid4())
    key = filestore.job_key(job_ref, fid)
    filestore.write(key, SAMPLE)
    return {"file_id": fid, "key": key, "name": "RCN_training_drawings.pdf"}


def test_concurrent_registrations_keep_both_drawings(platform_as, monkeypatch):
    from conftest import ALL_DG_PERMS
    a, b = platform_as(ALL_DG_PERMS), platform_as(ALL_DG_PERMS)
    pid = _project(a)
    both_loaded = threading.Barrier(2, timeout=20)
    real = extraction.extract

    def slow_extract(src):
        both_loaded.wait()  # both requests have read the project before either writes
        return real(src)

    monkeypatch.setattr(extraction, "extract", slow_extract)
    bodies = [_stored(), _stored()]
    codes = {}

    def register(client, body):
        codes[body["file_id"]] = client.post(f"/api/projects/{pid}/stored-files", json=body).status_code

    threads = [threading.Thread(target=register, args=(c, body)) for c, body in zip((a, b), bodies)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(60)
    assert set(codes.values()) == {200}
    files = a.get(f"/api/projects/{pid}").json()["files"]
    assert sorted(f["id"] for f in files) == sorted(body["file_id"] for body in bodies)
    p = storage.load(pid)
    assert set(storage.texts(p)) == {"RCN_training_drawings.pdf"} and len(p["files"]) == 2


def test_save_on_deleted_project_raises_and_does_not_resurrect():
    p = storage.create({"state": "WA"})
    storage.delete(p["id"])
    with pytest.raises(KeyError):
        storage.save(p)
    with pytest.raises(KeyError):
        storage.load(p["id"])


def test_update_applies_mutation_under_lock_and_missing_project_is_keyerror():
    p = storage.create({"state": "WA"})
    assert storage.update(p["id"], lambda doc: doc.update(revision="C") or "ok") == "ok"
    assert storage.load(p["id"])["revision"] == "C"
    with pytest.raises(KeyError):
        storage.update("missing-project", lambda doc: None)


def test_assess_is_409_when_drawings_change_mid_assessment(platform, monkeypatch):
    pid = _project(platform)
    assert platform.post(f"/api/projects/{pid}/stored-files", json=_stored()).status_code == 200
    real = app.main.engine.assess
    late = _stored()

    def assess_while_another_registers(p, texts):
        out = real(p, texts)
        monkeypatch.setattr(app.main.engine, "assess", real)
        assert platform.post(f"/api/projects/{pid}/stored-files", json=late).status_code == 200
        return out

    monkeypatch.setattr(app.main.engine, "assess", assess_while_another_registers)
    r = platform.post(f"/api/projects/{pid}/assess")
    assert r.status_code == 409 and r.json()["detail"] == "Drawings changed, run the assessment again"
    p = storage.load(pid)
    assert p["results"] is None and late["file_id"] in [f["id"] for f in p["files"]]


def test_assess_saves_results_when_drawings_unchanged(platform):
    pid = _project(platform)
    platform.post(f"/api/projects/{pid}/stored-files", json=_stored())
    assert platform.post(f"/api/projects/{pid}/assess").status_code == 200
    assert storage.load(pid)["results"]["outcome"]


def test_stored_bytes_deleted_during_extraction_saves_no_record(platform, monkeypatch):
    pid = _project(platform)
    body = _stored()
    real = extraction.extract

    def extract_then_bytes_vanish(src):
        out = real(src)
        filestore.delete(body["key"])  # the platform cleaned up while the engine was still reading
        return out

    monkeypatch.setattr(extraction, "extract", extract_then_bytes_vanish)
    r = platform.post(f"/api/projects/{pid}/stored-files", json=body)
    assert r.status_code == 409 and r.json()["detail"] == "Stored drawing no longer exists"
    p = storage.load(pid)
    assert p["files"] == [] and storage.texts(p) == {}


def test_registration_on_deleted_project_is_404_not_resurrection(platform, monkeypatch):
    pid = _project(platform)
    body = _stored()
    real = extraction.extract

    def extract_then_project_deleted(src):
        out = real(src)
        storage.delete(pid)
        return out

    monkeypatch.setattr(extraction, "extract", extract_then_project_deleted)
    assert platform.post(f"/api/projects/{pid}/stored-files", json=body).status_code == 404
    with pytest.raises(KeyError):
        storage.load(pid)


def test_activity_failure_after_registration_still_succeeds(platform, monkeypatch, caplog):
    pid = _project(platform)
    body = _stored()

    def activity_down(*a, **kw):
        raise RuntimeError("activity log down")

    monkeypatch.setattr(app.main.activity, "record", activity_down)
    r = platform.post(f"/api/projects/{pid}/stored-files", json=body)
    assert r.status_code == 200 and r.json()["id"] == body["file_id"]
    assert [f["id"] for f in storage.load(pid)["files"]] == [body["file_id"]]
    assert "activity log down" in caplog.text
