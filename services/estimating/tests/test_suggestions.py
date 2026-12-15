"""Suggested measurements (DesignGuard figures, AI sheet reads) and rate libraries."""
import time

import httpx

from tests.test_estimates_api import JOB, new


def test_designguard_suggestions_apply_unverified(client):
    e = new(client)
    r = client.post(f"/api/estimates/{e['id']}/candidates", json={"origin": "DESIGNGUARD", "items": [
        {"field": "slab", "value": 182.4, "source": "A101.pdf p.1: BUILDING FOOTPRINT 182.4 m²"}]})
    assert r.status_code == 200
    e = r.json()
    (cand,) = [c for c in e["candidates"] if c["status"] == "OPEN"]
    r = client.post(f"/api/estimates/{e['id']}/candidates/{cand['id']}/apply", json={"expected_version": e["version"]})
    slab = r.json()["doc"]["inputs"]["slab"]
    assert slab["value"] == 182.4 and slab["verified"] is False and slab["source"].startswith("DesignGuard")
    again = client.post(f"/api/estimates/{e['id']}/candidates/{cand['id']}/dismiss", json={})
    assert again.status_code == 409
    # New DesignGuard figures replace the open ones.
    for v in (1, 2):
        e = client.post(f"/api/estimates/{e['id']}/candidates", json={"origin": "DESIGNGUARD", "items": [
            {"field": "height", "value": 2.4 + v / 10, "source": "x"}]}).json()
    assert [c["value"] for c in e["candidates"] if c["status"] == "OPEN"] == [2.6]


def test_unknown_suggestion_field_rejected(client):
    e = new(client)
    r = client.post(f"/api/estimates/{e['id']}/candidates", json={"origin": "DESIGNGUARD", "items": [
        {"field": "rate", "value": 1, "source": "x"}]})
    assert r.status_code == 400


def test_ai_read_needs_consent_and_the_jobs_own_drawing(client):
    e = new(client)
    body = {"file_key": f"jobs/{JOB}/abcd1234", "filename": "A101.pdf", "page": 1}
    assert client.post(f"/api/estimates/{e['id']}/ai/read", json=body).status_code == 409
    client.put(f"/api/estimates/{e['id']}", json={"expected_version": e["version"], "ai_consent_scope": "LOCAL"})
    other = client.post(f"/api/estimates/{e['id']}/ai/read", json={**body, "file_key": "jobs/A1-0002-26/abcd1234"})
    assert other.status_code == 400


def test_ai_read_stores_suggestions(client, monkeypatch):
    calls = []

    def fake_request(method, url, json=None, headers=None, timeout=None):
        calls.append(json)
        return httpx.Response(200, json={"candidates": [
            {"field": "windows", "value": 14, "source": "Window schedule", "reason": "W01-W14"}],
            "notes": "Elevations not supplied.", "provider": "local", "model": "qwen3-vl:4b-instruct"})

    monkeypatch.setenv("EST_AI_GATEWAY_URL", "http://gateway.test")
    monkeypatch.setattr("app.ai_client.httpx.request", fake_request)
    e = new(client, ai_consent_scope="LOCAL")
    r = client.post(f"/api/estimates/{e['id']}/ai/read",
                    json={"file_key": f"jobs/{JOB}/abcd1234", "filename": "A101.pdf", "page": 2})
    assert r.status_code == 202
    for _ in range(50):
        e = client.get(f"/api/estimates/{e['id']}").json()
        if e["reads"][0]["status"] != "RUNNING":
            break
        time.sleep(0.05)
    read = e["reads"][0]
    assert read["status"] == "DONE" and read["found"] == 1 and read["notes"] == "Elevations not supplied."
    (cand,) = [c for c in e["candidates"] if c["origin"] == "AI"]
    assert cand["field"] == "windows" and cand["source"].startswith("A101.pdf p.2")
    sent = calls[0]
    assert sent["module"] == "estimating" and sent["consent_scope"] == "LOCAL"
    assert "reinforce" not in [f["key"] for f in sent["fields"]] and "prelims" not in [f["key"] for f in sent["fields"]]


def test_ai_read_failure_is_kept_on_the_read(client, monkeypatch):
    monkeypatch.setenv("EST_AI_GATEWAY_URL", "http://gateway.test")
    monkeypatch.setattr("app.ai_client.httpx.request",
                        lambda *a, **k: httpx.Response(503, json={"detail": "AI is switched off on the gateway."}))
    e = new(client, ai_consent_scope="LOCAL")
    client.post(f"/api/estimates/{e['id']}/ai/read", json={"file_key": f"jobs/{JOB}/x1", "filename": "A.pdf", "page": 1})
    for _ in range(50):
        read = client.get(f"/api/estimates/{e['id']}").json()["reads"][0]
        if read["status"] != "RUNNING":
            break
        time.sleep(0.05)
    assert read["status"] == "FAILED" and read["error"] == "AI is switched off on the gateway."


def test_rate_library_review_and_use(as_user):
    eli, rae = as_user(uid="u-1"), as_user(name="Rae Reviewer (training)", uid="u-2")
    trained = new(eli, training=True)
    lib = eli.post("/api/rate-libraries", json={"client": "Client", "region": "VIC",
                                                "from_estimate": trained["id"]}).json()
    assert lib["status"] == "DRAFT" and lib["missing"] == []
    lib = eli.put(f"/api/rate-libraries/{lib['id']}", json={"expected_version": lib["version"],
                                                             "effective_date": "2026-12-01",
                                                             "rates": {"030": {"material": 240}}}).json()
    assert lib["version"] == 2 and lib["rates"]["030"]["material"] == 240
    e = new(eli)
    use = eli.post(f"/api/estimates/{e['id']}/rates/from-library", json={"expected_version": 1, "library_id": lib["id"]})
    assert use.status_code == 409   # not reviewed yet
    assert eli.post(f"/api/rate-libraries/{lib['id']}/review", json={"expected_version": 2}).status_code == 403
    ok = rae.post(f"/api/rate-libraries/{lib['id']}/review", json={"expected_version": 2})
    assert ok.status_code == 200 and ok.json()["status"] == "REVIEWED"
    e = eli.post(f"/api/estimates/{e['id']}/rates/from-library",
                 json={"expected_version": 1, "library_id": lib["id"]}).json()
    rate = e["doc"]["rates"]["030"]
    assert rate["material"] == 240 and rate["verified"] and "Client rate library v2" in rate["source"]
    assert e["rate_library"]["version"] == 2


def test_rate_library_review_needs_every_rate(client):
    lib = client.post("/api/rate-libraries", json={"client": "Client"}).json()
    assert len(lib["missing"]) == 51
    r = client.post(f"/api/rate-libraries/{lib['id']}/review", json={"expected_version": 1})
    assert r.status_code == 409 and "51 BOQ lines" in r.json()["detail"]
