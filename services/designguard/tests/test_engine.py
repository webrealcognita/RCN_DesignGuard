import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import engine, extraction
from app.exprs import MissingInput, eval_expr
from app.main import app

ROOT = Path(__file__).resolve().parent.parent
CASES = json.loads((ROOT / "samples" / "test_cases.json").read_text())


def by_rule(results):
    return {f["rule_id"]: f["status"] for f in results["findings"]}


def test_expression_evaluator():
    assert eval_expr("1 + 0.3 * max(0, min(h, 6.9) - 3.6)", {"h": 6.1}) == pytest.approx(1.75)
    with pytest.raises(MissingInput):
        eval_expr("h + 1", {"h": None})
    with pytest.raises(ValueError):
        eval_expr("__import__('os')", {})


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_fictional_cases(case):
    p = {"id": "test", "files": [], "manual": case["manual"], **case["project"]}
    r = engine.assess(p, {})
    got = by_rule(r)
    for rule_id, status in case["expect"].items():
        assert got.get(rule_id) == status, f"{rule_id}: expected {status}, got {got.get(rule_id)}"
    if case.get("expect_no_fail"):
        assert r["summary"]["FAIL"] == 0
    for rule_id in case.get("expect_na", []):
        assert rule_id in {x["rule_id"] for x in r["not_applicable"]}
    assert r["outcome"] != "NO_BREACHES" or r["summary"]["VERIFY"] == 0


def test_training_drawing_end_to_end():
    ex = extraction.extract(ROOT / "samples" / "RCN_training_drawings.pdf")
    p = {"id": "t", "state": "VIC", "council": "sample-city-council", "zone": "GRZ1", "overlays": ["BMO"],
         "estate": "riverbend-estate", "client": "demo-builder", "manual": {},
         "files": [{"name": "d.pdf", "measures": ex["measures"]}]}
    r = engine.assess(p, {"d.pdf": ex["page_text"]})
    got = by_rule(r)
    assert got["RB-3.1"] == "FAIL" and got["RB-4.1"] == "FAIL" and got["DB-02"] == "FAIL"
    assert got["VIC-A10"] == "REVIEW"
    assert got["SCC-H-01"] == "VERIFY" and got["SYS-CONFLICT"] == "VERIFY"  # 8.6 m vs 9.4 m
    assert got["VIC-BAL"] == "VERIFY" and got["RB-6.1"] == "VERIFY"
    assert r["outcome"] == "ACTION_REQUIRED"
    # manual confirmation resolves the rule but keeps the drawing conflict flagged
    p["manual"] = {"building_height_m": 9.4}
    got = by_rule(engine.assess(p, {"d.pdf": ex["page_text"]}))
    assert got["SCC-H-01"] == "FAIL" and got["SYS-CONFLICT"] == "VERIFY"


def test_api_flow():
    c = TestClient(app)
    p = c.post("/api/demo").json()
    pid = p["id"]
    try:
        assert c.post(f"/api/projects/{pid}/assess").json()["outcome"] == "ACTION_REQUIRED"
        assert c.get(f"/api/projects/{pid}/report.pdf").content[:4] == b"%PDF"
        assert "finding_id" in c.get(f"/api/projects/{pid}/report.csv").text
        fid = p["files"][0]["id"]
        assert c.get(f"/api/projects/{pid}/annotated/{fid}.pdf").content[:4] == b"%PDF"
        dxf = (ROOT / "samples" / "RCN_training_site.dxf").read_bytes()
        rec = c.post(f"/api/projects/{pid}/files", files={"file": ("site.dxf", dxf)}).json()
        assert rec["measures"]["front_setback_m"][0]["value"] == 5.0
        assert c.post(f"/api/projects/{pid}/files", files={"file": ("x.exe", b"MZ")}).status_code == 400
        assert c.get("/api/projects/../../etc").status_code == 404
    finally:
        c.delete(f"/api/projects/{pid}")


def test_other_council_estate_client_are_kept_and_bring_no_rules():
    """A council, estate or client typed under "Other" has no library: it is stored and named, and adds no rules."""
    c = TestClient(app)
    base = {"name": "Other test", "state": "VIC", "council": "", "estate": "", "client": ""}
    pid = c.post("/api/projects", json=base).json()["id"]
    try:
        before = c.get(f"/api/projects/{pid}/rules").json()
        p = c.put(f"/api/projects/{pid}", json=base | {"council_other": "Shire of Nowhere", "estate_other": "Hilltop Rise",
                                                         "client_other": "New Builder"}).json()
        assert (p["council_other"], p["estate_other"], p["client_other"]) == ("Shire of Nowhere", "Hilltop Rise", "New Builder")
        assert c.get(f"/api/projects/{pid}/rules").json() == before
        assert c.post(f"/api/projects/{pid}/assess").status_code == 200
        assert c.get(f"/api/projects/{pid}/report.pdf").content[:4] == b"%PDF"
        assert c.put(f"/api/projects/{pid}", json=base | {"client_other": "x" * 121}).status_code == 422
    finally:
        c.delete(f"/api/projects/{pid}")


def test_action_tracking_needs_named_signoff():
    c = TestClient(app)
    pid = c.post("/api/demo").json()["id"]
    try:
        r = c.post(f"/api/projects/{pid}/assess").json()
        fid = next(f["fid"] for f in r["findings"] if f["status"] == "FAIL")
        a = c.post(f"/api/projects/{pid}/actions", json={"fid": fid, "owner": "Drafter"}).json()
        assert a["status"] == "Open" and a["rule_id"]
        url = f"/api/projects/{pid}/actions/{a['id']}"
        assert c.put(url, json={"status": "Closed"}).status_code == 422
        assert c.put(url, json={"status": "Closed", "signed_off_by": "J Reviewer"}).json()["status"] == "Closed"
        assert any(x["id"] == a["id"] for x in c.get("/api/actions").json())
        assert c.get("/api/rules").json()
    finally:
        c.delete(f"/api/projects/{pid}")


DEMO_PROJECT = {"state": "VIC", "council": "sample-city-council", "zone": "GRZ1", "overlays": [],
                "estate": "riverbend-estate", "client": "demo-builder"}
# demo ref -> expected status per rule (estate/council rules are training libraries = validated; state VIC is draft)
DEMO_EXPECT = {
    "A1-0101-26": {"RB-3.1": "FAIL", "SCC-S-01": "PASS", "VIC-A2-1": "VERIFY"},
    "A1-0102-26": {"SCC-H-01": "FAIL", "VIC-GRZ-H": "PASS"},
    "A1-0103-26": {"RB-2.4": "FAIL", "VIC-A5": "PASS"},
    "A1-0104-26": {"SCC-H-01": "VERIFY", "VIC-GRZ-H": "VERIFY"},
    "A1-0105-26": {"SYS-CONFLICT": "VERIFY", "RB-2.4": "VERIFY"},
    "A1-0106-26": {"DB-02": "FAIL", "DB-04": "VERIFY"},
    "A1-0107-26": {"VIC-A5": "PASS", "VIC-A2-1": "VERIFY"},
}


@pytest.mark.parametrize("ref", list(DEMO_EXPECT))
def test_demo_cases_produce_expected_statuses(ref):
    pdf = ROOT / "samples" / "demo" / f"{ref}.pdf"
    ex = extraction.extract(pdf)
    p = {"id": ref, "manual": {}, "files": [{"name": pdf.name, "measures": ex["measures"]}], **DEMO_PROJECT}
    r = engine.assess(p, {pdf.name: ex["page_text"]})
    got = by_rule(r)
    for rule_id, status in DEMO_EXPECT[ref].items():
        assert got.get(rule_id) == status, f"{ref} {rule_id}: expected {status}, got {got.get(rule_id)}"
    if ref == "A1-0107-26":
        # VIC-A2-1 is always VERIFY (a zone schedule street setback is not recorded), and the drawing shows no
        # garden area or private open space (VERIFY, never PASS), so the clean package reads "Review required".
        assert r["outcome"] == "REVIEW_REQUIRED"
        assert r["summary"]["FAIL"] == r["summary"]["REVIEW"] == 0 and r["summary"]["VERIFY"] == 3
        assert {f["rule_id"] for f in r["findings"] if f["status"] == "VERIFY"} == {
            "VIC-A2-1", "VIC-A3-2-POS", "VIC-GRZ-GARDEN"}
    else:
        assert r["outcome"] != "NO_BREACHES"
    assert "compliant" not in r["outcome_text"].lower()


def _setback_rule(**kw):
    return {"id": "T-SB", "title": "Street setback", "type": "min", "measure": "front_setback_m", "value": 6,
            "on_breach": "VERIFY", "severity": "high", "clause": "Standard X", "validated": True,
            "explanation": "The minimum depends on the abutting buildings.", "pass_note": "6 m is the largest minimum.",
            "verify_action": "Confirm the abutting setbacks.", "corrective_action": "Move the building back.", **kw}


def _front(v):
    return {"front_setback_m": {"label": "Front setback", "unit": "m", "value": v, "source": "manual", "evidence": []}}


@pytest.mark.parametrize("validated", [True, False])
def test_on_breach_verify_never_fails_or_reviews(validated):
    f = engine.evaluate_rule(_setback_rule(validated=validated), _front(5.0), {})
    assert f["status"] == "VERIFY"
    assert "abutting buildings" in f["explanation"] and "5 m" in f["explanation"]
    assert f["corrective_action"] == "Confirm the abutting setbacks."


def test_on_breach_verify_passes_at_limit_with_note_and_missing_is_verify():
    f = engine.evaluate_rule(_setback_rule(), _front(6.0), {})
    assert f["status"] == "PASS" and "6 m is the largest minimum." in f["explanation"]
    assert engine.evaluate_rule(_setback_rule(), _front(None), {})["status"] == "VERIFY"


@pytest.mark.parametrize("v", [4.0, 6.0, 9.0])
def test_on_pass_verify_is_never_pass(v):
    f = engine.evaluate_rule(_setback_rule(on_pass="VERIFY"), _front(v), {})
    assert f["status"] == "VERIFY" and f["corrective_action"] == "Confirm the abutting setbacks."
    assert "cannot be confirmed" in f["explanation"] and "abutting buildings" in f["explanation"]
