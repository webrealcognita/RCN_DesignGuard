from pathlib import Path

import pytest

from app import guides
from tests.guide_fixtures import make_cid_pdf, make_table_pdf

WANNEROO = Path(__file__).resolve().parent.parent / "docs" / "wa_compliance" / "City_of_Wanneroo_Residential_Compliance_Guide-v7.pdf"


def test_extract_table_rows(tmp_path):
    g = guides.extract(make_table_pdf(tmp_path))
    assert g["readable"] and g["codes"] == ["R20", "R40", "R60"]
    row = next(r for r in g["rows"] if r["key"] == "primary_street_setback_m")
    assert row["values"] == {"R20": "6.0m", "R40": "4.0m", "R60": "3.0m"}
    assert row["reference"] == "WA R-Codes Vol 1 / LPP 4.19" and row["page"] == 1
    sec = next(r for r in g["rows"] if r["key"] == "secondary_street_setback_m")
    assert sec["item"] == "Street Setbacks" and sec["reference"] == "WA R-Codes Vol 1 / LPP 4.19"   # carried down


def test_unreadable_pdf(tmp_path):
    g = guides.extract(make_cid_pdf(tmp_path))
    assert g["readable"] is False and g["rows"] == []


def test_empty_cell_is_none(tmp_path):
    row = guides.extract(make_table_pdf(tmp_path, blank="R60"))["rows"][0]
    assert row["values"]["R60"] is None


def test_key_map():
    assert guides.key_for("Building Height", "Pitched / Hipped Roof") == "building_height_pitched_m"
    assert guides.key_for("Boundary Setbacks", "With Major Openings") == "boundary_setback_with_major_openings_m"
    assert guides.key_for("Design quality", "Facade articulation") is None


def test_create_get_list_and_confirm(tmp_path):
    pdf = make_table_pdf(tmp_path).read_bytes()
    g = guides.create("Wanneroo test", "council", "wanneroo", "WA", pdf, [{"label": "LPPs", "url": "https://example.org"}])
    assert g["id"].startswith("wanneroo-") and guides.get(g["id"])["rows"]
    assert any(s["id"] == g["id"] for s in guides.list_all())
    with pytest.raises(ValueError):
        guides.confirm_rows(g["id"], g["rows"], "  ")
    g2 = guides.confirm_rows(g["id"], g["rows"][:1], "Reviewer")
    assert len(g2["rows"]) == 1 and g2["rows_confirmed_by"] == "Reviewer" and g2["rows_confirmed_on"]


def test_get_unknown_raises():
    with pytest.raises(KeyError):
        guides.get("nope-1")


@pytest.mark.skipif(not WANNEROO.exists(), reason="team guide not present")
def test_wanneroo_real_pdf():
    g = guides.extract(WANNEROO)
    assert {"R20", "R40", "R60"} <= set(g["codes"])
    row = next(r for r in g["rows"] if r["key"] == "primary_street_setback_m")
    assert row["values"]["R40"] == "4.0m"
