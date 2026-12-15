"""Land-to-Home engine API: ranges, assessments, staleness, provenance, links, AI note, batch, permissions."""
import time

import pytest

from app import ai_client, links
from app.common import Problem

PRODUCT = {"name": "Real 180", "type": "Single family", "width": 10, "depth": 18, "area": 180, "height": 4.6,
           "storeys": 1, "beds": 3, "base": 300000, "living": "rear", "mirror": True, "mirrorCost": 1200}


def training(c, title="Lot 12 demo"):
    r = c.post("/api/assessments", json={"title": title, "training": True})
    assert r.status_code == 201, r.text
    return r.json()


def put(c, a, **changes):
    body = {"expected_version": a["version"], "title": a["title"], "client": a["client"],
            "catalogue_id": a["catalogue_id"], "doc": a["doc"]} | changes
    return c.put(f"/api/assessments/{a['id']}", json=body)


def post(c, a, path, **body):
    return c.post(f"/api/assessments/{a['id']}/{path}", json={"expected_version": a["version"], **body})


def test_training_flow_end_to_end(client):
    a = training(client)
    assert a["training"] and a["title"].endswith("(training)") and a["catalogue"]["training"]
    a = post(client, a, "run").json()
    res = a["result"]
    assert res["catalogue"]["name"].endswith("(fictional)") and not a["result_stale"]
    fits = [r for r in res["results"] if r["best"]]
    assert fits and all(r["failures"] for r in res["results"] if not r["best"])
    assert any(r["best"]["earthworks"] for r in fits), "training lot has levels: earthworks are priced"
    assert a["summary"]["headline"]
    a = post(client, a, "choose", product=fits[0]["product"]["name"]).json()
    assert a["chosen"]["name"] == fits[0]["product"]["name"] and not a["chosen_stale"]
    a = post(client, a, "plan-review").json()
    assert a["plan_result"]["outcome"] in ("REVIEW_REQUIRED", "ACTION_REQUIRED", "NO_BREACHES")
    assert all(r["status"] == "VERIFY" for r in a["plan_result"]["rows"]), "training limits are not confirmed"
    con = client.get(f"/api/assessments/{a['id']}/concept").json()
    assert con["training"] and con["scenario"]["values"]["siteExtra"] >= 0
    assert client.post(f"/api/assessments/{a['id']}/handover", json={"rapid_id": "a" * 32}).json()["rapid"]["id"] == "a" * 32
    pdf = client.get(f"/api/assessments/{a['id']}/report.pdf")
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    csv = client.get(f"/api/assessments/{a['id']}/shortlist.csv")
    assert csv.status_code == 200 and "design" in csv.text and "fictional" in csv.text
    hist = client.get(f"/api/assessments/{a['id']}").json()["history"]
    assert [h["action"] for h in hist][-1] == "Created" and len(hist) >= 5


def test_edit_makes_results_out_of_date(client):
    a = post(client, training(client), "run").json()
    name = next(r for r in a["result"]["results"] if r["best"])["product"]["name"]
    doc = a["doc"]
    doc["lot"]["width"] = 15
    a = put(client, a, doc=doc).json()
    assert a["result_stale"]
    r = post(client, a, "choose", product=name)
    assert r.status_code == 409 and "match them again" in r.json()["detail"]
    assert client.get(f"/api/assessments/{a['id']}/concept").status_code == 409


def test_stale_version_conflicts(client):
    a = training(client)
    assert put(client, a).status_code == 200
    assert put(client, a).status_code == 409


def test_unsuitable_design_cannot_be_chosen(client):
    a = training(client)
    doc = a["doc"]
    doc["brief"]["product_type"] = "Dual key"
    a = post(client, put(client, a, doc=doc).json(), "run").json()
    bad = next(r for r in a["result"]["results"] if not r["best"])
    r = post(client, a, "choose", product=bad["product"]["name"])
    assert r.status_code == 409 and "not suitable" in r.json()["detail"]


def test_real_lot_needs_a_reviewed_range(as_user):
    ann, ben = as_user(name="Ann", uid="u-ann"), as_user(name="Ben", uid="u-ben")
    rng = ann.post("/api/catalogues", json={"name": "Builder range", "products": [PRODUCT]}).json()
    a = ann.post("/api/assessments", json={"title": "Lot 5 Real Street"}).json()
    assert not a["training"] and a["doc"]["lot"]["width"] is None
    tr = training(ann)
    assert put(ann, a, catalogue_id=tr["catalogue_id"]).status_code == 409
    a = put(ann, a, catalogue_id=rng["id"]).json()
    assert "draft" in post(ann, a, "run").json()["detail"]
    assert ann.post(f"/api/catalogues/{rng['id']}/review", json={"expected_version": 1}).status_code == 403
    assert ben.post(f"/api/catalogues/{rng['id']}/review", json={"expected_version": 1}).json()["status"] == "REVIEWED"
    r = post(ann, a, "run")
    assert r.status_code == 422 and "lot width" in r.json()["detail"]
    doc = a["doc"]
    doc["lot"].update(width=14, depth=32, facing="N")
    for k, v in {"front": 4, "rear": 3, "left": 1, "right": 1}.items():
        doc["limits"][k] = {"value": v, "source": "Estate guide p.4"}
    a = post(ann, put(ann, a, doc=doc).json(), "run").json()
    assert a["result"]["results"][0]["best"]
    assert any("not checked" in w for w in a["result"]["warnings"])
    assert any("counted as zero" in w for w in a["result"]["warnings"])


def test_range_edit_resets_review_and_training_range_is_fixed(as_user):
    ann, ben = as_user(name="Ann", uid="u-ann"), as_user(name="Ben", uid="u-ben")
    rng = ann.post("/api/catalogues", json={"name": "Builder range", "products": [PRODUCT]}).json()
    rng = ben.post(f"/api/catalogues/{rng['id']}/review", json={"expected_version": 1}).json()
    rng = ben.put(f"/api/catalogues/{rng['id']}", json={"expected_version": 1, "name": "Builder range",
                                                        "products": [PRODUCT, {**PRODUCT, "name": "Real 200"}]}).json()
    assert rng["status"] == "DRAFT" and rng["version"] == 2 and rng["last_editor"] == "Ben"
    tr = training(ann)["catalogue_id"]
    assert ben.post(f"/api/catalogues/{tr}/review", json={"expected_version": 1}).status_code == 409
    assert ann.put(f"/api/catalogues/{tr}", json={"expected_version": 1, "name": "x" * 5, "products": []}).status_code == 409
    dup = ann.post("/api/catalogues", json={"name": "Dup range", "products": [PRODUCT, PRODUCT]})
    assert dup.status_code == 422


DG_FOUND = {"limits": {
    "front_setback_m": {"value": 4.0, "rule_id": "VIC-A3", "clause": "54.03-1", "validated": True, "type": "min"},
    "side_setback_m": {"value": 1.0, "rule_id": "VIC-A10", "clause": "54.04-1", "validated": False, "type": "min"},
    "site_coverage_pct": {"value": 20.0, "rule_id": "VIC-A5", "clause": "54.02-5", "validated": True, "type": "max"}},
    "unresolved": [{"measure": "permeable_pct", "rule_id": "VIC-A6", "reason": "Set the zone."}], "rules_considered": 4}


def test_designguard_limits_keep_provenance_until_changed(client, monkeypatch):
    monkeypatch.setattr(links, "designguard_limits", lambda lot, client_, user: DG_FOUND)
    a = training(client)
    r = post(client, a, "limits/designguard").json()
    assert {x["limit"] for x in r["applied"]} == {"front", "left", "right", "coverage"}
    assert r["unresolved"][0]["limits"] == ["permeable"]
    a = r["assessment"]
    assert a["doc"]["limits"]["front"]["from"] == "DESIGNGUARD" and a["doc"]["limits"]["front"]["validated"]
    a = put(client, a).json()                                    # unchanged values keep their rule
    assert a["doc"]["limits"]["coverage"]["rule_id"] == "VIC-A5"
    doc = a["doc"]
    doc["limits"]["front"] = {"value": 5, "source": "typed", "from": "DESIGNGUARD", "validated": True, "rule_id": "X"}
    a = put(client, a, doc=doc).json()
    assert a["doc"]["limits"]["front"] == {"value": 5.0, "source": "typed", "from": "MANUAL", "rule_id": None,
                                           "clause": None, "validated": False, "on_breach": None}


def test_validated_rule_breach_fails_only_when_confirmed(client, monkeypatch):
    monkeypatch.setattr(links, "designguard_limits", lambda lot, client_, user: DG_FOUND)
    a = post(client, training(client), "limits/designguard").json()["assessment"]
    row = lambda a: next(r for r in a["plan_result"]["rows"] if r["name"].startswith("Building coverage"))  # noqa: E731
    a = post(client, a, "plan-review").json()
    assert row(a)["status"] == "VERIFY" and row(a)["rule_ids"] == ["VIC-A5"]
    doc = a["doc"]
    doc["lot"]["verified"] = True
    doc["exclusions_confirmed"] = True
    doc["plan"]["measured"] = True
    a = post(client, put(client, a, doc=doc).json(), "plan-review").json()
    assert row(a)["status"] == "FAIL" and a["plan_result"]["outcome"] == "ACTION_REQUIRED"


def test_rates_from_reviewed_library_only(as_user, monkeypatch):
    lib = {"id": "b" * 32, "status": "REVIEWED", "client": "Acme", "region": "VIC", "version": 3,
           "reviewed_by": "Rita", "effective_date": "2026-12-01",
           "rates": {"020": {"material": 15, "labour": 55}, "021": {"material": 45, "labour": 25}}}
    monkeypatch.setattr(links, "rate_library", lambda lid, user: lib)
    c = as_user()
    a = c.post("/api/assessments", json={"title": "Lot 9 Real Road"}).json()
    a = post(c, a, "rates/from-library", library_id="b" * 32).json()
    t = a["doc"]["terrain"]
    assert (t["rates"]["cutRate"], t["rates"]["importRate"]) == (70, 70) and "reviewed by Rita" in t["rate_source"]
    lib["status"] = "DRAFT"
    assert post(c, a, "rates/from-library", library_id="b" * 32).status_code == 409
    tr = training(c)
    assert post(c, tr, "rates/from-library", library_id="b" * 32).status_code == 409


def test_links_not_connected_say_so(client):
    a = training(client)
    r = post(client, a, "limits/designguard")
    assert r.status_code == 503 and "not connected" in r.json()["detail"]


def test_permissions(as_user):
    viewer = as_user(["l2h.view"])
    assert viewer.get("/api/assessments").status_code == 200
    assert viewer.post("/api/assessments", json={"title": "Nope lot"}).status_code == 403
    assert as_user(["jobs.view"]).get("/api/assessments").status_code == 403
    editor = as_user(["l2h.view", "l2h.edit"], uid="u-2")
    rng = editor.post("/api/catalogues", json={"name": "Range X", "products": [PRODUCT]}).json()
    assert as_user(["l2h.view", "l2h.edit"], uid="u-3").post(
        f"/api/catalogues/{rng['id']}/review", json={"expected_version": 1}).status_code == 403


def test_ai_explanation_through_gateway(client, monkeypatch):
    a = post(client, training(client), "run").json()
    assert post(client, a, "ai/explain").status_code == 409            # no consent yet
    a = client.put(f"/api/assessments/{a['id']}/consent", json={"scope": "LOCAL"}).json()
    seen = {}

    def fake(payload, actor):
        seen.update(payload)
        return {"summary": "Design 1 fits best.", "best_reference": 1, "trade_offs": ["Cost"], "missing_evidence": [],
                "next_steps": ["Confirm setbacks"], "provider": "fake", "model": "m", "prompt_version": "v"}
    monkeypatch.setattr(ai_client, "explain_feasibility", fake)
    assert post(client, a, "ai/explain").status_code == 202
    for _ in range(50):
        note = client.get(f"/api/assessments/{a['id']}").json()["ai_note"]
        if note["status"] != "RUNNING":
            break
        time.sleep(0.05)
    assert note["status"] == "DONE" and note["summary"] == "Design 1 fits best." and note["best_design_index"] == 0
    assert seen["module"] == "land_to_home" and seen["consent_scope"] == "LOCAL"
    assert "address" not in repr(seen["lot"]) and len(seen["designs"]) == len(a["result"]["results"])


def test_ai_gateway_failure_is_kept(client, monkeypatch):
    a = post(client, training(client), "run").json()
    a = client.put(f"/api/assessments/{a['id']}/consent", json={"scope": "EXTERNAL"}).json()

    def boom(payload, actor):
        raise ai_client.GatewayError("AI is switched off on the gateway.")
    monkeypatch.setattr(ai_client, "explain_feasibility", boom)
    post(client, a, "ai/explain")
    for _ in range(50):
        note = client.get(f"/api/assessments/{a['id']}").json()["ai_note"]
        if note["status"] != "RUNNING":
            break
        time.sleep(0.05)
    assert note["status"] == "FAILED" and "switched off" in note["error"]


def test_batch(client):
    tr = training(client)["catalogue_id"]
    lot = {"ref": "L1", "width": 14, "depth": 32, "facing": "S", "front": 4.5, "rear": 3, "left": 1, "right": 1}
    r = client.post("/api/batch", json={"catalogue_id": tr, "lots": [lot, {**lot, "ref": "L2", "width": ""}, "x"]})
    assert r.status_code == 422
    r = client.post("/api/batch", json={"catalogue_id": tr, "lots": [lot, {**lot, "ref": "L2", "width": ""}]}).json()
    assert r["training"] and r["lots"][0]["designs"] and "width" in r["lots"][1]["error"]


def test_job_link_and_delete(client):
    a = client.post("/api/assessments", json={"title": "Lot 1 Job Road", "job_ref": "A1-0001-26"}).json()
    assert client.get("/api/assessments?job_ref=A1-0001-26").json()[0]["id"] == a["id"]
    assert client.post("/api/assessments", json={"title": "Bad job", "job_ref": "nope"}).status_code == 422
    assert client.delete("/api/jobs/A1-0001-26/assessments").json() == {"deleted": 1}


def test_link_job_once_without_new_version(client):
    a = client.post("/api/assessments", json={"title": "Lot 2 Job Road"}).json()
    linked = client.put(f"/api/assessments/{a['id']}/job", json={"job_ref": "A1-0002-26"}).json()
    assert linked["job_ref"] == "A1-0002-26" and linked["version"] == a["version"]
    assert client.put(f"/api/assessments/{a['id']}/job", json={"job_ref": "A1-0002-26"}).status_code == 200
    assert client.put(f"/api/assessments/{a['id']}/job", json={"job_ref": "A1-0003-26"}).status_code == 409
    assert client.put(f"/api/assessments/{a['id']}/job", json={"job_ref": "bad"}).status_code == 422
    # an ordinary save keeps the job (the body cannot move it)
    body = {"expected_version": linked["version"], "title": "Lot 2 Job Road", "client": "", "job_ref": "A1-0009-26",
            "doc": linked["doc"]}
    assert client.put(f"/api/assessments/{a['id']}", json=body).json()["job_ref"] == "A1-0002-26"
    tr = training(client)
    assert client.put(f"/api/assessments/{tr['id']}/job", json={"job_ref": "A1-0002-26"}).status_code == 409
    assert client.post("/api/assessments", json={"title": "Train job", "training": True,
                                                 "job_ref": "A1-0002-26"}).status_code == 409


def test_never_says_compliant(client):
    a = post(client, training(client), "run").json()
    a = post(client, a, "plan-review").json()
    assert "compliant" not in repr(a).lower()


@pytest.mark.parametrize("bad", [{"lot": {"width": -1}}, {"lot": {"facing": "NE"}}, {"limits": {"bogus": {}}},
                                 {"terrain": {"rates": {"nope": 1}}}])
def test_doc_validation(client, bad):
    a = training(client)
    doc = a["doc"]
    for k, v in bad.items():
        doc[k] = {**doc[k], **v} if isinstance(doc[k], dict) else v
    assert put(client, a, doc=doc).status_code == 422
