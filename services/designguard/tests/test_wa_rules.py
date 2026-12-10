import importlib.util
from pathlib import Path

from app import engine

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("make_wa_rules", ROOT / "scripts" / "make_wa_rules.py")
gen = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gen)


def _rule(rid):
    return next(r for r in gen.build()["rules"] if r["id"] == rid)


def test_wa_json_matches_its_generator():
    # Re-run `python scripts/make_wa_rules.py` after changing the R-Codes reference library.
    assert gen.OUT.read_text(encoding="utf-8") == gen.render(gen.build())


def test_library_is_draft_and_cites_the_register_source():
    lib = gen.build()
    assert lib["library"]["status"] == "draft"
    assert all(not r.get("validated") for r in lib["rules"])
    assert {r["source_id"] for r in lib["rules"]} == {"wa-rcodes-vol1-v3-2026-04-10"}


def test_spot_values_from_the_official_tables():
    # Table B p.43 (Part B), Table 3.3a p.91 (Part C), Table D p.117-118, Table 3.2a p.90
    street = _rule("WA-RC-STREET-SETBACK")["value_by"]["values"]
    assert (street["R20"], street["R40"], street["R60"]) == (6, 4, 2)
    site = _rule("WA-RC-SITE-AREA")["value_by"]["values"]
    assert (site["R15"], site["R40"], site["R60"]) == (580, 180, 120)
    cover = _rule("WA-RC-SITE-COVER")["value_by"]["values"]
    assert (cover["R20"], cover["R40"], cover["R60"]) == (50, 55, 70)  # open space 50 / 45 -> cover; Part C 70
    height = _rule("WA-RC-BUILDING-HEIGHT")
    assert height["value_by"]["values"]["R20"] == 8 and height["on_breach"] == "VERIFY"


def _assess(manual, **project):
    p = {"id": "t", "files": [], "manual": manual, "state": "WA", "overlays": [], **project}
    return {f["rule_id"]: f["status"] for f in engine.assess(p, {})["findings"]}


def test_wa_job_gets_the_state_rules():
    got = _assess({"front_setback_m": 3.0, "site_area_m2": 500}, density_code="R20", building_type="single-dwelling")
    assert got["WA-RC-STREET-SETBACK"] == "REVIEW"  # 3 m < 6 m on a draft rule: never FAIL
    assert got["WA-RC-SITE-AREA"] == "PASS"


def test_unknown_density_code_is_verify_never_pass():
    got = _assess({"front_setback_m": 20.0})
    assert got["WA-RC-STREET-SETBACK"] == "VERIFY"


def test_height_between_the_roof_limits_is_verify():
    got = _assess({"building_height_m": 9.0}, density_code="R20")
    assert got["WA-RC-BUILDING-HEIGHT"] == "VERIFY"


def test_grouped_dwellings_are_left_to_part_c():
    got = _assess({"front_setback_m": 3.0}, density_code="R40", building_type="two-or-more-dwellings")
    assert "WA-RC-STREET-SETBACK" not in got
