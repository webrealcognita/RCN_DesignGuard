"""POST /api/limits: a lot's limits from the applicable rules, before any drawing (used by Land-to-Home)."""
from app import limits


def test_limits_resolve_most_restrictive_with_provenance():
    out = limits.limits_for({"state": "NSW", "site_area_m2": 450, "frontage_m": 15})
    assert out["rules_considered"] > 0
    for m in out["limits"].values():
        assert m["rule_id"] and m["clause"] and isinstance(m["value"], float)
        assert isinstance(m["validated"], bool)
    assert set(out["limits"]) <= set(limits.MEASURES)


def test_unknown_lot_values_are_unresolved_not_guessed():
    out = limits.limits_for({"state": "NSW"})
    assert out["unresolved"], "NSW limit tables need the lot area and frontage"
    for u in out["unresolved"]:
        assert u["measure"] in limits.MEASURES and u["reason"]


def test_value_by_needs_the_zone():
    with_zone = limits.limits_for({"state": "VIC", "zone": "GRZ1", "building_type": "single-dwelling"})
    without = limits.limits_for({"state": "VIC", "building_type": "single-dwelling"})
    assert "site_coverage_pct" in with_zone["limits"]
    assert with_zone["limits"]["site_coverage_pct"]["value"] == 65
    assert any(u["measure"] == "site_coverage_pct" for u in without["unresolved"])


def test_limits_route_needs_view_permission(platform_as):
    body = {"state": "VIC", "zone": "GRZ1"}
    assert platform_as(["designguard.view"]).post("/api/limits", json=body).status_code == 200
    assert platform_as(["jobs.view"]).post("/api/limits", json=body).status_code == 403
    assert platform_as(["designguard.view"]).post("/api/limits", json={"state": "XX"}).status_code == 422
