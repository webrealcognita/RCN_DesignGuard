import json

import pytest

from app import rcodes_ref as R


@pytest.fixture(autouse=True)
def _restore_reference():
    before = R.load()
    yield
    R.save(before)


def test_spot_check_values():
    assert R.lookup("primary_street_setback_m", "R40")["value"] == 3
    assert R.lookup("primary_street_setback_m", "R40")["page"] == 91
    keys = ("wall_height_max_m", "building_height_skillion_concealed_m", "building_height_pitched_m")
    assert [R.lookup(k, "R20")["value"] for k in keys] == [7, 8, 10]
    assert [R.lookup(k, "R60")["value"] for k in keys] == [10, 11, 13]
    assert R.lookup("site_area_min_m2", "R40")["value"] == 180
    assert R.lookup("site_area_avg_m2", "R40")["value"] == 220


def test_parts_and_rmd():
    assert R.part_for("R25") == "B" and R.part_for("R30") == "C" and R.part_for("R-MD40") == "C"
    assert R.base_code("R-MD60") == "R60" and R.base_code("r40") == "R40"
    assert R.lookup("primary_street_setback_m", "R-MD40")["value"] == 3


def test_table_2a_takes_nearest_higher():
    # Table 2a: height 4.2 -> row 4.5; length 9.5 -> column 10 -> 1.5
    assert R.lookup("boundary_setback_no_major_openings_m", "R20", wall_height=4.2, wall_length=9.5)["value"] == 1.5
    assert R.lookup("boundary_setback_with_major_openings_m", "R20", wall_height=3.5, wall_length=9)["value"] == 1.5
    assert R.lookup("boundary_setback_no_major_openings_m", "R20") is None          # conditions missing
    assert R.lookup("boundary_setback_no_major_openings_m", "R40", wall_height=6.2)["value"] == 1.5   # Table 3.4a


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
    d = R.load()
    d["items"][0]["value"] += 1
    R.save(d)
    assert not R.is_verified()
