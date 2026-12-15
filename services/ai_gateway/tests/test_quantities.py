"""read-quantities: candidate quantities for an estimate, validated, logged without page content."""
from app.validate import clean_quantities
from tests.test_jobs import BASE, F, res, rows

FIELDS = [{"key": "slab", "label": "Slab footprint", "unit": "m²"},
          {"key": "windows", "label": "Window units", "unit": "ea"}]
REQ = {**BASE, "module": "estimating", **F, "fields": FIELDS}
UNITS = {"slab": "m²", "windows": "ea"}


def test_read_quantities_ok(client, fake_provider):
    fake = fake_provider(queue=[res({"candidates": [
        {"field": "slab", "value": 182.5, "source": "A101 ground plan", "reason": "14.6 x 12.5"},
        {"field": "windows", "value": 14, "source": "Window schedule", "reason": "W01-W14"}], "notes": ""})])
    r = client.post("/api/jobs/read-quantities", json=REQ)
    assert r.status_code == 200
    body = r.json()
    assert [c["field"] for c in body["candidates"]] == ["slab", "windows"] and body["provider"] == "fake"
    (row,) = rows()
    assert row["job"] == "read-quantities" and row["module"] == "estimating" and row["outcome"] == "ok"
    assert "Slab footprint" in fake.calls[0][1] and "rates, prices" in fake.calls[0][1]


def test_read_quantities_needs_consent(client, fake_provider):
    fake_provider(queue=[res({"candidates": [], "notes": ""})])
    r = client.post("/api/jobs/read-quantities", json={**REQ, "consent_scope": "NONE"})
    assert r.status_code == 403


def test_read_quantities_rejects_duplicate_field_keys(client, fake_provider):
    fake_provider(queue=[])
    r = client.post("/api/jobs/read-quantities", json={**REQ, "fields": FIELDS + FIELDS[:1]})
    assert r.status_code == 422


def test_clean_quantities_drops_unknown_conflicting_and_bad_values():
    out = clean_quantities({"candidates": [
        {"field": "slab", "value": 180, "source": "A", "reason": "x"},
        {"field": "slab", "value": 190, "source": "B", "reason": "y"},       # conflict: both dropped
        {"field": "windows", "value": 13.5, "source": "S", "reason": "r"},  # counts must be whole
        {"field": "rate", "value": 45, "source": "S", "reason": "r"},       # not an estimate field
        {"field": "windows", "value": -1, "source": "S", "reason": "r"},
    ], "notes": "Plan only."}, UNITS)
    assert out["candidates"] == []
    assert "slab" in out["notes"] and out["notes"].startswith("Plan only.")


def test_clean_quantities_needs_source_and_reason():
    out = clean_quantities({"candidates": [
        {"field": "windows", "value": 12, "source": "", "reason": "r"},
        {"field": "slab", "value": float("inf"), "source": "S", "reason": "r"},
        {"field": "slab", "value": True, "source": "S", "reason": "r"}]}, UNITS)
    assert out == {"candidates": [], "notes": "Given more than once, so left out: slab."}


def test_clean_quantities_tolerates_junk():
    assert clean_quantities("nope", UNITS) == {"candidates": [], "notes": ""}
