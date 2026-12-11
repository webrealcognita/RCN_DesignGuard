import json

import pytest

from app import activity, sources

A = {"id": "u-a", "name": "Dana Drafter (training)"}
B = {"id": "u-b", "name": "Riley Reviewer (training)"}
VIEW, EDIT, VALIDATE = "designguard.view", "designguard.rules.edit", "designguard.rules.validate"
LIB = "designguard.library.view"


def _src(**kw):
    return {"id": "test-code-2024", "title": "Test Code (fictional)", "issuer": "Test Authority (fictional)",
            "jurisdiction": "VIC", "edition": "Amendment 1", "published_on": "2024-01-02"} | kw


def test_create_get_list_and_activity():
    s = sources.create(_src(), A)
    assert s["status"] == "current" and s["superseded_by"] is None and s["created_by"] == A["name"]
    assert s["published_on"] == "2024-01-02" and s["url"] is None
    assert sources.get("test-code-2024")["title"] == "Test Code (fictional)"
    assert [x["id"] for x in sources.list_sources()] == ["test-code-2024"]
    assert any(a["kind"] == "source_change" and "test-code-2024" in a["text"] for a in activity.recent())


@pytest.mark.parametrize("bad", [
    {"id": "Bad Id"}, {"id": "x"}, {"title": ""}, {"jurisdiction": "XX"}, {"edition": ""},
    {"published_on": "2024-13-01"}, {"url": "ftp://example.org"}, {"status": "superseded"}, {"colour": "red"},
])
def test_create_validation(bad):
    with pytest.raises(ValueError):
        sources.create(_src(**bad), A)


def test_duplicate_id_rejected():
    sources.create(_src(), A)
    with pytest.raises(ValueError):
        sources.create(_src(), A)


def test_update_and_mark_checked():
    sources.create(_src(), A)
    s = sources.update("test-code-2024", {"edition": "Amendment 2", "url": "https://example.org/code.pdf"}, A)
    assert s["edition"] == "Amendment 2" and s["url"] == "https://example.org/code.pdf" and s["updated_by"] == A["name"]
    with pytest.raises(ValueError):
        sources.update("test-code-2024", {"status": "superseded"}, A)
    with pytest.raises(ValueError):
        sources.update("test-code-2024", {}, A)
    with pytest.raises(LookupError):
        sources.update("nope-nope", {"edition": "x"}, A)
    s = sources.mark_checked("test-code-2024", B)
    assert s["checked_by"] == B["name"] and s["checked_on"]


def test_supersede():
    sources.create(_src(), A)
    sources.create(_src(id="test-code-2026", edition="Amendment 9"), A)
    with pytest.raises(ValueError):
        sources.supersede("test-code-2024", B, "missing-one", "replaced")
    with pytest.raises(ValueError):
        sources.supersede("test-code-2024", B, "test-code-2024", "replaced")
    with pytest.raises(ValueError):
        sources.supersede("test-code-2024", B, "test-code-2026", "")
    s = sources.supersede("test-code-2024", B, "test-code-2026", "New edition in force")
    assert s["status"] == "superseded" and s["superseded_by"] == "test-code-2026"
    with pytest.raises(sources.StateError):
        sources.supersede("test-code-2024", B, "test-code-2026", "again")


def test_seed_is_idempotent_and_never_overwrites(tmp_path):
    f = tmp_path / "sources.json"
    f.write_text(json.dumps([
        _src(id="seed-new", status="current"),
        _src(id="seed-old", status="superseded", superseded_by="seed-new"),
    ]), encoding="utf-8")
    assert sources.seed(f) == 2
    sources.update("seed-new", {"edition": "Edited in the app"}, A)
    assert sources.seed(f) == 0
    assert sources.get("seed-new")["edition"] == "Edited in the app"
    assert sources.get("seed-old")["status"] == "superseded"


def test_seed_rejects_bad_file(tmp_path):
    f = tmp_path / "sources.json"
    f.write_text(json.dumps([_src(id="seed-old", status="superseded", superseded_by="not-there")]), encoding="utf-8")
    with pytest.raises(ValueError):
        sources.seed(f)


def test_repo_seed_file_is_valid():
    assert sources.seed() >= 0


def test_repo_seed_covers_cited_sources():
    from app import rcodes_ref, rules
    sources.seed()
    ids = {s["id"] for s in sources.list_sources()}
    old = sources.get("wa-rcodes-vol1-v3-2023-08")
    assert old["status"] == "superseded" and old["superseded_by"] == "wa-rcodes-vol1-v3-2026-04-10"
    assert sources.get("wa-rcodes-vol1-v3-2026-04-10")["published_on"] == "2026-04-10"
    cited = {r["source_id"] for r in rules.load_all() if r.get("source_id")}
    cited.add(rcodes_ref.load()["library"]["source_id"])
    assert cited and cited <= ids
    vic = {r["id"]: r for r in rules.load_all() if r["library_id"] == "VIC"}
    assert all(vic[r]["source_ref"]["status"] == "current" for r in ("VIC-A5", "VIC-A6", "VIC-A10", "VIC-A2-1"))


def test_api_permissions_and_flow(platform_as):
    viewer = platform_as([VIEW, LIB], "Vic Viewer", "u-v")
    editor = platform_as([VIEW, LIB, EDIT], "Dana", "u-d")
    validator = platform_as([VIEW, LIB, EDIT, VALIDATE], "Riley", "u-r")
    assert viewer.post("/api/sources", json=_src()).status_code == 403
    r = editor.post("/api/sources", json=_src())
    assert r.status_code == 200 and r.json()["created_by"] == "Dana"
    assert editor.post("/api/sources", json=_src(id="x")).status_code == 422
    assert editor.post("/api/sources", json=_src(id="test-code-2026")).status_code == 200
    assert viewer.get("/api/sources").json()[0]["id"] == "test-code-2024"
    assert viewer.get("/api/sources/test-code-2024").json()["rules"] == []
    assert viewer.get("/api/sources/nope-nope").status_code == 404
    assert editor.patch("/api/sources/test-code-2024", json={"changes": {"notes": "Checked page 3"}}).status_code == 200
    assert editor.post("/api/sources/test-code-2024/checked", json={}).json()["checked_by"] == "Dana"
    body = {"superseded_by": "test-code-2026", "note": "Replaced"}
    assert editor.post("/api/sources/test-code-2024/supersede", json=body).status_code == 403
    r = validator.post("/api/sources/test-code-2024/supersede", json=body)
    assert r.status_code == 200 and r.json()["status"] == "superseded"
    assert validator.post("/api/sources/test-code-2024/supersede", json=body).status_code == 409
