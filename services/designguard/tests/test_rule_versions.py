from datetime import date, timedelta

import pytest

from app import engine, rule_versions as rv, rules

LIB, RID = "sample-city-council", "SCC-H-01"
A = {"id": "u-a", "name": "Dana Drafter (training)"}
B = {"id": "u-b", "name": "Riley Reviewer (training)"}


def _row(rule_id=RID, **kw):
    return next(r for r in rules.load_all() if r["id"] == rule_id and r.get("library_id") == kw.get("lib", LIB))


def _base(lib=LIB, rule_id=RID):
    return _row(rule_id, lib=lib)


def _propose(value, by=A, lib=LIB, rule_id=RID, effective_from=None):
    eff = {} if effective_from is None else {"effective_from": effective_from}
    return rv.propose(lib, rule_id, _base(lib, rule_id), {"value": value}, "change", by, **eff)


def _publish(value, effective_from=None):
    v = _propose(value, effective_from=effective_from)
    rv.submit(LIB, RID, v["version"], A)
    return rv.validate(LIB, RID, v["version"], B)


def test_propose_creates_draft_and_overlay_makes_rule_unvalidated():
    _propose(8.5)
    r = _row()
    assert r["value"] == 9.0 and r["validated"] is True  # file rule wins while only a draft exists
    assert r["open_version"] == 1 and r["rule_version"] is None


def test_draft_only_rule_uses_draft_fields_unvalidated():
    lib = next(r["library_id"] for r in rules.load_all() if r["id"] == "VIC-A5")
    _propose(55, lib=lib, rule_id="VIC-A5")
    r = _row("VIC-A5", lib=lib)
    assert r["value"] == 55 and r["validated"] is False


def test_validate_supersedes_and_engine_fails_on_new_value():
    _publish(8.5)
    r = _row()
    assert r["value"] == 8.5 and r["validated_by"] == B["name"] and r["rule_version"] == 1
    p = {"id": "t", "files": [], "manual": {"building_height_m": 8.8},
         "state": "VIC", "council": "sample-city-council", "zone": "GRZ1", "overlays": []}
    res = engine.assess(p, {})
    f = next(x for x in res["findings"] if x["rule_id"] == RID)
    assert f["status"] == "FAIL"
    _publish(8.0)
    h = rv.history(LIB, RID)
    assert [x["status"] for x in h] == ["validated", "superseded"]


def test_same_person_cannot_validate_own_edit():
    v = _propose(8.5, by=A)
    rv.submit(LIB, RID, v["version"], A)
    with pytest.raises(PermissionError):
        rv.validate(LIB, RID, v["version"], dict(A))
    assert rv.history(LIB, RID)[0]["status"] == "reviewed"


def test_future_effective_from_keeps_previous_version():
    tomorrow = date.today() + timedelta(days=1)
    _publish(8.5, effective_from=tomorrow.isoformat())
    files = [f for f in sorted(rules.RULES_DIR.rglob("*.json")) if "sample-city-council" in f.read_text(encoding="utf-8")[:400]]
    today_rule = next(r for r in rules._load(files, today=date.today()) if r["id"] == RID)
    later_rule = next(r for r in rules._load(files, today=tomorrow) if r["id"] == RID)
    assert today_rule["value"] == 9.0
    assert later_rule["value"] == 8.5


def test_open_version_is_single():
    _propose(8.5)
    _propose(8.4)
    h = rv.history(LIB, RID)
    assert len(h) == 1 and h[0]["status"] == "draft" and h[0]["fields"]["value"] == 8.4
    assert [e["action"] for e in h[0]["log"]] == ["propose", "propose"]


def _files():
    return [f for f in sorted(rules.RULES_DIR.rglob("*.json")) if "sample-city-council" in f.read_text(encoding="utf-8")[:400]]


def _value(today):
    return next(r for r in rules._load(_files(), today=today) if r["id"] == RID)["value"]


def test_future_dated_version_keeps_live_one_until_its_date():
    _publish(8.5)
    tomorrow = date.today() + timedelta(days=1)
    _publish(8.0, effective_from=tomorrow.isoformat())
    assert _value(date.today()) == 8.5  # v1 still live, not the file's 9.0
    assert _value(tomorrow) == 8.0
    assert [h["status"] for h in rv.history(LIB, RID)] == ["validated", "validated"]  # v2 pending, v1 live
    assert [h["status"] for h in rv.history(LIB, RID, today=tomorrow)] == ["validated", "superseded"]


def test_second_editor_cannot_launder_then_validate():
    v = _propose(8.5, by=A)
    rv.propose(LIB, RID, _base(), {"value": 7.0}, "b edits", B)  # B edits A's open version in place
    rv.submit(LIB, RID, v["version"], A)
    with pytest.raises(PermissionError):
        rv.validate(LIB, RID, v["version"], dict(B))
    with pytest.raises(PermissionError):
        rv.validate(LIB, RID, v["version"], dict(A))
    assert rv.validate(LIB, RID, v["version"], {"id": "u-c", "name": "Cass"})["status"] == "validated"


def test_in_place_propose_keeps_effective_from():
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    _propose(8.5, effective_from=tomorrow)
    v = _propose(8.4)
    assert v["effective_from"] == tomorrow


def test_fields_hold_only_changes_and_history_shows_before():
    _propose(8.5)
    h = rv.history(LIB, RID)[0]
    assert h["fields"] == {"value": 8.5} and h["before"] == {"value": 9.0}


@pytest.mark.parametrize("changes", [{"value": float("nan")}, {"value": float("inf")}, {"title": "x" * 201},
                                     {"clause": "x" * 1001}, {"source": "x" * 1001}, {"corrective_action": "x" * 1001}])
def test_bad_values_rejected(changes):
    with pytest.raises(ValueError):
        rv.propose(LIB, RID, _base(), changes, "n", A)
    assert rv.history(LIB, RID) == []


def test_untouched_fields_follow_library_file():
    _publish(8.5)
    assert set(rv.history(LIB, RID)[0]["fields"]) == {"value"}
    assert next(r for r in rules._load(_files(), today=date.today()) if r["id"] == RID)["clause"] == _base()["clause"]


def test_second_validated_edit_keeps_the_first():
    _publish(8.5)
    v = rv.propose(LIB, RID, _base(), {"title": "New title"}, "retitle", A)
    rv.submit(LIB, RID, v["version"], A)
    rv.validate(LIB, RID, v["version"], B)
    r = _row()
    assert r["value"] == 8.5 and r["title"] == "New title" and r["rule_version"] == 2
    h = rv.history(LIB, RID)
    assert h[0]["fields"] == {"value": 8.5, "title": "New title"}  # snapshot of overrides
    assert set(h[0]["before"]) == {"title"}  # only what this version changed
    assert h[1]["before"] == {"value": 9.0} and h[1]["status"] == "superseded"


def test_validating_effective_now_cancels_pending_future_version():
    _publish(8.5)
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    _publish(8.0, effective_from=tomorrow)
    assert [h["status"] for h in rv.history(LIB, RID)] == ["validated", "validated"]
    _publish(7.5)
    assert [h["status"] for h in rv.history(LIB, RID)] == ["validated", "superseded", "superseded"]
    assert _value(date.today() + timedelta(days=2)) == 7.5


def test_stale_expected_log_conflicts_and_matching_succeeds():
    v = _propose(8.5)
    seen = len(v["log"])
    rv.propose(LIB, RID, _base(), {"value": 8.4}, "drafter edits again", A)
    with pytest.raises(rv.StateError):
        rv.submit(LIB, RID, v["version"], A, expected_log=seen)
    cur = len(rv.history(LIB, RID)[0]["log"])
    s = rv.submit(LIB, RID, v["version"], A, expected_log=cur)
    with pytest.raises(rv.StateError):
        rv.validate(LIB, RID, v["version"], B, expected_log=len(s["log"]) - 1)
    with pytest.raises(rv.StateError):
        rv.reject(LIB, RID, v["version"], B, "no", expected_log=len(s["log"]) - 1)
    assert rv.validate(LIB, RID, v["version"], B, expected_log=len(s["log"]))["status"] == "validated"


def test_effective_from_none_clears_and_omitted_keeps():
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    _propose(8.5, effective_from=tomorrow)
    assert rv.propose(LIB, RID, _base(), {"value": 8.4}, "keep", A)["effective_from"] == tomorrow
    assert rv.propose(LIB, RID, _base(), {"value": 8.3}, "clear", A, effective_from=None)["effective_from"] is None
