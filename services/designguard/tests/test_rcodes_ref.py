import json

import pytest

from app import rcodes_ref as R


@pytest.fixture(autouse=True)
def _restore_reference():
    import os
    from pathlib import Path
    ref = Path(os.environ["DG_REFERENCE_FILE"])
    before = ref.read_bytes()
    yield
    ref.write_bytes(before)
    Path(os.environ["DG_REFERENCE_VERIFY_FILE"]).unlink(missing_ok=True)


def test_spot_check_values():
    # R-Codes Vol 1, Version 3, 10 April 2026: single houses R30-R40 are Part B (Table B p43), grouped dwellings Part C
    assert R.lookup("primary_street_setback_m", "R40", dwelling="single house")["value"] == 4
    assert R.lookup("primary_street_setback_m", "R40", dwelling="single house")["page"] == 43
    assert R.lookup("primary_street_setback_m", "R40", dwelling="grouped dwelling")["value"] == 3
    assert R.lookup("primary_street_setback_m", "R40", dwelling="grouped dwelling")["page"] == 91
    assert R.lookup("primary_street_setback_m", "R40") is None          # depends on the dwelling type
    keys = ("wall_height_max_m", "building_height_skillion_concealed_m", "building_height_pitched_m")
    assert [R.lookup(k, "R20")["value"] for k in keys] == [7, 8, 10]
    assert [R.lookup(k, "R60")["value"] for k in keys] == [10, 11, 13]
    assert R.lookup("site_area_min_m2", "R40")["value"] == 180
    assert R.lookup("site_area_avg_m2", "R40")["value"] == 220


def test_parts_and_rmd():
    assert R.parts_for("R25") == {"B"} and R.parts_for("R50") == {"C"} and R.parts_for("R-MD40") == {"B", "C"}
    assert R.parts_for("R30", "single house") == {"B"} and R.parts_for("R40", "grouped dwelling") == {"C"}
    assert R.parts_for("R20", "grouped dwelling") == {"B"}
    assert R.base_code("R-MD60") == "R60" and R.base_code("r40") == "R40"
    assert R.lookup("primary_street_setback_m", "R-MD40", dwelling="grouped dwelling")["value"] == 3


def test_table_2a_takes_nearest_higher():
    # Table 2a: height 4.2 -> row 4.5; length 9.5 -> column 10 -> 1.5
    assert R.lookup("boundary_setback_no_major_openings_m", "R20", wall_height=4.2, wall_length=9.5)["value"] == 1.5
    assert R.lookup("boundary_setback_with_major_openings_m", "R20", wall_height=3.5, wall_length=9)["value"] == 1.5
    assert R.lookup("boundary_setback_no_major_openings_m", "R20") is None          # conditions missing
    assert R.lookup("boundary_setback_no_major_openings_m", "R40", wall_height=6.2,
                    dwelling="grouped dwelling")["value"] == 1.5   # Table 3.4a
    assert R.lookup("boundary_setback_no_major_openings_m", "R40", wall_height=6.2) is None   # single house: Table 2a
    assert R.lookup("boundary_setback_no_major_openings_m", "R40", wall_height=4.2, wall_length=9.5,
                    dwelling="single house")["table"] == "Table 2a"


def test_april_2026_values():
    for code, ba in (("R30", 410), ("R35", 395), ("R40", 380)):
        i = R.lookup("battleaxe_min_lot_m2", code)
        assert (i["value"], i["page"]) == (ba, 117)
    assert [R.lookup("open_space_min_pct", c, dwelling="single house")["value"] for c in ("R30", "R35", "R40")] == [45] * 3
    assert [R.lookup("outdoor_living_min_m2", c, dwelling="single house")["value"] for c in ("R30", "R35", "R40")] == [24, 24, 20]
    assert [R.lookup("secondary_street_setback_m", c, dwelling="single house")["value"]
            for c in ("R30", "R35", "R40")] == [1.5, 1.5, 1]
    assert R.lookup("garage_setback_m", "R35", dwelling="single house")["value"] == 4.5          # 5.2.1 C1.1
    assert R.lookup("garage_setback_m", "R35", dwelling="grouped dwelling")["value"] == 5.0      # Table 3.3b
    assert R.lookup("garage_setback_m", "R35") is None
    assert R.lookup("open_space_min_pct", "R30") is None and R.lookup("site_cover_max_pct", "R30") is None
    assert R.lookup("wall_height_max_m", "R40")["value"] == 7    # Table 3 Cat. B and Table 3.2a agree
    assert R.lookup("visual_privacy_bedroom_m", "R35")["value"] == 4.5
    assert R.lookup("garage_setback_m", "R20")["page"] == 19 and R.lookup("visual_privacy_outdoor_m", "R20")["page"] == 33
    assert R.dwelling_dependent("garage_setback_m", "R35") and not R.dwelling_dependent("wall_height_max_m", "R40")
    assert not R.dwelling_dependent("garage_setback_m", "R20")
    lib = R.load()["library"]
    assert lib["edition"].startswith("Version 3 published 10 April 2026") and lib["source_id"] == "wa-rcodes-vol1-v3-2026-04-10"


def test_unknown_returns_none():
    assert R.lookup("primary_street_setback_m", "R999") is None
    assert R.lookup("nope", "R40") is None


def test_verify_needs_name_and_edit_clears():
    with pytest.raises(ValueError):
        R.verify("  ")
    assert not R.is_verified()
    lib = R.verify("Test Reviewer")
    assert lib["verified_by"] == "Test Reviewer" and lib["verified_on"]
    assert R.is_verified()
    # A change to the library file's items voids the verification.
    import json, os
    from pathlib import Path
    ref = Path(os.environ["DG_REFERENCE_FILE"])
    d = json.loads(ref.read_text(encoding="utf-8"))
    d["items"][0]["value"] += 1
    ref.write_text(json.dumps(d), encoding="utf-8")
    assert not R.is_verified()


def test_verify_never_writes_the_library_file():
    # In Docker the library file is read-only image content; the sign-off lives in the data volume.
    import os
    from pathlib import Path
    ref = Path(os.environ["DG_REFERENCE_FILE"])
    before = ref.read_bytes()
    lib = R.verify("Test Reviewer")
    assert ref.read_bytes() == before
    assert lib["verified_by"] == "Test Reviewer" and R.is_verified()
    assert Path(os.environ["DG_REFERENCE_VERIFY_FILE"]).exists()
