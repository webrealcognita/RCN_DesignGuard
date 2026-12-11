"""Guides whose table grid is broken (Victoria) and whose columns are zones or planning instruments."""
from app import guides
from tests.guide_fixtures import make_tables_pdf
from tests.test_guides_lot_types import LOT_TABLE

BLANK = [""] * 8
VIC_TABLE = [
    ["Table 1 – Single Detached Dwellings (fictional)"] + BLANK[1:],
    ["Compliance Item", "Compliance Item", "Sub-Requirement", "SLHC Greenfield Lots", "ResCode Clause 54 Single",
     "Design Principles", "Reference", "Review Status"],
    ["Street Setbacks", "Street Setbacks", "Front Street", "Type A: 3.0m", "Min. 4.0m", "Street rhythm.",
     "Clause 54.03-1", "Meets req."],
    ["", "", "", "(1.5m porch)", "(or avg. of adjoining)", "", "", "Needs review"],
    ["Site Coverage", "Site Coverage", "Maximum", "70%", "60%", "Less runoff.", "Clause 54.03-3", "Meets req."],
    ["", "", "", "", "", "", "", "Needs review"],
]
ZONE_TABLE = [
    ["Table 2 – Townhouses (fictional)", "", "", "", "", "", "", ""],
    ["Compliance Item", "Sub-Requirement", "Neighbourhood Residential NRZ (Clause 32.09)",
     "General Residential GRZ (Clause 32.08)", "Residential Growth / Mixed RGZ / MUZ", "Design Principles",
     "Reference", "Review Status"],
    ["Building Height", "Maximum", "Max. 9.0m", "Max. 11.0m", "13.5m", "Scale.", "Clause 55.03-2", "Meets req."],
    ["", "", "", "", "", "", "", "Needs review"],
]


def _vic(tmp_path, tables) -> dict:
    g = guides.extract(make_tables_pdf(tmp_path, tables))
    g.update(id="vic", name="Probe VIC guide (fictional)", edition=1, state="VIC", authority_slug="probe-vic")
    return g


def test_broken_grid_reads_one_row_per_guide_row_under_its_headings(tmp_path):
    g = _vic(tmp_path, [VIC_TABLE])
    assert g["codes"] == ["SLHC", "Clause 54"]
    assert [(r["item"], r["sub"]) for r in g["rows"]] == [("Street Setbacks", "Front Street"),
                                                         ("Site Coverage", "Maximum")]
    first = g["rows"][0]
    assert first["values"] == {"SLHC": "Type A: 3.0m (1.5m porch)", "Clause 54": "Min. 4.0m (or avg. of adjoining)"}
    assert first["reference"] == "Clause 54.03-1" and first["key"] == "primary_street_setback_m"
    assert g["column_labels"]["SLHC"] == "SLHC Greenfield Lots"


def test_zone_columns_and_no_r_codes_comparison_outside_wa(tmp_path):
    g = guides.compare(_vic(tmp_path, [ZONE_TABLE]))
    assert g["codes"] == ["NRZ", "GRZ", "RGZ"]
    res = g["rows"][0]["results"]
    assert {r["status"] for r in res.values()} == {"needs_judgement"} and res["GRZ"]["guide"] == 11.0
    assert all("No reference figures are loaded" in r["note"] for r in res.values())
    assert guides._applies(g, "RGZ") == {"zone": ["RGZ*", "MUZ*"]}
    assert guides._applies(g, "R40-R60")["density_code"][0] == "R40"
    assert guides._applies(g, "SLHC") is None   # an instrument column: no job field selects it


def test_sound_grids_are_read_as_before(tmp_path):
    g = guides.extract(make_tables_pdf(tmp_path, [LOT_TABLE]))
    assert g["codes"] == ["R40-R60", "R30-R40", "R20-R25"] and len(g["rows"]) == 1


def test_column_ids():
    assert guides.column_id("General Residential GRZ (Clause 32.08)") == "GRZ"
    assert guides.column_id("ResCode – VPP Clause 54 Single Home Code") == "Clause 54"
    assert guides.column_id("SLHC (Type A, B & C) Greenfield") == "SLHC"
    assert guides.column_id("Building Regs 2018 (Part 5)") == "Building Regs 2018"
