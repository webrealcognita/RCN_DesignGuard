"""Limit tables (value_table): rows picked by drawing values, figures or formulas, firm figures, validation."""
import pytest

from app import rule_versions, rules, value_table
from app.engine import evaluate_rule

GFA = {"rows": [{"when": {"site_area_m2": {"from": 200, "upto": 250}}, "value": "0.78 * site_area_m2"},
                {"when": {"site_area_m2": {"over": 250, "upto": 300}}, "value": 235},
                {"when": {"site_area_m2": {"over": 300}}, "value": 400}]}


def m(v, label="x", unit="m"):
    return {"value": v, "label": label, "unit": unit, "source": "manual", "evidence": []}


def test_ranges_are_inclusive_from_and_upto_exclusive_over():
    assert value_table.find_row(GFA, {"site_area_m2": 200})["value"] == "0.78 * site_area_m2"
    assert value_table.find_row(GFA, {"site_area_m2": 250})["value"] == "0.78 * site_area_m2"
    assert value_table.find_row(GFA, {"site_area_m2": 250.01})["value"] == 235
    assert value_table.find_row(GFA, {"site_area_m2": 199}) is None
    assert value_table.limit(value_table.find_row(GFA, {"site_area_m2": 220}), {"site_area_m2": 220}) == pytest.approx(171.6)


def test_texts_for_the_guide():
    assert value_table.range_text("site_area_m2", {"from": 200, "upto": 250}) == "200 to 250 m²"
    assert value_table.range_text("site_area_m2", {"over": 250, "upto": 300}) == "over 250 up to 300 m²"
    assert value_table.range_text("building_height_m", {"upto": 4.5}) == "up to 4.5 m"
    assert value_table.range_text("site_area_m2", {"over": 1500}) == "over 1500 m²"
    assert value_table.value_text(GFA["rows"][0], "gross_floor_area_m2") == "0.78 × site area (m²)"
    assert value_table.inputs(GFA) == ["site_area_m2"]


@pytest.mark.parametrize("bad", [
    {"rows": []},
    {"rows": [{"when": {}, "value": 1}]},
    {"rows": [{"when": {"lot_magic": {"from": 1}}, "value": 1}]},
    {"rows": [{"when": {"site_area_m2": {"from": 1, "over": 2}}, "value": 1}]},
    {"rows": [{"when": {"site_area_m2": {"from": "1"}}, "value": 1}]},
    {"rows": [{"when": {"site_area_m2": {"from": 1}}, "value": "__import__('os')"}]},
    {"rows": [{"when": {"site_area_m2": {"from": 1}}, "value": "lot_magic * 2"}]},
    {"rows": [{"when": {"site_area_m2": {"from": 1}}, "value": True}]},
    {"rows": [{"when": {"site_area_m2": {"from": 1}}, "value": 1, "on_breach": "PASS"}]},
    {"rows": [{"when": {"site_area_m2": {"from": 1}}, "value": 1, "firm": 1}]},
    {"rows": [{"when": {"site_area_m2": {"from": 1}}, "value": 1}], "extra": 1},
])
def test_malformed_tables_are_refused(bad):
    with pytest.raises(ValueError):
        value_table.check(bad)


def test_every_library_table_is_valid():
    tables = [r for r in rules.load_all(apply_versions=False) if r.get("value_table")]
    assert {r["id"] for r in tables} >= {"NSW-HC-GFA", "NSW-HC-SIDE-SETBACK", "NSW-HC-REAR-SETBACK"}
    for r in tables:
        value_table.check(r["value_table"])
        assert r["type"] in ("min", "max") and r.get("value") is None and r.get("value_by") is None


def test_table_rules_edit_their_table_not_a_single_value():
    r = next(r for r in rules.load_all(apply_versions=False) if r["id"] == "NSW-HC-GFA")
    assert "value_table" in rule_versions.editable_for(r) and "value" not in rule_versions.editable_for(r)
    wa = next(r for r in rules.load_all(apply_versions=False) if r["id"] == "WA-RC-STREET-SETBACK")
    assert "value_table" not in rule_versions.editable_for(wa)


def _rule(**kw):
    return {"id": "T-1", "title": "Rear setback", "type": "min", "measure": "rear_setback_m", "clause": "cl 1",
            "validated": True, "value_table": {"rows": [
                {"when": {"building_height_m": {"upto": 4.5}}, "value": 3},
                {"when": {"building_height_m": {"over": 4.5}}, "value": 8, "on_breach": "VERIFY", "firm": 3}]}} | kw


def test_firm_figure_splits_verify_from_breach():
    M = {"building_height_m": m(7.0, "Building height"), "rear_setback_m": m(5.0, "Rear setback")}
    assert evaluate_rule(_rule(), M, {})["status"] == "VERIFY"
    M["rear_setback_m"] = m(2.5, "Rear setback")
    f = evaluate_rule(_rule(), M, {})
    assert f["status"] == "FAIL" and f["requirement"] == "min. 3 m"
    M["rear_setback_m"] = m(8.0, "Rear setback")
    assert evaluate_rule(_rule(), M, {})["status"] == "PASS"


def test_missing_or_uncovered_values_are_verify_never_pass():
    M = {"building_height_m": m(None, "Building height"), "rear_setback_m": m(9.0, "Rear setback")}
    f = evaluate_rule(_rule(), M, {})
    assert f["status"] == "VERIFY" and f["requirement"] == "min. depends on the building height"
    gfa = {"id": "T-2", "title": "GFA", "type": "max", "measure": "gross_floor_area_m2", "clause": "cl 2",
           "validated": True, "value_table": GFA}
    M = {"site_area_m2": m(150, "Site area", "m²"), "gross_floor_area_m2": m(10, "Gross floor area", "m²")}
    f = evaluate_rule(gfa, M, {})
    assert f["status"] == "VERIFY" and "No row of the table" in f["explanation"]


def test_formula_input_missing_only_matters_for_the_row_that_uses_it():
    side = {"id": "T-3", "title": "Side", "type": "min", "measure": "side_setback_m", "clause": "cl 3", "validated": True,
            "value_table": {"rows": [{"when": {"frontage_m": {"upto": 24}}, "value": "1.5 + max(0, building_height_m - 4.5) / 4"},
                                     {"when": {"frontage_m": {"over": 24}}, "value": 2.5}]}}
    M = {"frontage_m": m(30), "building_height_m": m(None, "Building height"), "side_setback_m": m(3.0)}
    assert evaluate_rule(side, M, {})["status"] == "PASS"
    M["frontage_m"] = m(20)
    assert evaluate_rule(side, M, {})["status"] == "VERIFY"
