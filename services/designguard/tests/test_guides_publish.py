import json

import pytest

from app import engine, guides, rcodes_ref, rules
from app.config import PUBLISHED_RULES_DIR
from tests.guide_fixtures import make_table_pdf

ROWS = [["Street Setbacks", "Primary Street", "6.0m", "4.0m", "2.0m", "", "WA R-Codes Vol 1", ""],
        ["Open Space", "Min. Total (% of site)", "50%", "", "", "", "WA R-Codes Vol 1", ""],
        ["Building Height", "Gable / Skillion Roof", "8.0m", "", "", "", "WA R-Codes Vol 1", ""],
        ["Building Height", "Pitched / Hipped Roof", "10.0m", "", "", "", "WA R-Codes Vol 1", ""]]


@pytest.fixture
def g(tmp_path):
    before = rcodes_ref.load()
    rcodes_ref.verify("Ref Reviewer")
    gd = guides.create("Wanneroo test", "council", "wanneroo", "WA", make_table_pdf(tmp_path, rows=ROWS).read_bytes(), [])
    guides.confirm_rows(gd["id"], gd["rows"], "Row Checker")
    guides.save(guides.compare(guides.get(gd["id"])))
    yield gd["id"]
    rcodes_ref.save(before)
    for f in PUBLISHED_RULES_DIR.rglob("wanneroo.json*"):
        f.unlink()


def rid(gid, key):
    return next(r["id"] for r in guides.get(gid)["rows"] if r["key"] == key)


def published(gid):
    return json.loads(guides.publish(gid, "Publisher").read_text(encoding="utf-8"))


def test_publish_only_decided_mapped_cells(g):
    guides.decide(g, rid(g, "primary_street_setback_m"), "R60", "correct", "Reviewer", value="3m")
    lib = published(g)
    assert lib["library"]["id"] == "wanneroo" and lib["library"]["status"] == "validated"
    (r,) = lib["rules"]
    assert r["id"] == "WANNEROO-primary_street_setback_m-R60" and r["measure"] == "front_setback_m"
    assert r["type"] == "min" and r["value"] == 3 and r["validated"] is True and r["validated_by"] == "Reviewer"
    assert r["applies_when"] == {"density_code": ["R60"]} and "Table 3.3a" in r["clause"]


def test_results_name_the_guide_edition_checked_against(g):
    guides.decide(g, rid(g, "primary_street_setback_m"), "R60", "correct", "Reviewer", value="3m")
    published(g)
    p = {"state": "WA", "council": "wanneroo", "density_code": "R60", "manual": {}, "files": []}
    (gl,) = engine.assess(p, {})["guides"]
    assert gl == {"name": "Wanneroo test", "layer": "council", "guide_id": g, "edition": 1,
                  "published_on": gl["published_on"], "published_by": "Publisher"}
    assert engine.assess({**p, "council": ""}, {})["guides"] == []


def test_result_checked_against_an_older_edition_is_flagged(g):
    guides.decide(g, rid(g, "primary_street_setback_m"), "R60", "correct", "Reviewer", value="3m")
    published(g)
    p = {"state": "WA", "council": "wanneroo", "density_code": "R60", "manual": {}, "files": []}
    p["results"] = engine.assess(p, {})
    assert rules.outdated_guides(p) == []
    lib_file = next(PUBLISHED_RULES_DIR.rglob("wanneroo.json"))
    lib = json.loads(lib_file.read_text(encoding="utf-8"))
    lib["library"]["edition"] = 2
    lib_file.write_text(json.dumps(lib), encoding="utf-8")
    assert rules.outdated_guides(p) == [{"name": "Wanneroo test", "checked_edition": 1, "current_edition": 2,
                                         "current_published_on": lib["library"]["published_on"]}]
    assert rules.outdated_guides({**p, "results": None}) == []
    row = next(x for x in guides.list_all() if x["id"] == g)
    assert row["edition"] == 1 and row["updated_on"] == guides.get(g)["uploaded_on"]


def test_publish_open_space_becomes_site_cover(g):
    guides.decide(g, rid(g, "open_space_min_pct"), "R20", "accept", "Reviewer")
    (r,) = published(g)["rules"]
    assert r["measure"] == "site_coverage_pct" and r["type"] == "max" and r["value"] == 50


def test_building_height_uses_lower_of_two(g):
    guides.decide(g, rid(g, "building_height_skillion_concealed_m"), "R20", "accept", "Reviewer")
    guides.decide(g, rid(g, "building_height_pitched_m"), "R20", "accept", "Reviewer")
    (r,) = [x for x in published(g)["rules"] if x["measure"] == "building_height_m"]
    assert r["value"] == 8 and "lower" in r["explanation"]


def test_not_applicable_is_not_published(g):
    guides.decide(g, rid(g, "primary_street_setback_m"), "R20", "not_applicable", "Reviewer")
    assert published(g)["rules"] == []


def test_project_density_code_applies(g):
    guides.decide(g, rid(g, "primary_street_setback_m"), "R40", "correct", "Reviewer", value="3m")
    guides.publish(g, "Publisher")
    p = {"state": "WA", "council": "wanneroo", "density_code": "R40"}
    loaded = rules.load_for_project(p)
    rule = next(r for r in loaded if r["id"] == "WANNEROO-primary_street_setback_m-R40")
    assert engine.applies(rule, p) and not engine.applies(rule, {**p, "density_code": ""})
    assert any(lib["id"] == "wanneroo" for lib in rules.catalog()["councils"]["WA"])


def test_republish_keeps_bak(g):
    guides.decide(g, rid(g, "primary_street_setback_m"), "R20", "accept", "Reviewer")
    path = guides.publish(g, "Publisher")
    guides.publish(g, "Publisher")
    assert path.with_name(path.name + ".bak").exists()


def test_changed_cell_downgraded_to_draft(g):
    r = rid(g, "primary_street_setback_m")
    guides.decide(g, r, "R20", "accept", "Reviewer")
    guides.publish(g, "Publisher")
    gd = guides.get(g)
    next(x for x in gd["rows"] if x["id"] == r)["values"]["R20"] = "5.0m"   # guide edited -> result changes
    guides.save(guides.compare(gd))
    (rule,) = published(g)["rules"]
    assert rule["validated"] is False and rule["value"] == 6


def test_publish_needs_name(g):
    with pytest.raises(ValueError):
        guides.publish(g, "")
