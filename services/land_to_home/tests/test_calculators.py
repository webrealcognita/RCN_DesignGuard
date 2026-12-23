"""The V4 prototype's own assertions (test_engine.js 16, test_terrain.js 21, test_compliance.js 12), ported, plus the
platform's result words. These keep the Python engines matching the prototype's calculations."""
import pytest

from app import plan_check as C
from app import screening as S
from app import terrain as T
from app.numbers import InputError

LOT = {"width": 14, "depth": 32, "facing": "S", "front": 4.5, "rear": 3, "left": 1, "right": 1, "coverage": 60,
       "permeable": 20, "height": 8.5, "maxStoreys": 2, "fall": .6, "budget": 390000, "siteBase": 18000,
       "slopeRate": 10000, "contingency": 8, "paving": 40, "facadeCost": 3000, "estateCost": 4000, "servicesCost": 5000,
       "landCost": 310000, "bedrooms": 3, "productType": "Any", "source": "Demo", "verified": False, "soil": "Unknown",
       "obstacles": []}
P = {"name": "A", "type": "Single family", "width": 10.5, "depth": 19, "area": 190, "height": 4.5, "storeys": 1,
     "beds": 3, "base": 275000, "living": "rear", "mirror": True, "mirrorCost": 1500}


def run(lot=None, q=None):
    return S.analyze({**LOT, **(lot or {})}, [{**P, **(q or {})}])["results"][0]


# ------------------------------------------------------------------ test_engine.js (16)
def test_engine_fit_cost_and_orientation():
    r = run()
    assert r["best"]
    assert r["best"]["bearing"] == 0
    assert r["best"]["build"] == 335880
    assert r["best"]["total"] == 645880
    assert r["best"]["mirrored"] is False


@pytest.mark.parametrize("lot,q", [({}, {"width": 13}), ({"coverage": 30}, {}), ({"height": 3}, {}),
                                   ({"permeable": 70}, {}), ({"bedrooms": 4}, {}), ({"productType": "Dual key"}, {}),
                                   ({"obstacles": [{"x": 0, "y": 10, "w": 14, "d": 3}]}, {})])
def test_engine_exclusions_give_a_reason(lot, q):
    r = run(lot, q)
    assert not r["best"] and r["status"] == "NOT_SUITABLE" and r["failures"]


def test_engine_small_obstacle_still_fits_and_budget_flag():
    assert run({"obstacles": [{"x": 0, "y": 4, "w": 2, "d": 3}]})["best"]
    assert run({"budget": 100000})["status"] == "OVER_BUDGET"


def test_engine_facing_east_and_mirroring():
    assert run({"facing": "E"}, {"living": "right"})["best"]["bearing"] == 0
    assert run({"facing": "E"}, {"living": "left"})["best"]["mirrored"] is True


def test_engine_invalid_inputs():
    with pytest.raises(InputError):
        run({"width": ""})
    with pytest.raises(InputError):
        run({"obstacles": [{"x": 14, "y": 0, "w": 1, "d": 1}]})


# ------------------------------------------------------------------ test_terrain.js (21)
TT = {"mode": "demo", "source": "Test", "grid": [[100, 100], [100, 100]], "margin": 0, "strip": 0, "reuse": 1,
      "yield": 1, "cutRate": 30, "fillRate": 30, "importRate": 60, "exportRate": 80, "stripRate": 20, "wallRate": 400,
      "wallLinear": 100, "wallThreshold": .3, "wallMax": 1.2, "drainRate": 50, "rockFraction": 0, "rockRate": 100,
      "swell": 1.25, "uncertainty": .3, "platformStep": .1, "fixed": ""}
RECT = {"x": 0, "y": 0, "w": 10, "d": 10}
SLOPE = {**TT, "grid": [[100, 100], [102, 102]], "fixed": 101}


def opt(t, obs=None, rect=RECT):
    return T.optimize(T.prepare(t, 10, 10), rect, obs or [])


def test_terrain_flat_lot_costs_nothing():
    a = opt(TT)
    assert (a["cut"], a["fill"], a["cost"], a["rl"]) == (0, 0, 0, 100)


def test_terrain_balanced_slope():
    b = opt(SLOPE)
    assert (b["cut"], b["fill"], b["import"], b["export"], b["peak"]) == (25, 25, 0, 0, 1)
    assert sum(w["cost"] for w in b["walls"]) > 0
    c = opt({**SLOPE, "reuse": 0})
    assert (c["import"], c["export"]) == (25, 31.25)
    assert c["cost"] > b["cost"]


def test_terrain_deep_cut_needs_review():
    d = opt({**SLOPE, "fixed": 99})
    assert (d["cut"], d["fill"], d["review"]) == (200, 0, True)


def test_terrain_blocked_and_invalid():
    assert opt({**TT, "margin": 1})["blocked"] is True
    assert opt(TT, [{"x": 5, "y": 5, "w": 2, "d": 2}])["blocked"] is True
    with pytest.raises(InputError):
        T.prepare({**TT, "grid": [[100, 100], [100, ""]]}, 10, 10)
    with pytest.raises(InputError):
        T.prepare({**TT, "yield": 0}, 10, 10)
    assert T.prepare({"mode": "off"}, 10, 10) is None


def test_terrain_feeds_screening_cost():
    flat = {**TT, "grid": [[100] * 3] * 3}
    r = run({"terrain": flat})
    assert r["best"]["earthworks"]["cost"] == 0 and r["best"]["breakdown"]["earthworksOrSlope"] == 0


# ------------------------------------------------------------------ test_compliance.js (12)
CL = {"width": 14, "depth": 32, "front": 4, "rear": 3, "left": 1, "right": 1, "height": 8, "maxStoreys": 2,
      "coverage": 60, "permeable": 20, "paving": 20, "source": "Example", "verified": True, "obstacles": []}
CP = {"name": "L plan", "revision": "A", "measured": True, "height": 5, "storeys": 1,
      "parts": [{"name": "main", "x": 0, "y": 0, "w": 9, "d": 18}, {"name": "garage", "x": 9, "y": 0, "w": 3, "d": 6},
                {"name": "overlap", "x": 2, "y": 3, "w": 2, "d": 2}]}
CO = {"exclusionsConfirmed": True}


def test_plan_union_area_fit_and_pass():
    a = C.assess(CL, CP, CO)
    assert a["area"] == 180 and a["has_fit"] and a["confirmed"]
    assert all(r["status"] == "PASS" for r in a["rows"]) and a["outcome"] == "NO_BREACHES"


def test_plan_unconfirmed_is_verify_never_pass():
    a = C.assess({**CL, "verified": False}, CP, CO)
    assert a["rows"][0]["status"] == "VERIFY" and a["outcome"] == "REVIEW_REQUIRED"


def test_plan_no_fit():
    assert C.assess({**CL, "width": 12}, CP, CO)["has_fit"] is False
    assert C.assess({**CL, "obstacles": [{"x": 0, "y": 0, "w": 14, "d": 32}]}, CP, CO)["has_fit"] is False


def test_plan_fixed_siting_breach_is_review_without_validated_rule():
    a = C.assess(CL, CP, {**CO, "mode": "fixed", "x": 0, "y": 4})
    assert next(r for r in a["rows"] if r["name"] == "Left setback (m)")["status"] == "REVIEW"


def test_plan_breaches_need_action():
    assert C.assess({**CL, "coverage": 20}, CP, CO)["outcome"] != "NO_BREACHES"
    assert C.assess(CL, {**CP, "height": 9}, CO)["outcome"] != "NO_BREACHES"


def test_plan_invalid_inputs():
    with pytest.raises(InputError):
        C.assess({**CL, "front": ""}, CP, CO)
    with pytest.raises(InputError):
        C.assess(CL, {**CP, "parts": []}, CO)


# ------------------------------------------------------------------ platform result words
def test_plan_validated_rule_breach_is_fail():
    meta = {"coverage": {"validated": True}}
    a = C.assess({**CL, "coverage": 20}, CP, CO, meta)
    row = next(r for r in a["rows"] if r["name"].startswith("Building coverage"))
    assert row["status"] == "FAIL" and a["outcome"] == "ACTION_REQUIRED"


def test_plan_validated_rule_with_verify_on_breach_stays_review():
    meta = {"coverage": {"validated": True, "on_breach": "VERIFY"}}
    a = C.assess({**CL, "coverage": 20}, CP, CO, meta)
    assert next(r for r in a["rows"] if r["name"].startswith("Building coverage"))["status"] == "REVIEW"


def test_plan_missing_limit_is_verify():
    a = C.assess({**CL, "coverage": None}, CP, CO)
    assert next(r for r in a["rows"] if r["name"].startswith("Building coverage"))["status"] == "VERIFY"


def test_screening_blank_limit_is_not_checked_but_warned():
    res = S.analyze({**LOT, "coverage": None}, [P])
    assert res["results"][0]["best"] and any("site coverage" in w for w in res["warnings"])


def test_screening_needs_setbacks():
    with pytest.raises(InputError):
        run({"front": None})
    # Everything missing is named at once, not one at a time.
    with pytest.raises(InputError, match="lot width, street direction, front setback, rear setback"):
        run({"width": None, "facing": "", "front": None, "rear": " "})
    assert run({"front": 0, "left": 0})  # zero is a value, not a blank


def test_no_word_compliant_anywhere():
    text = repr(S.analyze(LOT, [P])) + repr(C.assess(CL, CP, CO))
    assert "compliant" not in text.lower()
