import json

import pytest

from app import gate, rule_versions as rv, rules

A = {"id": "u-a", "name": "Dana Drafter (training)"}


@pytest.mark.parametrize("expected,actual,verdict", [
    ("FAIL", "PASS", "false_pass"), ("VERIFY", "PASS", "false_pass"), ("REVIEW", "PASS", "false_pass"),
    ("PASS", "FAIL", "false_alarm"), ("PASS", "REVIEW", "false_alarm"),
    ("FAIL", "REVIEW", "downgraded"), ("FAIL", "VERIFY", "downgraded"),
    ("FAIL", None, "missed"), ("PASS", None, "missed"),
    ("REVIEW", "REVIEW", "match"), ("PASS", "PASS", "match"),
])
def test_classify_table(expected, actual, verdict):
    assert gate.classify(expected, actual) == verdict


def test_run_on_shipped_sets_meets_gate():
    run = gate.run("Tester")
    s = run["summary"]
    assert s["gate_met"] is True and s["false_passes"] == 0 and s["missed"] == 0 and s["errors"] == 0
    assert s["cases"] >= 13
    assert {c["kind"] for c in run["cases"]} == {"manual", "drawing"}
    assert sum(1 for c in run["cases"] if c["kind"] == "drawing") == 9
    assert set(s) == {"cases", "checks", "matches", "false_passes", "missed", "false_alarms", "downgraded",
                      "errors", "catch_rate", "gate_met"}
    assert s["catch_rate"] == 1.0
    assert [r["id"] for r in gate.list_runs()] == [run["id"]]
    assert "cases" not in gate.list_runs()[0]
    assert gate.get_run(run["id"])["summary"] == s


def test_missing_pdf_records_error(tmp_path):
    demo = tmp_path / "expected.json"
    demo.write_text(json.dumps([{"name": "Gone", "pdf": "nope.pdf", "project": {"state": "VIC", "zone": "GRZ1"},
                                 "expect": {"SCC-H-01": "FAIL"}}]))
    empty = tmp_path / "cases.json"
    empty.write_text("[]")
    run = gate.run("Tester", cases_path=empty, demo_path=demo)
    assert run["cases"][0]["error"]
    assert run["summary"]["errors"] == 1 and run["summary"]["gate_met"] is False
    assert gate.get_run(run["id"])["summary"]["errors"] == 1


def test_draft_edit_shows_as_false_pass(tmp_path):
    lib = next(r["library_id"] for r in rules.load_all() if r["id"] == "VIC-A5")
    cases = tmp_path / "cases.json"
    cases.write_text(json.dumps([{
        "name": "Coverage over the state limit", "manual": {"site_area_m2": 500, "building_footprint_m2": 320},
        "project": {"state": "VIC", "zone": "NRZ1", "overlays": []}, "expect": {"VIC-A5": "REVIEW"}}]))  # NRZ max 60%
    demo = tmp_path / "expected.json"
    demo.write_text("[]")
    first = gate.run("Tester", cases_path=cases, demo_path=demo)
    assert first["summary"]["matches"] == 1
    base = next(r for r in rules.load_all() if r["id"] == "VIC-A5")
    rv.propose(lib, "VIC-A5", base, {"value": 70}, "raise limit", A, None)  # draft rule: 64% now passes
    second = gate.run("Tester", cases_path=cases, demo_path=demo)
    assert second["cases"][0]["checks"][0]["actual"] == "PASS"
    assert second["summary"]["false_passes"] == 1 and second["summary"]["gate_met"] is False


def test_api_run_and_fetch(platform):
    r = platform.post("/api/accuracy/runs")
    assert r.status_code == 200
    run = r.json()
    got = platform.get(f"/api/accuracy/runs/{run['id']}").json()
    assert got["summary"] == run["summary"]
    assert [x["id"] for x in platform.get("/api/accuracy/runs").json()] == [run["id"]]
    assert platform.get("/api/accuracy/runs/9999").status_code == 404
    assert any(a["kind"] == "accuracy_run" for a in platform.get("/api/activity").json())


def test_repeated_rule_id_keeps_most_severe_status():
    f = lambda status, m: {"rule_id": "SYS-CONFLICT", "status": status, "measure": m}
    case = {"expect": {"SYS-CONFLICT": "VERIFY"}}
    for order in ([f("VERIFY", "site_area_m2"), f("PASS", "x")], [f("PASS", "x"), f("VERIFY", "site_area_m2")]):
        (check,) = gate._checks(case, {"findings": order})
        assert check["actual"] == "VERIFY" and check["verdict"] == "match"
    (check,) = gate._checks({"expect": {"SYS-CONFLICT": "FAIL"}}, {"findings": [f("FAIL", "a"), f("PASS", "b")]})
    assert check["actual"] == "FAIL"
