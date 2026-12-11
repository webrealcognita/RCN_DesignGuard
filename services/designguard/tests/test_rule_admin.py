"""Compliance database: new editable fields, add rule, archive, re-verify, stale protection, value_by, building class."""
from datetime import date, timedelta

import pytest
import sqlalchemy as sa

from app import activity, db, engine, rule_versions as rv, rules, sources

A = {"id": "u-a", "name": "Dana Drafter (training)"}
B = {"id": "u-b", "name": "Riley Reviewer (training)"}
VIEW, EDIT, VALIDATE = "designguard.view", "designguard.rules.edit", "designguard.rules.validate"
LIB = "designguard.library.view"
SRC = {"id": "vpp-test", "title": "VPP test source (fictional)", "issuer": "Test (fictional)", "jurisdiction": "VIC",
       "edition": "Amendment T1"}
# Site coverage 70 %: over 60 (NRZ), over 65 (GRZ), at 70 (RGZ).
COVERAGE_70 = {"site_area_m2": 500, "building_footprint_m2": 350}


@pytest.fixture
def src():
    return sources.create(SRC, A)


def _rule(rule_id, lib="VIC"):
    return next(r for r in rules.load_all() if r["id"] == rule_id and r["library_id"] == lib)


def _publish(changes, lib="VIC", rule_id="VIC-A5", today=None, author=A, validator=B):
    v = rv.propose(lib, rule_id, _rule(rule_id, lib), changes, "change", author)
    rv.submit(lib, rule_id, v["version"], author)
    return rv.validate(lib, rule_id, v["version"], validator, today=today)


def _assess(rule_id, manual=None, **project):
    p = {"id": "t", "files": [], "manual": manual or {}, "state": "VIC", "zone": "GRZ1", "overlays": []} | project
    res = engine.assess(p, {})
    return next((f for f in res["findings"] if f["rule_id"] == rule_id), None), res


# ---------------------------------------------------------------- field validation
@pytest.mark.parametrize("changes", [
    {"source_id": "not-registered"},
    {"edition": ""},
    {"edition": "x" * 201},
    {"applies_when": {"colour": ["red"]}},
    {"applies_when": {"zone": "GRZ1"}},
    {"applies_when": {"zone": []}},
    {"value_by": {"key": "zone"}},
    {"value_by": {"key": "colour", "values": {"GRZ*": 65}}},
    {"value_by": {"key": "zone", "values": {}}},
    {"value_by": {"key": "zone", "values": {"GRZ*": "65"}}},
    {"value_by": {"key": "zone", "values": {"GRZ*": 65}}, "value": 60},
    {"archived": "yes"},
])
def test_bad_new_field_values_rejected(src, changes):
    with pytest.raises(ValueError):
        rv.propose("VIC", "VIC-A5", _rule("VIC-A5"), changes, "change", A)


def test_value_by_on_non_numeric_rule_rejected(src):
    with pytest.raises(ValueError):
        rv.propose("VIC", "VIC-A10", _rule("VIC-A10"), {"value_by": {"key": "zone", "values": {"GRZ*": 1}}}, "c", A)


def test_new_fields_accepted_and_editable(src):
    assert {"source_id", "edition", "applies_when", "value_by", "archived"} <= set(rv.editable_for(_rule("VIC-A5")))
    assert "value_by" not in rv.editable_for(_rule("VIC-A10"))
    v = rv.propose("VIC", "VIC-A5", _rule("VIC-A5"),
                   {"source_id": "vpp-test", "edition": "Amendment T1", "applies_when": {"building_class": ["1a"]}},
                   "cite source", A)
    assert v["fields"]["source_id"] == "vpp-test"
    r = _rule("VIC-A5")
    assert r["source_id"] == "vpp-test" and r["source_ref"]["title"] == SRC["title"]
    assert r["source_ref"]["status"] == "current" and r["edition"] == "Amendment T1"


def test_value_by_clears_value_and_back(src):
    r = _rule("VIC-A5")  # the library file gives VIC-A5 limits by zone (Table A2-5)
    zones = r["value_by"]
    assert r.get("value") is None and zones["values"]["GRZ*"] == 65
    v = rv.propose("VIC", "VIC-A5", r, {"value": 61}, "one value", A)
    assert v["fields"]["value"] == 61 and v["fields"]["value_by"] is None
    assert v["log"][-1]["before"]["value_by"] == zones
    r = _rule("VIC-A5")
    assert r["value"] == 61 and r["value_by"] is None
    v = rv.propose("VIC", "VIC-A5", r, {"value_by": {"key": "zone", "values": {"GRZ*": 66}}}, "zones again", A)
    assert v["fields"]["value"] is None and v["fields"]["value_by"]["values"] == {"GRZ*": 66}


# ---------------------------------------------------------------- value_by in the engine
ZONES = {"key": "zone", "values": {"NRZ*": 60, "GRZ*": 65, "RGZ*": 70, "GRZ2": 66}}


def test_value_by_resolves_by_zone(src):
    rv.propose("VIC", "VIC-A5", _rule("VIC-A5"), {"value_by": ZONES}, "zones", A)
    f, _ = _assess("VIC-A5", COVERAGE_70, zone="RGZ1")
    assert f["status"] == "PASS" and "70%" in f["requirement"] and "zone RGZ1" in f["explanation"]
    f, _ = _assess("VIC-A5", COVERAGE_70, zone="grz1")
    assert f["status"] == "REVIEW" and f["requirement"] == "max. 65%"
    f, _ = _assess("VIC-A5", COVERAGE_70, zone="GRZ2")
    assert f["requirement"] == "max. 66%"  # an exact pattern beats a wildcard


@pytest.mark.parametrize("zone", ["", "LDRZ"])
def test_value_by_unknown_zone_is_verify(src, zone):
    rv.propose("VIC", "VIC-A5", _rule("VIC-A5"), {"value_by": ZONES}, "zones", A)
    f, _ = _assess("VIC-A5", {"site_area_m2": 500, "building_footprint_m2": 100}, zone=zone)
    assert f["status"] == "VERIFY"
    assert "The limit depends on the zone" in f["explanation"] and f["corrective_action"].startswith("Set the zone")
    for k in ("rule_id", "clause", "requirement", "actual", "location", "explanation", "corrective_action"):
        assert f.get(k), k


def test_validated_value_by_rule_fails_only_with_known_zone(src):
    _publish({"value_by": ZONES, "source_id": "vpp-test"})
    assert _assess("VIC-A5", COVERAGE_70, zone="GRZ1")[0]["status"] == "FAIL"
    assert _assess("VIC-A5", COVERAGE_70, zone="")[0]["status"] == "VERIFY"


# ---------------------------------------------------------------- building class / type
def test_building_class_unknown_still_applies(src):
    _publish({"applies_when": {"building_class": ["1a"], "building_type": ["single-dwelling"]}})  # drafts do not narrow
    assert _assess("VIC-A5", COVERAGE_70)[0] is not None
    assert _assess("VIC-A5", COVERAGE_70, building_class="1a", building_type="single-dwelling")[0] is not None
    f, res = _assess("VIC-A5", COVERAGE_70, building_class="2")
    assert f is None and any(n["rule_id"] == "VIC-A5" for n in res["not_applicable"])


def test_meta_lists_building_class_and_type(platform_as):
    m = platform_as([VIEW, LIB]).get("/api/meta").json()
    assert "1a" in m["building_classes"] and "10c" in m["building_classes"]
    assert m["building_types"] == ["single-dwelling", "small-second-dwelling", "two-or-more-dwellings", "other"]
    assert m["rule_types"] == ["min", "max", "text_present"]
    assert "VIC" in [lib["id"] for lib in m["rule_libraries"]]


def test_project_accepts_building_class_and_type(platform):
    p = platform.post("/api/projects", json={"state": "VIC", "job_ref": "A1-0001-26", "building_class": "1a",
                                             "building_type": "single-dwelling"}).json()
    assert p["building_class"] == "1a" and p["building_type"] == "single-dwelling"
    assert platform.post("/api/projects", json={"state": "VIC", "job_ref": "A1-0002-26",
                                                "building_class": "11"}).status_code == 422


# ---------------------------------------------------------------- add a rule
NEW = {"id": "VIC-T-01", "title": "Test front setback (fictional)", "type": "min", "measure": "front_setback_m",
       "value": 4, "clause": "Test clause 1 (fictional)", "source_id": "vpp-test",
       "corrective_action": "Increase the front setback.", "severity": "medium"}


def _create(rule=None, by=A, lib="VIC"):
    return rv.create_rule(lib, rule or NEW, "new rule", by, {r["id"] for r in rules.load_all()})


def test_create_rule_is_draft_then_validated_by_other_person(src):
    v = _create()
    assert v["version"] == 1 and v["status"] == "draft" and v["log"][0]["action"] == "create"
    r = _rule("VIC-T-01")
    assert r["validated"] is False and r["db_only"] is True and r["layer"] == "state" and r["value"] == 4
    assert _assess("VIC-T-01", {"front_setback_m": 3})[0]["status"] == "REVIEW"
    rv.submit("VIC", "VIC-T-01", 1, A)
    with pytest.raises(PermissionError):
        rv.validate("VIC", "VIC-T-01", 1, A)
    rv.validate("VIC", "VIC-T-01", 1, B)
    assert _rule("VIC-T-01")["validated"] is True
    assert _assess("VIC-T-01", {"front_setback_m": 3})[0]["status"] == "FAIL"


@pytest.mark.parametrize("bad", [
    {"id": "vic-lower"}, {"id": "VIC-A5"}, {"type": "required"}, {"measure": "nope"}, {"value": None},
    {"value": float("inf")}, {"source_id": "not-registered"}, {"severity": "urgent"}, {"clause": ""},
    {"corrective_action": ""}, {"colour": "red"},
    {"value_by": {"key": "zone", "values": {"GRZ*": 5}}},  # both value and value_by
])
def test_create_rule_validation(src, bad):
    with pytest.raises((ValueError, rv.StateError)):
        _create(NEW | bad)


def test_create_text_present_rule_needs_patterns(src):
    tp = {k: v for k, v in NEW.items() if k not in ("measure", "value")} | {"id": "VIC-T-02", "type": "text_present"}
    with pytest.raises(ValueError):
        _create(tp)
    with pytest.raises(ValueError):
        _create(tp | {"patterns": ["(unclosed"]})
    _create(tp | {"patterns": [r"\bBAL\b"]})
    assert _assess("VIC-T-02")[0]["status"] == "VERIFY"


def test_create_rule_id_unique_across_libraries(src):
    _create()
    with pytest.raises(rv.StateError):
        _create(lib="ncc-candidates")


def test_create_rule_api(platform_as, src):
    editor = platform_as([VIEW, LIB, EDIT], "Dana", "u-d")
    validator = platform_as([VIEW, LIB, EDIT, VALIDATE], "Riley", "u-r")
    assert platform_as([VIEW, LIB]).post("/api/rules/VIC", json={"rule": NEW, "note": "n"}).status_code == 403
    assert editor.post("/api/rules/NOPE", json={"rule": NEW, "note": "n"}).status_code == 404
    assert editor.post("/api/rules/VIC", json={"rule": NEW | {"type": "x"}, "note": "n"}).status_code == 422
    r = editor.post("/api/rules/VIC", json={"rule": NEW, "note": "New setback rule"})
    assert r.status_code == 200 and r.json()["status"] == "draft"
    assert editor.post("/api/rules/VIC", json={"rule": NEW, "note": "again"}).status_code == 409
    d = editor.get("/api/rules/VIC/VIC-T-01").json()
    assert d["file_rule"] is None and d["rule"]["db_only"] is True
    row = next(x for x in editor.get("/api/rules").json() if x["id"] == "VIC-T-01")
    assert row["validated"] is False and row["source_id"] == "vpp-test"
    editor.post("/api/rules/VIC/VIC-T-01/versions/1/submit", json={})
    assert validator.post("/api/rules/VIC/VIC-T-01/versions/1/validate", json={}).status_code == 200
    assert any("created VIC-T-01" in a["text"] for a in activity.recent())


# ---------------------------------------------------------------- archive
def test_archive_needs_validation_then_rule_not_applied(src):
    rv.propose("VIC", "VIC-A5", _rule("VIC-A5"), {"archived": True}, "withdrawn", A)
    assert not _rule("VIC-A5").get("archived")  # a draft archive changes nothing
    assert _assess("VIC-A5", COVERAGE_70)[0] is not None
    rv.submit("VIC", "VIC-A5", 1, A)
    rv.validate("VIC", "VIC-A5", 1, B)
    assert _rule("VIC-A5")["archived"] is True  # still listed in the library
    f, res = _assess("VIC-A5", COVERAGE_70)
    assert f is None and all(n["rule_id"] != "VIC-A5" for n in res["not_applicable"])


# ---------------------------------------------------------------- stale protection
def test_superseded_source_makes_validated_rule_review(src):
    _publish({"source_id": "vpp-test"})
    r = _rule("VIC-A5")
    assert r["stale"] is False and r["last_verified_on"] == date.today().isoformat()
    assert _assess("VIC-A5", COVERAGE_70)[0]["status"] == "FAIL"
    sources.create(SRC | {"id": "vpp-test-2", "edition": "Amendment T2"}, A)
    sources.supersede("vpp-test", B, "vpp-test-2", "replaced")
    r = _rule("VIC-A5")
    assert r["stale"] is True and "was replaced by" in r["stale_reason"]
    f, res = _assess("VIC-A5", COVERAGE_70)
    assert f["status"] == "REVIEW" and f["stale"] is True and "was replaced by" in f["explanation"]
    assert res["rules_validated"] == 0
    assert "compliant" not in f["explanation"].lower()


def test_old_verification_makes_rule_stale(src, monkeypatch):
    _publish({"source_id": "vpp-test"}, today=date.today() - timedelta(days=400))
    r = _rule("VIC-A5")
    assert r["stale"] is True and r["stale_reason"].startswith("Not verified since")
    assert _assess("VIC-A5", COVERAGE_70)[0]["status"] == "REVIEW"
    monkeypatch.setenv("DG_RULE_VERIFY_MAX_DAYS", "500")
    assert _rule("VIC-A5")["stale"] is False


def test_unregistered_source_makes_validated_rule_stale(src, monkeypatch):
    _publish({"source_id": "vpp-test"})
    monkeypatch.setattr(sources, "fetch_all", lambda: {})
    assert _rule("VIC-A5")["stale"] is True


def test_training_library_exempt_from_stale(src):
    _publish({"value": 8.5}, lib="sample-city-council", rule_id="SCC-H-01", today=date.today() - timedelta(days=4000))
    r = _rule("SCC-H-01", lib="sample-city-council")
    assert r["stale"] is False and r["validated"] is True


# ---------------------------------------------------------------- re-verify
def test_verify_refreshes_and_unstales(src):
    _publish({"source_id": "vpp-test"}, today=date.today() - timedelta(days=400))
    assert _rule("VIC-A5")["stale"] is True
    with pytest.raises(PermissionError):
        rv.verify("VIC", "VIC-A5", _rule("VIC-A5"), A, "checked")  # wrote the content
    with pytest.raises(ValueError):
        rv.verify("VIC", "VIC-A5", _rule("VIC-A5"), B, "")
    v = rv.verify("VIC", "VIC-A5", _rule("VIC-A5"), B, "Checked against Amendment T1")
    assert v["verified_by"] == B["name"] and v["log"][-1]["action"] == "verify"
    r = _rule("VIC-A5")
    assert r["stale"] is False and r["last_verified_on"] == date.today().isoformat() and r["last_verified_by"] == B["name"]


def test_verify_refused_without_live_version_or_current_source(src):
    with pytest.raises(rv.StateError):
        rv.verify("VIC", "VIC-A5", _rule("VIC-A5") | {"source_id": "vpp-test"}, B, "n")
    _publish({"value": 61})
    with pytest.raises(ValueError):
        rv.verify("VIC", "VIC-A5", _rule("VIC-A5"), B, "no source")
    _publish({"source_id": "vpp-test"})
    sources.create(SRC | {"id": "vpp-test-2"}, A)
    sources.supersede("vpp-test", B, "vpp-test-2", "replaced")
    with pytest.raises(rv.StateError):
        rv.verify("VIC", "VIC-A5", _rule("VIC-A5"), B, "n")


def test_verify_api(platform_as, src):
    _publish({"source_id": "vpp-test"}, author={"id": "u-d", "name": "Dana"}, validator={"id": "u-x", "name": "Xan"})
    editor = platform_as([VIEW, LIB, EDIT], "Dana", "u-d")
    validator = platform_as([VIEW, LIB, EDIT, VALIDATE], "Riley", "u-r")
    url = "/api/rules/VIC/VIC-A5/verify"
    assert editor.post(url, json={"note": "n"}).status_code == 403
    d = validator.get("/api/rules/VIC/VIC-A5").json()
    assert d["verify"]["allowed"] is True
    assert validator.post(url, json={"note": "n", "expected_log": 0}).status_code == 409
    seen = len(d["versions"][0]["log"])
    r = validator.post(url, json={"note": "Checked", "expected_log": seen})
    assert r.status_code == 200 and r.json()["verified_by"] == "Riley"
    assert any(a["kind"] == "rule_change" and "re-verified VIC-A5" in a["text"] for a in activity.recent())


def test_gate_fingerprint_changes_when_a_rule_turns_stale(src):
    from app import gate
    _publish({"source_id": "vpp-test"})
    before = gate.fingerprint()
    sources.create(SRC | {"id": "vpp-test-2"}, A)
    sources.supersede("vpp-test", B, "vpp-test-2", "replaced")
    assert gate.fingerprint() != before


# ---------------------------------------------------------------- review fixes C1, I1, I2
def test_future_dated_only_version_of_new_rule_is_not_assessed_but_listed(src):
    _create()
    rv.submit("VIC", "VIC-T-01", 1, A)
    rv.validate("VIC", "VIC-T-01", 1, B)
    future = date.today() + timedelta(days=60)  # version 1 validated with a future "takes effect on"
    with db.get_engine().begin() as c:
        c.execute(sa.update(db.rule_versions).where(db.rule_versions.c.rule_id == "VIC-T-01")
                  .values(effective_from=future))
    f, res = _assess("VIC-T-01", {"front_setback_m": 3})  # no KeyError
    assert f is None and res["findings"]
    listed = _rule("VIC-T-01")  # still on the rule library page
    assert listed["db_only"] and listed["validated"] is False and listed["value"] == 4


def test_rule_without_type_gives_verify_configuration_error():
    f = engine.evaluate_rule({"id": "X-1", "title": "x", "clause": "c"}, {}, {})
    assert f["status"] == "VERIFY" and "Rule configuration error" in f["explanation"]
    for k in ("rule_id", "clause", "requirement", "actual", "explanation", "corrective_action"):
        assert f.get(k), k  # location is added with the rest of the finding in assess()


def test_edition_of_cited_source_cannot_be_edited_in_place(src):
    _publish({"source_id": "vpp-test"})
    with pytest.raises(sources.StateError, match="Add the new edition as a new source and mark this one superseded"):
        sources.update("vpp-test", {"edition": "Amendment T2"}, A)
    assert sources.get("vpp-test")["edition"] == "Amendment T1"
    assert sources.update("vpp-test", {"notes": "typo fix", "edition": "Amendment T1"}, A)["notes"] == "typo fix"


def test_edition_of_uncited_source_and_other_fields_stay_editable(src):
    s = sources.update("vpp-test", {"edition": "Amendment T3", "title": "VPP test source v3 (fictional)"}, A)
    assert s["edition"] == "Amendment T3"
    _publish({"source_id": "vpp-test"})
    assert sources.update("vpp-test", {"title": "Renamed (fictional)", "notes": "n"}, A)["title"] == "Renamed (fictional)"


def test_edition_refusal_api_is_409(platform_as, src):
    _publish({"source_id": "vpp-test"})
    editor = platform_as([VIEW, LIB, EDIT], "Dana", "u-d")
    r = editor.patch("/api/sources/vpp-test", json={"changes": {"edition": "Amendment T2"}})
    assert r.status_code == 409 and "new source" in r.json()["detail"]


def test_draft_applies_when_is_held_on_draft_library_file_rule(src):
    rv.propose("VIC", "VIC-A5", _rule("VIC-A5"), {"applies_when": {"zone": ["XX"]}}, "c", A)
    f, res = _assess("VIC-A5", COVERAGE_70)
    assert f is not None and not any(n["rule_id"] == "VIC-A5" for n in res["not_applicable"])
    rv.submit("VIC", "VIC-A5", 1, A)
    rv.validate("VIC", "VIC-A5", 1, B)
    f, res = _assess("VIC-A5", COVERAGE_70)
    assert f is None and any(n["rule_id"] == "VIC-A5" for n in res["not_applicable"])


def test_draft_applies_when_applies_to_new_rule(src):
    _create(NEW | {"applies_when": {"zone": ["XX"]}})
    f, res = _assess("VIC-T-01", {"front_setback_m": 3})
    assert f is None and any(n["rule_id"] == "VIC-T-01" for n in res["not_applicable"])
