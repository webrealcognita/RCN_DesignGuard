"""explain-feasibility (Land-to-Home): a text-only explanation of a deterministic design match."""
import pytest

from tests.test_jobs import res, rows

D = {"type": "Single family", "width": 10.5, "depth": 19, "area": 190, "height": 4.5, "storeys": 1, "beds": 3,
     "coverage": 44.5, "permeability": 46.6}
FEAS = {"module": "land_to_home", "job_ref": "L2H-abcd1234", "consent_scope": "LOCAL",
        "lot": {"width": 14, "depth": 32, "facing": "S", "front": 4.5, "rear": 3, "left": 1, "right": 1},
        "limits_confirmed": False, "terrain": True,
        "designs": [{**D, "reference": 1, "status": "FITS", "build": 335880, "score": 88.5},
                    {**D, "reference": 2, "status": "NOT_SUITABLE", "failures": ["Footprint too wide"]}]}


def out(**kw):
    return res({"summary": "Design 1 fits; limits are not confirmed.", "best_reference": 1,
                "trade_offs": ["Lower cost"], "missing_evidence": ["Survey"], "next_steps": ["Confirm setbacks"], **kw})


def post(client, fake_provider, o, body=FEAS):
    fake = fake_provider(queue=[o])
    return client.post("/api/jobs/explain-feasibility", json=body), fake


def test_happy_path_is_text_only_and_logged(client, fake_provider):
    r, fake = post(client, fake_provider, out())
    assert r.status_code == 200
    j = r.json()
    assert j["best_reference"] == 1 and j["next_steps"] == ["Confirm setbacks"]
    assert j["prompt_version"] == "rcn-l2h-ai-1.0" and fake.calls[0][2] == 0
    (row,) = rows()
    assert row["job"] == "explain-feasibility" and row["module"] == "land_to_home" and row["outcome"] == "ok"


@pytest.mark.parametrize("bad", [{"best_reference": 2}, {"best_reference": 9}, {"best_reference": 0},
                                 {"best_reference": "1"}, {"summary": ""}, {"summary": "All compliant."},
                                 {"next_steps": "x"}, {"trade_offs": ["It is compliant"]}])
def test_invalid_answers_are_not_used(client, fake_provider, bad):
    r, _ = post(client, fake_provider, out(**bad))
    assert r.status_code == 502 and rows()[0]["outcome"] == "error"


def test_none_fit_allows_zero(client, fake_provider):
    body = {**FEAS, "designs": [FEAS["designs"][1]]}
    r, _ = post(client, fake_provider, out(best_reference=0), body)
    assert r.status_code == 200 and r.json()["best_reference"] == 0


def test_request_validation(client, fake_provider):
    fake_provider(queue=[])
    dup = {**FEAS, "designs": [FEAS["designs"][0], FEAS["designs"][0]]}
    assert client.post("/api/jobs/explain-feasibility", json=dup).status_code == 422
    assert client.post("/api/jobs/explain-feasibility", json={**FEAS, "designs": []}).status_code == 422
    bad = {**FEAS, "designs": [{**FEAS["designs"][0], "status": "COMPLIANT"}]}
    assert client.post("/api/jobs/explain-feasibility", json=bad).status_code == 422


def test_consent_and_off_are_refused(client, fake_provider):
    fake_provider(queue=[out()])
    assert client.post("/api/jobs/explain-feasibility", json={**FEAS, "consent_scope": "NONE"}).status_code == 403
