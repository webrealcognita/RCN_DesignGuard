"""Rapid concept estimates: create, edit scenarios, compare, export."""


def test_rapid_flow(client):
    p = client.post("/api/rapid", json={"title": "Concept 186", "training": True}).json()
    assert p["scenarios"] == 3 and p["ready"] == 3 and p["results"][0]["cost"] == 333182.79
    doc = p["doc"]
    doc["scenarios"].append({"name": "Two storey", "values": {**doc["scenarios"][0]["values"], "upper": 80,
                                                              "upperPerim": 40, "stairs": 1}})
    r = client.put(f"/api/rapid/{p['id']}", json={"expected_version": p["version"], "doc": doc})
    assert r.status_code == 200, r.text
    assert r.json()["results"][3]["area"] == 278
    stale = client.put(f"/api/rapid/{p['id']}", json={"expected_version": p["version"], "doc": doc})
    assert stale.status_code == 409
    csv = client.get(f"/api/rapid/{p['id']}/export.csv")
    assert csv.status_code == 200 and "CONCEPT ESTIMATE ONLY" in csv.text


def test_rapid_rejects_unknown_variables_and_too_many_scenarios(client):
    p = client.post("/api/rapid", json={"title": "Concept"}).json()
    doc = p["doc"]
    bad = {**doc, "scenarios": [{"name": "X", "values": {"nope": 1}}]}
    assert client.put(f"/api/rapid/{p['id']}", json={"expected_version": 1, "doc": bad}).status_code == 422
    many = {**doc, "scenarios": doc["scenarios"] * 13}
    assert client.put(f"/api/rapid/{p['id']}", json={"expected_version": 1, "doc": many}).status_code == 422


def test_blank_rapid_lists_missing_inputs(client):
    p = client.post("/api/rapid", json={"title": "Concept", "job_ref": "A1-0001-26"}).json()
    assert p["ready"] == 0 and p["results"][0]["issues"]
    assert client.get("/api/rapid?job_ref=A1-0001-26").json()[0]["id"] == p["id"]
