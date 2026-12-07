import uuid

import pytest

from app import filestore, revisions, storage
from app.config import SAMPLES_DIR


def _project(platform):
    p = platform.post("/api/projects", json={"state": "VIC", "job_ref": "A1-0001-26", "name": "Rev test (training)"}).json()
    return p["id"]


def _stored(platform, pid: str, name="plan.pdf") -> str:
    fid = str(uuid.uuid4())
    key = filestore.job_key("A1-0001-26", fid)
    filestore.write(key, (SAMPLES_DIR / "RCN_training_drawings.pdf").read_bytes())
    assert platform.post(f"/api/projects/{pid}/stored-files", json={"file_id": fid, "key": key, "name": name}).status_code == 200
    return fid


def _finding(rule_id, status):
    return {"rule_id": rule_id, "title": f"Title {rule_id}", "status": status, "fid": f"f-{rule_id}"}


def test_next_label():
    assert revisions.next_label("A") == "B"
    assert revisions.next_label("Z") == "AA"
    assert revisions.next_label("AZ") == "BA"


def test_new_project_reads_as_revision_a(platform):
    p = platform.get(f"/api/projects/{_project(platform)}").json()
    assert p["revision"] == "A" and p["revisions"] == []


def test_legacy_free_text_revision_reads_as_the_label_the_engine_uses(platform):
    pid = _project(platform)
    p = storage.load(pid)
    p["revision"] = "Rev C"  # saved before revision labels existed
    storage.save(p)
    assert platform.get(f"/api/projects/{pid}").json()["revision"] == "A"
    assert next(x for x in platform.get("/api/projects").json() if x["id"] == pid)["revision"] == "A"
    _stored(platform, pid)
    started = platform.post(f"/api/projects/{pid}/revisions", json={}).json()
    assert [r["label"] for r in started["revisions"]] == ["A"] and started["revision"] == "B"


def test_start_revision_snapshots_and_clears(platform):
    pid = _project(platform)
    fid = _stored(platform, pid)
    platform.put(f"/api/projects/{pid}/measurements", json={"building_height_m": 9.4})
    assert platform.post(f"/api/projects/{pid}/assess").status_code == 200
    r = platform.post(f"/api/projects/{pid}/revisions", json={"note": "Client mark-up round 2"})
    assert r.status_code == 200
    p = r.json()
    assert p["revision"] == "B" and p["files"] == [] and p["results"] is None
    assert p["manual"] == {"building_height_m": 9.4}
    old = p["revisions"][0]
    assert old["label"] == "A" and [f["id"] for f in old["files"]] == [fid] and old["results"]["findings"]
    assert old["note"] == "Client mark-up round 2" and old["closed_at"] and old["closed_by"]
    # details saves never reset the label once a history exists
    platform.put(f"/api/projects/{pid}", json={"state": "VIC", "revision": ""})
    assert platform.get(f"/api/projects/{pid}").json()["revision"] == "B"
    assert any(a["kind"] == "revision" for a in platform.get("/api/activity").json())


def test_start_without_files_409(platform):
    pid = _project(platform)
    r = platform.post(f"/api/projects/{pid}/revisions", json={})
    assert r.status_code == 409
    assert platform.post(f"/api/projects/{pid}/revisions", json={"note": "x" * 301}).status_code == 422


def test_compare_new_resolved_changed(platform):
    pid = _project(platform)
    m = lambda v: {"building_height_m": [{"value": v, "page": 1, "text": f"{v} m"}]}
    storage.update(pid, lambda d: d.update(
        revision="B", files=[{"id": "n", "name": "new.pdf", "measures": m(8.0)}], results={"findings": [
            _finding("SCC-H-01", "PASS"), _finding("RB-2.4", "FAIL"), _finding("DB-02", "FAIL"), _finding("DB-04", "VERIFY")]},
        revisions=[{"label": "A", "started_at": None, "closed_at": "x", "closed_by": "y", "note": None, "manual": {},
                    "files": [{"id": "o", "name": "old.pdf", "measures": m(9.6)}],
                    "results": {"findings": [_finding("SCC-H-01", "FAIL"), _finding("RB-2.4", "PASS"),
                                             _finding("DB-02", "FAIL"), _finding("DB-04", "REVIEW")]}}]))
    c = platform.get(f"/api/projects/{pid}/compare/A/current").json()
    rows = {k: [x["rule_id"] for x in v] for k, v in c["findings"].items()}
    assert rows == {"new": ["RB-2.4"], "resolved": ["SCC-H-01"], "changed": ["DB-04"], "unchanged": ["DB-02"]}
    changed = next(x for x in c["findings"]["changed"])
    assert (changed["from_status"], changed["to_status"]) == ("REVIEW", "VERIFY")
    h = next(x for x in c["measures"] if x["key"] == "building_height_m")
    assert h["changed"] is True and h["from"] == 9.6 and h["to"] == 8.0 and h["unit"]
    assert c["missing_results"] == [] and c["from"] == "A" and c["to"] == "current"
    storage.update(pid, lambda d: d.update(results=None))
    assert platform.get(f"/api/projects/{pid}/compare/A/B").json()["missing_results"] == ["B"]
    assert platform.get(f"/api/projects/{pid}/compare/A/Q").status_code == 404


def test_old_revision_files_and_actions(platform):
    pid = _project(platform)
    fid = _stored(platform, pid)
    r = platform.post(f"/api/projects/{pid}/assess").json()
    f = next(x for x in r["findings"] if x["status"] != "PASS")
    a = platform.post(f"/api/projects/{pid}/actions", json={"fid": f["fid"], "owner": "Dana"}).json()
    assert platform.post(f"/api/projects/{pid}/revisions", json={}).status_code == 200
    assert platform.get(f"/api/projects/{pid}/files/{fid}").status_code == 200
    assert platform.delete(f"/api/projects/{pid}/files/{fid}").status_code == 409
    assert platform.delete(f"/api/projects/{pid}/files/nope").status_code == 404
    assert a["id"] in [x["id"] for x in platform.get("/api/actions").json()]


def test_compare_keys_conflicts_by_measure(platform):
    pid = _project(platform)
    c = lambda m, st="VERIFY": {"rule_id": "SYS-CONFLICT", "measure": m, "title": f"Conflict {m}", "status": st}
    storage.update(pid, lambda d: d.update(
        revision="B", files=[], results={"findings": [c("site_area_m2")]},
        revisions=[{"label": "A", "closed_at": "x", "closed_by": "y", "note": None, "manual": {}, "files": [],
                    "results": {"findings": [c("building_height_m")]}}]))
    out = platform.get(f"/api/projects/{pid}/compare/A/current").json()["findings"]
    assert [(r["rule_id"], r["measure"]) for r in out["resolved"]] == [("SYS-CONFLICT", "building_height_m")]
    assert [(r["rule_id"], r["measure"]) for r in out["new"]] == [("SYS-CONFLICT", "site_area_m2")]
    assert out["unchanged"] == []


def test_label_edge_cases():
    assert revisions.next_label("ZZ") == "AAA"
    assert revisions.current_label({"revision": "Rev 2", "revisions": []}) == "A"
    assert revisions.current_label({"revision": "", "revisions": [{"label": "B"}]}) == "C"
    doc = {"revision": "B", "files": [{"id": "f"}], "results": None, "manual": {}}
    assert revisions.start(doc, "x", None) == "C" and doc["revisions"][0]["label"] == "B"


def test_delete_project_removes_old_revision_files(platform):
    pid = _project(platform)
    fid = uuid.uuid4().hex[:8]
    key = filestore.standalone_key(pid, fid)
    filestore.write(key, b"%PDF-1.4 old")
    storage.update(pid, lambda d: d["revisions"].append(
        {"label": "A", "closed_at": "x", "closed_by": "y", "note": None, "manual": {}, "results": None,
         "files": [{"id": fid, "name": "old.pdf", "key": key}]}), texts={fid: ["page"]})
    assert platform.delete(f"/api/projects/{pid}").status_code == 200
    assert not filestore.path_for(key).exists()
    assert storage.texts({"id": pid, "files": [{"id": fid, "name": "old.pdf"}]}) == {}
