"""Guides whose columns are lot types (code ranges), text tables of local rules, and tables that can't be read."""
from app import guides, rcodes_ref
from tests.guide_fixtures import make_table_pdf, make_tables_pdf

BLANK8 = ["", "", "", "", "", "", "", ""]
LOT_TABLE = [
    ["Table 1 - Estate lot typologies"] + BLANK8[1:],
    ["Compliance Item", "Sub-Requirement", "Cottage Lots\n(7.5m Frontage / R40–\nR60)", "Villa Lots\n(R30–R40)",
     "Traditional Lots\n(15.0m+ Frontage / R20–R25)", "Design Principles", "Reference", "Review Status"],
    ["Street Setbacks", "Secondary Street", "1.0m – 1.5m", "1.5m", "1.5m", "Corner sightlines.",
     "Stockland Design Essentials / Estate LDP", ""],
]
TEXT_TABLE = [
    ["Table 2 - Local policy overrides", "", "", "", "", ""],
    ["Compliance Topic", "Applicable Context", "Key Rule / Requirement", "Drafting Action", "Policy Reference",
     "Review Status"],
    ["Crossovers", "All lots", "Lodge a crossover application 1 month before works.", "Show widths on the site plan.",
     "City Crossover Specs", ""],
]
MATRIX_TABLE = [
    ["Table 3 - Side-by-side estates", "", "", "", ""],
    ["Estate", "Suburb & Local Council (LGA)", "Min. Primary Setback", "Fencing Colour", "Review Status"],
    ["Alkimos Beach", "Alkimos (City of Wanneroo)", "3.0m (per LDP)", "Estate nominated", ""],
    ["Sienna Wood", "Hilbert (City of Armadale)", "2.0m – 4.0m", "", ""],
]
ODD_TABLE = [
    ["Table 3 - Notes", "", "", ""],
    ["Note", "", "Detail", ""],
    ["Alkimos Beach", "", "3.0m", ""],
]


def _guide(ex: dict) -> dict:
    return {"id": "probe", "authority": "estate", "authority_slug": "zz-probe", "state": "WA", "name": "probe",
            "changed_cells": [], "dwelling": None, **ex}


def test_lot_type_columns_read_as_code_ranges_with_labels(tmp_path):
    ex = guides.extract(make_tables_pdf(tmp_path, [LOT_TABLE]))
    assert ex["codes"] == ["R40-R60", "R30-R40", "R20-R25"]
    assert ex["column_labels"]["R20-R25"] == "Traditional Lots (15.0m+ Frontage)"
    assert ex["column_labels"]["R30-R40"] == "Villa Lots"
    row = ex["rows"][0]
    assert row["key"] == "secondary_street_setback_m" and row["values"]["R30-R40"] == "1.5m"


def test_text_table_reads_its_rule_into_one_column(tmp_path):
    ex = guides.extract(make_tables_pdf(tmp_path, [LOT_TABLE, TEXT_TABLE]))
    row = next(r for r in ex["rows"] if r["item"] == "Crossovers")
    assert row["values"] == {guides.TEXT_COL: "Lodge a crossover application 1 month before works."}
    assert row["key"] is None and row["reference"] == "City Crossover Specs" and row["sub"] == "All lots"
    assert ex["column_labels"][guides.TEXT_COL] == "Key Rule / Requirement"
    assert ex["tables_not_read"] == []


def test_a_table_with_an_unknown_header_is_listed_not_misread(tmp_path):
    ex = guides.extract(make_tables_pdf(tmp_path, [LOT_TABLE, ODD_TABLE]))
    assert ex["tables_not_read"] == ["Table 3 - Notes"]
    assert not any(r["item"] == "Alkimos Beach" for r in ex["rows"])


def test_side_by_side_table_reads_one_row_per_place_and_topic(tmp_path):
    ex = guides.extract(make_tables_pdf(tmp_path, [LOT_TABLE, MATRIX_TABLE]))
    assert ex["tables_not_read"] == []
    rows = [r for r in ex["rows"] if r.get("matrix")]
    assert [(r["item"], r["sub"], r["values"][guides.TEXT_COL]) for r in rows] == [
        ("Alkimos Beach", "Min. Primary Setback", "3.0m (per LDP)"),
        ("Alkimos Beach", "Fencing Colour", "Estate nominated"),
        ("Sienna Wood", "Min. Primary Setback", "2.0m – 4.0m")]
    assert rows[0]["context"] == "Alkimos (City of Wanneroo)" and rows[0]["key"] is None
    lay = next(l for l in ex["layout"] if l.get("kind") == "matrix")
    assert lay["topics"] == ["Min. Primary Setback", "Fencing Colour"]


def test_code_range_covers_the_reference_codes_between_its_ends():
    codes = rcodes_ref.codes_in("R40-R60")
    assert codes[0] == "R40" and codes[-1] == "R60" and all(40 <= float(c[1:]) <= 60 for c in codes)
    assert rcodes_ref.codes_in("R40") == ["R40"]


def test_range_lookup_has_a_value_only_when_every_code_agrees():
    data = rcodes_ref.load()
    for key in ("secondary_street_setback_m", "primary_street_setback_m", "open_space_min_pct"):
        for rng in ("R20-R25", "R50-R60"):
            each = [rcodes_ref.lookup(key, c, data=data, dwelling="single house") for c in rcodes_ref.codes_in(rng, data)]
            got = rcodes_ref.lookup(key, rng, data=data, dwelling="single house")
            agree = None not in each and len({i["value"] for i in each}) == 1
            assert (got is not None) == agree
            if got:
                assert got["value"] == each[0]["value"]


def test_range_column_with_differing_rcodes_figures_names_them():
    data = rcodes_ref.load()
    key, rng = "primary_street_setback_m", "R15-R60"
    spread = [(c, i["value"]) for c, i in rcodes_ref.spread(key, rng, data=data, dwelling="single house") if i]
    assert len({v for _, v in spread}) > 1   # the R-Codes setback changes between R15 and R60
    row = {"item": "Street Setbacks", "sub": "Primary Street", "key": key, "values": {rng: "4.0m"}, "reference": ""}
    res = guides._check(row, rng, data, "single house")
    assert res["status"] == "needs_judgement" and "covers several codes" in res["note"]


def test_figure_under_a_council_scheme_or_policy_needs_that_source(tmp_path):
    rows = [["Street Setbacks", "Primary Street", "9.0m", "4.0m", "3.0m", "Streetscape.",
             "WA R-Codes Vol 1 / TPS 4 Clause 4.2 & PLN 3.1", ""]]
    g = guides.compare(_guide(guides.extract(make_table_pdf(tmp_path, rows))))
    assert g["rows"][0]["results"]["R20"]["status"] == "source_needed"


def test_published_rule_from_a_range_column_applies_to_each_code():
    g = {"id": "g1", "authority_slug": "stockland", "name": "Stockland"}
    row = {"id": "r1", "item": "Street Setbacks", "sub": "Secondary Street", "reference": "", "results": {}}
    d = {"by": "Quinn", "on": "2026-12-11", "citation": "Design Essentials"}
    rule = guides._rule(g, row, "R30-R40", "primary_street_setback_m", 3.0, d, True)
    assert rule["applies_when"]["density_code"] == rcodes_ref.codes_in("R30-R40")
