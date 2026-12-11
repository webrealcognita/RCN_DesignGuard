from fastapi.testclient import TestClient

from app import activity, rule_versions as rv

BASE = "/api/rules/sample-city-council/SCC-H-01"
VIEW = "designguard.view"
LIB = "designguard.library.view"
EDIT = "designguard.rules.edit"
VALIDATE = "designguard.rules.validate"


def _propose(client, **body):
    body = {"changes": {"value": 8.5}, "note": "Council confirmed 8.5 m", "effective_from": None} | body
    return client.post(f"{BASE}/versions", json=body)


def test_edit_submit_validate_flow(platform_as):
    drafter = platform_as([VIEW, LIB, EDIT], "Dana Drafter (training)", "u-d")
    reviewer = platform_as([VIEW, LIB, EDIT, VALIDATE], "Riley Reviewer (training)", "u-r")
    r = _propose(drafter)
    assert r.status_code == 200 and r.json()["status"] == "draft"
    assert drafter.post(f"{BASE}/versions/1/submit", json={}).status_code == 200
    assert reviewer.post(f"{BASE}/versions/1/validate", json={}).status_code == 200
    d = reviewer.get(BASE).json()
    assert d["rule"]["value"] == 8.5 and d["file_rule"]["value"] == 9.0
    assert d["versions"][0]["status"] == "validated" and "value" in d["editable"]
    row = next(x for x in reviewer.get("/api/rules").json() if x["id"] == "SCC-H-01")
    assert row["library_id"] == "sample-city-council" and row["rule_version"] == 1 and row["open_version"] is None


def test_unknown_rule_is_404(platform_as):
    assert platform_as([VIEW, LIB]).get("/api/rules/sample-city-council/NOPE").status_code == 404


def test_permissions(platform_as):
    viewer = platform_as([VIEW, LIB])
    assert _propose(viewer).status_code == 403
    editor = platform_as([VIEW, LIB, EDIT])
    assert _propose(editor).status_code == 200
    editor.post(f"{BASE}/versions/1/submit", json={})
    assert editor.post(f"{BASE}/versions/1/validate", json={}).status_code == 403
    assert editor.post(f"{BASE}/versions/1/reject", json={"note": "no"}).status_code == 403


def test_bad_edits_rejected(platform_as):
    c = platform_as([VIEW, LIB, EDIT])
    assert c.post("/api/rules/sample-city-council/SCC-D-01/versions",
                  json={"changes": {"value": 3}, "note": "n"}).status_code == 422
    assert _propose(c, changes={"measure": "x"}).status_code == 422
    assert _propose(c, note="").status_code == 422
    assert _propose(c, changes={"severity": "urgent"}).status_code == 422
    assert rv.history("sample-city-council", "SCC-H-01") == []
    assert rv.history("sample-city-council", "SCC-D-01") == []


def test_stale_version_conflicts(platform_as):
    drafter = platform_as([VIEW, LIB, EDIT], "Dana", "u-d")
    reviewer = platform_as([VIEW, LIB, EDIT, VALIDATE], "Riley", "u-r")
    _propose(drafter)
    drafter.post(f"{BASE}/versions/1/submit", json={})
    assert reviewer.post(f"{BASE}/versions/1/validate", json={}).status_code == 200
    assert drafter.post(f"{BASE}/versions/1/submit", json={}).status_code == 409
    assert reviewer.post(f"{BASE}/versions/1/validate", json={}).status_code == 409
    assert reviewer.post(f"{BASE}/versions/2/validate", json={}).status_code == 404
    assert rv.history("sample-city-council", "SCC-H-01")[0]["status"] == "validated"


def test_own_edit_cannot_be_validated(platform_as):
    both = platform_as([VIEW, LIB, EDIT, VALIDATE], "Riley", "u-r")
    _propose(both)
    both.post(f"{BASE}/versions/1/submit", json={})
    assert both.post(f"{BASE}/versions/1/validate", json={}).status_code == 403


def test_reject_returns_to_draft(platform_as):
    drafter = platform_as([VIEW, LIB, EDIT], "Dana", "u-d")
    reviewer = platform_as([VIEW, LIB, EDIT, VALIDATE], "Riley", "u-r")
    _propose(drafter)
    drafter.post(f"{BASE}/versions/1/submit", json={})
    assert reviewer.post(f"{BASE}/versions/1/reject", json={"note": "Source missing"}).status_code == 200
    assert rv.history("sample-city-council", "SCC-H-01")[0]["status"] == "draft"
    assert reviewer.post(f"{BASE}/versions/1/reject", json={"note": ""}).status_code == 422


def test_activity_written(platform_as):
    drafter = platform_as([VIEW, LIB, EDIT], "Dana Drafter (training)", "u-d")
    reviewer = platform_as([VIEW, LIB, EDIT, VALIDATE], "Riley Reviewer (training)", "u-r")
    _propose(drafter)
    drafter.post(f"{BASE}/versions/1/submit", json={})
    reviewer.post(f"{BASE}/versions/1/validate", json={})
    texts = [a["text"] for a in activity.recent() if a["kind"] == "rule_change"]
    assert "Riley Reviewer (training) validated SCC-H-01 v1" in texts
    assert "Dana Drafter (training) proposed SCC-H-01 v1" in texts


def test_two_validated_edits_survive_in_api(platform_as):
    drafter = platform_as([VIEW, LIB, EDIT], "Dana Drafter (training)", "u-d")
    reviewer = platform_as([VIEW, LIB, EDIT, VALIDATE], "Riley Reviewer (training)", "u-r")
    _propose(drafter)
    drafter.post(f"{BASE}/versions/1/submit", json={})
    reviewer.post(f"{BASE}/versions/1/validate", json={})
    _propose(drafter, changes={"title": "Retitled"}, note="retitle")
    drafter.post(f"{BASE}/versions/2/submit", json={})
    assert reviewer.post(f"{BASE}/versions/2/validate", json={}).status_code == 200
    d = reviewer.get(BASE).json()
    assert d["rule"]["value"] == 8.5 and d["rule"]["title"] == "Retitled"
    assert set(d["versions"][0]["before"]) == {"title"} and set(d["versions"][1]["before"]) == {"value"}


def test_expected_log_mismatch_is_409(platform_as):
    drafter = platform_as([VIEW, LIB, EDIT], "Dana", "u-d")
    reviewer = platform_as([VIEW, LIB, EDIT, VALIDATE], "Riley", "u-r")
    _propose(drafter)
    seen = drafter.post(f"{BASE}/versions/1/submit", json={}).json()["log"]
    _propose(drafter, changes={"value": 8.4}, note="edit after reviewer opened")
    drafter.post(f"{BASE}/versions/1/submit", json={})
    r = reviewer.post(f"{BASE}/versions/1/validate", json={"expected_log": len(seen)})
    assert r.status_code == 409 and "edited after you opened it" in r.json()["detail"]
    assert reviewer.post(f"{BASE}/versions/1/reject", json={"note": "x", "expected_log": len(seen)}).status_code == 409
    cur = len(reviewer.get(BASE).json()["versions"][0]["log"])
    assert reviewer.post(f"{BASE}/versions/1/validate", json={"expected_log": cur}).status_code == 200


def test_explicit_null_effective_from_clears(platform_as):
    c = platform_as([VIEW, LIB, EDIT], "Dana", "u-d")
    assert _propose(c, effective_from="2999-01-01").json()["effective_from"] == "2999-01-01"
    r = c.post(f"{BASE}/versions", json={"changes": {"value": 8.4}, "note": "keep"})  # omitted keeps
    assert r.json()["effective_from"] == "2999-01-01"
    assert _propose(c, changes={"value": 8.3}, effective_from=None).json()["effective_from"] is None


def test_standalone_uses_typed_name(monkeypatch):
    monkeypatch.setenv("DG_SERVICE_TOKEN", "")
    from app.main import app
    c = TestClient(app)
    assert _propose(c, by="Dana").status_code == 200
    c.post(f"{BASE}/versions/1/submit", json={"by": "Dana"})
    assert c.post(f"{BASE}/versions/1/validate", json={"by": "Dana"}).status_code == 403
    assert c.post(f"{BASE}/versions/1/validate", json={"by": "Riley"}).status_code == 200
    assert c.post(f"{BASE}/versions", json={"changes": {"value": 8}, "note": "n"}).status_code == 422  # no name
