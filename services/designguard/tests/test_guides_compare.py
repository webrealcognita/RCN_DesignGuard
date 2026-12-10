import pytest

from app import guides, rcodes_ref


def row(rid, item, sub, values, reference="WA R-Codes Vol 1"):
    return {"id": rid, "item": item, "sub": sub, "key": guides.key_for(item, sub), "values": values,
            "principle": "", "reference": reference, "guide_status": "", "page": 1, "results": {}, "review": {}}


def wanneroo_fixture():
    return {"id": "wanneroo-1", "rows": [
        row("r1", "Site Area", "Minimum Lot Area per Dwelling", {"R20": "450m²", "R40": "220m²", "R60": "150m²"}),
        row("r2", "Street Setbacks", "Primary Street", {"R20": "6.0m", "R40": "4.0m", "R60": "2.0m"}),
        row("r3", "Building Height", "Top of Wall", {"R20": "6.0m", "R40": "6.0m", "R60": "9.0m(Cat C)"}),
        row("r4", "Building Height", "Pitched / Hipped Roof", {"R20": "9.0m", "R40": "10.0m", "R60": "12.0m"}),
    ], "changed_cells": []}


def cell(g, key, code):
    return next(r for r in g["rows"] if r["key"] == key)["results"][code]


def test_wanneroo_spot_check_mismatches():
    g = guides.compare(wanneroo_fixture())
    c = cell(g, "building_height_pitched_m", "R60")
    assert c["status"] == "mismatch" and c["guide"] == 12.0 and c["rcodes"] == 13
    assert c["table"] == "Table 3.2a" and c["page"] == 90
    assert cell(g, "wall_height_max_m", "R20")["status"] == "mismatch"


def test_site_area_guide_giving_the_average_matches_with_note():
    # Table D (p.117-118): R40 min 180 / average 220, R60 min 120 / average 150. Guides often quote the average.
    g = guides.compare(wanneroo_fixture())
    for code, avg, minimum in [("R40", 220, 180), ("R60", 150, 120)]:
        c = cell(g, "site_area_min_m2", code)
        assert c["status"] == "match", code
        assert c["rcodes"] == avg and c["page"] in (117, 118)
        assert "average" in c["note"] and f"minimum is {minimum}" in c["note"]


def test_site_area_matching_neither_figure_still_differs():
    g = guides.compare({"id": "x", "rows": [
        row("r1", "Site Area", "Minimum Lot Area per Dwelling", {"R40": "200m²"})], "changed_cells": []})
    c = cell(g, "site_area_min_m2", "R40")
    assert c["status"] == "mismatch" and c["rcodes"] == 180 and "average is 220" in c["note"]


def test_r30_to_r40_depends_on_dwelling_type():
    # April 2026: single houses R30-R40 are Part B (Table B: 4 m), grouped dwellings Part C (Table 3.3a: 3 m)
    c = cell(guides.compare(wanneroo_fixture()), "primary_street_setback_m", "R40")
    assert c["status"] == "needs_judgement" and c["rcodes"] is None and "dwelling type" in c["note"]


def test_match():
    assert cell(guides.compare(wanneroo_fixture()), "primary_street_setback_m", "R20")["status"] == "match"


def test_source_needed_when_lpp_cited_and_differs():
    g = guides.compare({"id": "x-1", "changed_cells": [], "rows": [
        row("r1", "Street Setbacks", "Primary Street", {"R60": "3.0m"}, reference="City of Wanneroo LPP 4.19")]})
    assert cell(g, "primary_street_setback_m", "R60")["status"] == "source_needed"


def test_rmd_code_is_source_needed():
    g = guides.compare({"id": "x-1", "changed_cells": [], "rows": [
        row("r1", "Street Setbacks", "Primary Street", {"R-MD60": "2.0m"})]})
    assert cell(g, "primary_street_setback_m", "R-MD60")["status"] == "source_needed"


def test_range_and_empty_need_judgement():
    g = guides.compare({"id": "x-1", "changed_cells": [], "rows": [
        row("r1", "Street Setbacks", "Primary Street", {"R40": "1.5m–2.5m", "R60": None})]})
    assert cell(g, "primary_street_setback_m", "R40")["status"] == "needs_judgement"
    assert cell(g, "primary_street_setback_m", "R60")["status"] == "needs_judgement"


def test_no_key_text_only_is_checklist():
    g = guides.compare({"id": "x-1", "changed_cells": [], "rows": [row("r1", "Design quality", "Facade", {"R40": "Articulated"})]})
    assert g["rows"][0]["results"]["R40"]["status"] == "checklist"


def test_not_in_reference():
    g = guides.compare({"id": "x-1", "changed_cells": [], "rows": [row("r1", "Site Area", "Minimum", {"R100": "80m²"})]})
    assert cell(g, "site_area_min_m2", "R100")["status"] == "not_in_reference"


def test_gable_in_part_c_needs_judgement():
    g = guides.compare({"id": "x-1", "changed_cells": [], "rows": [
        row("r1", "Building Height", "Gable / Skillion Roof", {"R20": "8.0m", "R40": "8.0m"})]})
    assert cell(g, "building_height_skillion_concealed_m", "R20")["status"] == "match"
    assert cell(g, "building_height_skillion_concealed_m", "R40")["status"] == "needs_judgement"


def test_transitional_reference_needs_judgement():
    g = guides.compare({"id": "x-1", "changed_cells": [], "rows": [
        row("r1", "Street Setbacks", "Primary Street", {"R40": "3.0m"}, reference="R-Codes Part C section 4 transitional")]})
    c = cell(g, "primary_street_setback_m", "R40")
    assert c["status"] == "needs_judgement" and "not in R-Codes Volume 1 Version 3" in c["note"]


def test_units_normalised():
    assert guides.parse_value("750mm") == (0.75, "m")
    assert guides.parse_value("1,000m²") == (1000.0, "m2")
    assert guides.parse_value("0.75 m") == (0.75, "m")
    assert guides.parse_value("50 %") == (50.0, "%")
    assert guides.parse_value("9.0m(Cat C)") == (9.0, "m")
    # "m2" typed with a plain 2 is a unit, not a second figure
    assert guides.parse_value("580m2") == (580.0, "m2")
    assert guides.parse_value("1,200 m2") == (1200.0, "m2")
    assert guides.parse_value("20m2 (Direct access from living area)") == (20.0, "m2")
    assert guides.parse_value("2.0m (1.5m–2.5m per R-MD code)") is None
    assert guides.parse_value(None) is None and guides.parse_value("N/A") is None


def test_rerun_clears_changed_review():
    g = guides.compare(wanneroo_fixture())
    r2 = next(r for r in g["rows"] if r["id"] == "r2")
    r2["review"]["R40"] = {"decision": "correct", "value": "3m", "by": "A", "on": "2026-12-03"}
    r2["values"]["R40"] = "3.0m"                         # guide corrected -> result changes mismatch -> match
    g = guides.compare(g)
    assert "R40" not in r2["review"] and ["r2", "R40"] in g["changed_cells"]
