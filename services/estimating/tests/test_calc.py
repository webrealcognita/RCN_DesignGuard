"""The ported calculations give the pilot's own regression figures (test_engine.js, test_v2.js)."""
import copy

import pytest

from app import measured as M
from app import rapid as R


def live_training():
    """The training estimate made approvable: real-looking sources, an estimator, every QA tick."""
    s = M.make(True, client="Training builder (fictional)", project="Example 180", estimator="Estimator")
    s["meta"]["demo"] = False
    for x in s["inputs"].values():
        x["source"] = "Synthetic test evidence"
    for x in s["rates"].values():
        x["source"] = "Synthetic test rate"
    s["checks"] = {k: True for k in s["checks"]}
    return s


def test_training_master_matches_pilot():
    a = M.evaluate(M.make(True))
    assert len(a["rows"]) == 51 and a["direct"] == 260556.5
    row = {r["code"]: r for r in a["rows"]}
    assert (row["030"]["net"], row["030"]["qty"], row["030"]["cost"]) == (26, 27.3, 8489)
    assert row["090"]["net"] == 571.8
    assert a["sell"] == M.jround((a["direct"] + a["contingency"]) / 0.8)
    assert any("Training data cannot be approved" in i["message"] for i in a["issues"])


def test_blank_master_is_all_open():
    a = M.evaluate(M.make())
    assert a["rows"][0]["cost"] is None and len(a["issues"]) > 100


def test_impossible_geometry_is_flagged():
    s = M.make(True)
    s["inputs"]["extOpen"]["value"] = 999
    assert any("External openings exceed" in i["message"] for i in M.evaluate(s)["issues"])


def test_fork_keeps_master_and_prices_variations():
    s = M.make(True)
    j = M.fork(s, "sales")
    j["inputs"]["tiles"]["value"] += 10
    assert next(r for r in j["base"]["rows"] if r["code"] == "100")["net"] == 38
    a = M.evaluate(j)
    assert next(r for r in a["rows"] if r["code"] == "100")["net"] == 48 and a["delta"] > 0
    j["deltas"].append({"code": "131", "net": -2, "qty": -2, "reason": "V1", "verified": True})
    assert next(r for r in M.evaluate(j)["rows"] if r["code"] == "131")["net"] == 40
    j["deltas"].append({"code": "131", "net": -999, "qty": -999, "reason": "V2", "verified": True})
    assert any("invalid quantity" in i["message"] for i in M.evaluate(j)["issues"])


def test_live_estimate_is_approvable_and_child_needs_its_own_review():
    s = live_training()
    a = M.evaluate(s)
    assert M.approvable(a), a["issues"]
    s["approved"] = {"reviewer": "Reviewer"}
    child = M.fork(s, "production")
    assert child["approved"] is None and child["base"]["approved"]


def test_csv_round_numbers_and_formula_guard():
    a = M.evaluate(M.make(True))
    text = M.boq_csv(a["rows"])
    assert text.count("\r\n") == 52 and '"030","Concrete"' in text and '"8489"' in text
    assert M.boq_csv([{"code": "X", "desc": "=HYPERLINK(1)", "net": -5.0}]).count("'=HYPERLINK") == 1
    assert '"-5"' in M.boq_csv([{"code": "X", "net": -5.0}])


def option(j, **kw):
    return {"id": "X", "group": "Power", "client": j["meta"]["client"], "masterRevision": j["base"]["revision"],
            "source": "test", "requires": [], "changes": [{"code": "131", "unit": "ea", "net": 2, "qty": 2}]} | kw


def test_option_bundles():
    j = M.fork(M.make(True, client="Training builder (fictional)"), "sales")
    res = M.apply_option(j, option(j))
    assert res["after"] - res["before"] == 180 and M.evaluate(j)["direct"] == res["before"]
    assert next(r for r in res["project"]["base"]["rows"] if r["code"] == "131")["net"] == 42
    for bad in (dict(client="wrong"), dict(requires=["missing"]), dict(changes=[{"code": "131", "unit": "m²", "net": 2, "qty": 2}]),
                dict(changes=[{"code": "131", "unit": "ea", "net": -100, "qty": -100}])):
        with pytest.raises(M.OptionError):
            M.apply_option(j, option(j, **bad))
    with pytest.raises(M.OptionError):
        M.apply_option(res["project"], option(j))            # same group again
    with pytest.raises(M.OptionError):
        M.apply_option(M.make(True), option(j))              # master: fork first


def test_rapid_matches_pilot():
    p = R.make(True)
    s = p["scenarios"][0]
    a = R.calc(p, s)
    assert a["issues"] == [] and a["area"] == 198 and len(a["rows"]) == 25
    assert (a["cost"], a["sell"], a["maxCost"], a["gap"]) == (333182.79, 458126.34, 305454.55, 27728.24)
    costs = [r["cost"] for r in R.compare(p)]
    assert costs[0] < costs[1] < costs[2]


def with_values(p, **kw):
    s = p["scenarios"][0]
    return {**s, "values": {**s["values"], **kw}}


def test_rapid_checks_and_two_storeys():
    p = R.make(True)
    assert R.calc(p, with_values(p, frontClad=101)).get("cost") is None
    for bad in (dict(frontOpen=50), dict(ground=None), dict(upper=80)):
        assert R.calc(p, with_values(p, **bad))["issues"]
    two = R.calc(p, with_values(p, upper=80, upperPerim=40, stairs=1))
    assert two["issues"] == [] and two["area"] == 278
    rows = {r["key"]: r for r in two["rows"]}
    assert rows["upper"]["qty"] == 80 and rows["foundation"]["qty"] == 186
    p2 = copy.deepcopy(p)
    p2["margin"] = 100
    assert R.calc(p2, p2["scenarios"][0])["issues"]
    p2 = copy.deepcopy(p)
    p2["rates"]["foundation"] = None
    assert R.calc(p2, p2["scenarios"][0])["issues"]


def test_rapid_blank_lists_what_is_missing():
    p = R.make()
    assert len(R.calc(p, p["scenarios"][0])["issues"]) == len(R.VARIABLES) + len(R.ELEMENTS)


def test_rapid_reference_isolation():
    p = R.make(True, client="C", region="VIC")
    ref = {"name": "X", "date": "2026-01-01", "source": "Approved", "client": "C", "region": "VIC", "currency": "AUD",
           "area": 200, "cost": 300000, "factor": 1.1}
    assert R.reference(p, ref)["normalised"] == 1650
    assert R.reference(p, {**ref, "client": "wrong"}) is None


def test_rapid_csv_is_labelled_concept_only():
    text = R.export_csv(R.make(True))
    assert text.startswith('"CONCEPT ESTIMATE ONLY') and "Premium facade" in text
