"""Concept option -> measured estimate suggestions (AI Rapid Estimate to AI Estimating)."""
import math

from tests.test_estimates_api import JOB


def _concept(client, training=True, job_ref=JOB):
    return client.post("/api/rapid", json={"title": "Concept 186", "training": True, "job_ref": job_ref}).json() \
        if training else _real(client, job_ref)


def _real(client, job_ref):
    """A non-training concept with the training figures typed in and a builder rate source."""
    p = client.post("/api/rapid", json={"title": "Builder concept", "job_ref": job_ref}).json()
    demo = client.post("/api/rapid", json={"title": "Template", "training": True}).json()["doc"]
    doc = {k: v for k, v in demo.items() if k not in ("version", "demo")} | {"rateSource": "Builder rates Dec 2026"}
    r = client.put(f"/api/rapid/{p['id']}", json={"expected_version": p["version"], "doc": doc})
    assert r.status_code == 200, r.text
    return r.json()


def _open(client, eid):
    e = client.get(f"/api/estimates/{eid}").json()
    return e, {c["field"]: c for c in e["candidates"] if c["status"] == "OPEN"}


def test_training_option_starts_a_training_master_with_suggestions(client):
    p = _concept(client)
    r = client.post(f"/api/rapid/{p['id']}/handover", json={"scenario": 0})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["created"] is True and out["suggestions"] == 7
    e, open_ = _open(client, out["estimate_id"])
    assert e["kind"] == "MASTER" and e["training"] is True and e["job_ref"] == JOB
    assert open_["slab"]["value"] == 186 and open_["perimeter"]["value"] == 58 and open_["ceiling"]["value"] == 150
    assert math.isclose(open_["roof"]["value"], 216 / math.cos(math.radians(22.5)), abs_tol=0.01)
    assert open_["toilets"]["value"] == 2 and open_["slab"]["origin"] == "RAPID"
    assert "option 'Base facade'" in open_["slab"]["source"]

    # A second option replaces the open concept suggestions on the same master.
    again = client.post(f"/api/rapid/{p['id']}/handover", json={"scenario": 2}).json()
    assert again["estimate_id"] == out["estimate_id"] and again["created"] is False
    _, open_ = _open(client, out["estimate_id"])
    assert "option 'Premium facade'" in open_["slab"]["source"]

    # Applying one fills the measure unchecked, naming where it came from.
    e, _ = _open(client, out["estimate_id"])
    r = client.post(f"/api/estimates/{e['id']}/candidates/{open_['height']['id']}/apply", json={"expected_version": e["version"]})
    h = r.json()["doc"]["inputs"]["height"]
    assert h["value"] == 2.7 and h["verified"] is False and h["source"].startswith("AI Rapid Estimate: Concept estimate")


def test_real_concept_never_feeds_a_training_estimate(client):
    training = client.post(f"/api/rapid/{_concept(client)['id']}/handover", json={"scenario": 0}).json()
    real = client.post(f"/api/rapid/{_real(client, JOB)['id']}/handover", json={"scenario": 0}).json()
    assert real["created"] is True and real["estimate_id"] != training["estimate_id"]
    assert client.get(f"/api/estimates/{real['estimate_id']}").json()["training"] is False


def test_handover_refusals(client):
    no_job = client.post("/api/rapid", json={"title": "Enquiry", "training": True}).json()
    assert client.post(f"/api/rapid/{no_job['id']}/handover", json={"scenario": 0}).status_code == 409
    p = _concept(client)
    assert client.post(f"/api/rapid/{p['id']}/handover", json={"scenario": 5}).status_code == 400
    blank = client.post("/api/rapid", json={"title": "Blank", "job_ref": JOB}).json()
    r = client.post(f"/api/rapid/{blank['id']}/handover", json={"scenario": 0})
    assert r.status_code == 409 and "not priced" in r.json()["detail"]
    assert client.post(f"/api/rapid/{p['id']}/handover", json={"scenario": 12}).status_code == 422
