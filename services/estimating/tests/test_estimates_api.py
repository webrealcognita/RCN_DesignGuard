"""Estimate routes: create, save, approve (independent reviewer), sales/production copies, options, deletion."""
import pytest

from tests.test_calc import option

JOB = "A1-0001-26"


def new(c, **kw):
    r = c.post("/api/estimates", json={"job_ref": JOB, "client": "Client", "project": "House", **kw})
    assert r.status_code == 201, r.text
    return r.json()


def make_approvable(c, e):
    """Fill the training estimate with 'real' sources and tick the QA checks (as the estimator)."""
    doc = e["doc"]
    inputs = {k: {"source": "Measured from A101 rev A", "verified": True} for k in doc["inputs"]}
    rates = {k: {"source": "Supplier quote Q-1 (2026-12)", "verified": True} for k in doc["rates"]}
    r = c.put(f"/api/estimates/{e['id']}", json={"expected_version": e["version"], "inputs": inputs, "rates": rates})
    assert r.status_code == 200, r.text
    e = r.json()
    r = c.put(f"/api/estimates/{e['id']}", json={"expected_version": e["version"],
                                                  "checks": {k: True for k in e["doc"]["checks"]}})
    return r.json()


def flip_training_off(e):
    """Training data can never be approved: tests that need approval use the training figures as real ones."""
    import sqlalchemy as sa

    from app import db
    with db.get_engine().begin() as conn:
        doc = conn.execute(sa.select(db.estimates.c.doc).where(db.estimates.c.id == e["id"])).scalar_one()
        doc["meta"]["demo"] = False
        conn.execute(db.estimates.update().where(db.estimates.c.id == e["id"]).values(doc=doc))


def test_blank_estimate_lists_everything_open(client):
    e = new(client)
    assert e["kind"] == "MASTER" and e["status"] == "IN_PROGRESS" and e["blocking"] > 100
    assert e["doc"]["meta"]["estimator"] == "Standalone user" and e["result"]["direct"] == 0


def test_training_estimate_prices_but_cannot_be_approved(client):
    e = new(client, training=True)
    assert e["training"] and e["direct"] == 260556.5
    r = client.post(f"/api/estimates/{e['id']}/approve", json={"expected_version": e["version"]})
    assert r.status_code == 409 and "blocking" in r.json()["detail"]


def test_save_figures_and_stale_version(client):
    e = new(client)
    r = client.put(f"/api/estimates/{e['id']}", json={"expected_version": e["version"],
                                                       "inputs": {"slab": {"value": 180, "source": "A101"}}})
    assert r.status_code == 200 and r.json()["doc"]["inputs"]["slab"] == {"value": 180, "source": "A101",
                                                                            "verified": False}
    stale = client.put(f"/api/estimates/{e['id']}", json={"expected_version": e["version"], "title": "Again"})
    assert stale.status_code == 409 and "changed since you opened it" in stale.json()["detail"]
    bad = client.put(f"/api/estimates/{e['id']}", json={"expected_version": 2, "inputs": {"nope": {"value": 1}}})
    assert bad.status_code == 400
    neg = client.put(f"/api/estimates/{e['id']}", json={"expected_version": 2, "inputs": {"slab": {"value": -1}}})
    assert neg.status_code == 422 and neg.json()["detail"].startswith("Value:")


def test_approval_needs_someone_who_did_not_change_figures(as_user):
    eli, rae = as_user(name="Eli Estimator (training)", uid="u-1"), as_user(name="Rae Reviewer (training)", uid="u-2")
    e = new(eli, training=True)
    flip_training_off(e)
    e = make_approvable(eli, eli.get(f"/api/estimates/{e['id']}").json())
    assert e["blocking"] == 0, [i for i in e["result"]["issues"] if i["level"] == "block"]
    mine = eli.post(f"/api/estimates/{e['id']}/approve", json={"expected_version": e["version"]})
    assert mine.status_code == 403 and "another estimator" in mine.json()["detail"]
    ok = rae.post(f"/api/estimates/{e['id']}/approve", json={"expected_version": e["version"]})
    assert ok.status_code == 200 and ok.json()["status"] == "APPROVED" and ok.json()["approved_by"].startswith("Rae")
    # Any change to figures reopens it and clears the QA ticks.
    a = ok.json()
    r = eli.put(f"/api/estimates/{e['id']}", json={"expected_version": a["version"], "meta": {"margin": 22}})
    assert r.json()["status"] == "IN_PROGRESS" and not any(r.json()["doc"]["checks"].values())


def test_permissions(as_user):
    viewer = as_user(perms=["est.view"])
    assert viewer.post("/api/estimates", json={"job_ref": JOB}).status_code == 403
    e = new(as_user())
    nope = as_user(perms=["est.view", "est.edit"], uid="u-9")
    assert nope.post(f"/api/estimates/{e['id']}/approve", json={"expected_version": 1}).status_code == 403
    assert viewer.get(f"/api/estimates/{e['id']}").status_code == 200


def test_fork_options_and_csv(client):
    m = new(client, training=True, client="Training builder (fictional)")
    s = client.post(f"/api/estimates/{m['id']}/fork", json={"kind": "SALES"})
    assert s.status_code == 201
    s = s.json()
    assert s["kind"] == "SALES" and s["parent"]["id"] == m["id"]
    assert any("Master baseline was not approved" in i["message"] for i in s["result"]["issues"])
    opt = option(s["doc"])
    preview = client.post(f"/api/estimates/{s['id']}/options", json={"expected_version": s["version"], "option": opt})
    assert preview.status_code == 200 and preview.json()["delta"] == 180
    applied = client.post(f"/api/estimates/{s['id']}/options",
                          json={"expected_version": s["version"], "option": opt, "apply": True}).json()
    assert applied["estimate"]["doc"]["options"][0]["id"] == "X"
    again = client.post(f"/api/estimates/{s['id']}/options",
                        json={"expected_version": applied["estimate"]["version"], "option": opt})
    assert again.status_code == 400
    assert client.post(f"/api/estimates/{s['id']}/fork", json={"kind": "SALES"}).status_code == 400
    csv = client.get(f"/api/estimates/{m['id']}/boq.csv")
    assert csv.status_code == 200 and "_TRAINING" in csv.headers["content-disposition"]
    assert client.delete(f"/api/estimates/{m['id']}").status_code == 409
    assert client.delete(f"/api/estimates/{s['id']}").status_code == 200


def test_job_deletion_clears_everything(client):
    m = new(client, training=True)
    client.post(f"/api/estimates/{m['id']}/fork", json={"kind": "SALES"})
    client.post("/api/rapid", json={"title": "Concept", "job_ref": JOB, "training": True})
    out = client.delete(f"/api/jobs/{JOB}/estimating").json()
    assert out == {"estimates": 2, "rapid": 1}
    assert client.get(f"/api/estimates?job_ref={JOB}").json() == []


@pytest.mark.parametrize("body", [{"job_ref": "nope"}, {"job_ref": JOB, "title": "x"}])
def test_create_validation(client, body):
    assert client.post("/api/estimates", json=body).status_code == 422
