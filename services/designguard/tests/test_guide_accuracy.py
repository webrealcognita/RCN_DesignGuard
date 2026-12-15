import copy

import pytest
from fastapi.testclient import TestClient

from app import guide_accuracy, guides, rcodes_ref
from app.main import app
from tests.guide_fixtures import make_table_pdf

SETBACK = "primary_street_setback_m"


@pytest.fixture
def g(tmp_path):
    before = rcodes_ref.load()
    yield guides.create("Acc", "council", "acctown", "WA", make_table_pdf(tmp_path).read_bytes(), [])
    rcodes_ref.save(before)


def _row(g, key):
    return next(r for r in g["rows"] if r["key"] == key)


def test_first_read_kept_at_upload(g):
    assert g["first_read"]["edition"] == 1
    assert [r["values"] for r in g["first_read"]["rows"]] == [r["values"] for r in g["rows"]]


def test_no_score_until_rows_confirmed(g):
    s = guide_accuracy.guide(g["id"])
    assert s["reading"] is None and s["checking"] is None


def test_reading_counts_values_the_reviewer_changed_and_rows_removed(g):
    rows = copy.deepcopy(g["rows"])
    _row({"rows": rows}, SETBACK)["values"]["R40"] = "4.5m"      # reviewer fixes one misread value
    removed = rows.pop()                                           # and drops a row that was not a figure row
    guides.confirm_rows(g["id"], rows, "Row Checker")
    rd = guide_accuracy.guide(g["id"])["reading"]
    filled = sum(1 for r in rows for v in r["values"].values() if v)
    assert rd["cells"] == filled and rd["correct"] == filled - 1
    assert rd["misread"] == [{"row_id": _row(g, SETBACK)["id"], "item": _row(g, SETBACK)["item"],
                              "sub": _row(g, SETBACK)["sub"], "code": "R40", "read": "4.0m", "confirmed": "4.5m"}]
    assert [x["row_id"] for x in rd["rows_removed"]] == [removed["id"]]


def test_unchanged_rows_read_fully_correct(g):
    guides.confirm_rows(g["id"], g["rows"], "Row Checker")
    rd = guide_accuracy.guide(g["id"])["reading"]
    assert rd["cells"] > 0 and rd["correct"] == rd["cells"] and not rd["misread"] and not rd["rows_removed"]


def test_checking_flags_a_corrected_match_as_false_match(g):
    guides.confirm_rows(g["id"], g["rows"], "Row Checker")
    guides.save(guides.compare(guides.get(g["id"])))
    rcodes_ref.verify("Ref Reviewer")
    res = _row(guides.get(g["id"]), SETBACK)["results"]
    rid = _row(g, SETBACK)["id"]
    assert res["R20"]["status"] == "match" and res["R60"]["status"] == "source_needed"
    guides.decide(g["id"], rid, "R20", "correct", "Reviewer", value="7m")      # check said match; reviewer disagrees
    guides.decide(g["id"], rid, "R60", "correct", "Reviewer", value="2m")      # check said differs; reviewer agrees
    ck = guide_accuracy.guide(g["id"])["checking"]
    assert ck["false_match"] == 1 and ck["caught"] == 1
    assert ck["false_matches"][0]["code"] == "R20" and ck["false_matches"][0]["corrected"] == "7m"


def test_accepted_match_and_cited_variation_agree(g):
    guides.confirm_rows(g["id"], g["rows"], "Row Checker")
    guides.save(guides.compare(guides.get(g["id"])))
    rcodes_ref.verify("Ref Reviewer")
    rid = _row(g, SETBACK)["id"]
    guides.decide(g["id"], rid, "R20", "accept", "Reviewer")
    guides.decide(g["id"], rid, "R60", "accept", "Reviewer", citation="LPP 4.19")
    ck = guide_accuracy.guide(g["id"])["checking"]
    assert ck["agreed"] == 1 and ck["variation"] == 1 and ck["false_match"] == 0


def test_other_states_score_reading_only(tmp_path):
    g = guides.create("Vic", "council", "victown", "VIC", make_table_pdf(tmp_path).read_bytes(), [])
    guides.confirm_rows(g["id"], g["rows"], "Row Checker")
    s = guide_accuracy.guide(g["id"])
    assert s["reading"]["cells"] > 0 and s["checking"] is None


def test_confirmed_guide_without_first_read_is_read_again(g):
    guides.confirm_rows(g["id"], g["rows"], "Row Checker")
    old = guides.get(g["id"])
    old.pop("first_read")
    guides.save(old)
    rd = guide_accuracy.guide(g["id"])["reading"]
    assert rd["reread"] is True and rd["correct"] == rd["cells"]
    assert guides.get(g["id"])["first_read"]["reread"] is True


def test_new_edition_keeps_its_own_first_read(g, tmp_path):
    g2 = guides.new_edition(g["id"], make_table_pdf(tmp_path, blank="R60").read_bytes(), "Uploader")
    assert g2["first_read"]["edition"] == 2
    assert _row(g2["first_read"], SETBACK)["values"]["R60"] is None


def test_overview_and_api(g):
    guides.confirm_rows(g["id"], g["rows"], "Row Checker")
    c = TestClient(app)
    ov = c.get("/api/guides/accuracy").json()
    mine = next(x for x in ov["guides"] if x["id"] == g["id"])
    assert mine["confirmed"] and isinstance(mine["reading"]["misread"], int)
    assert ov["states"]["WA"]["scored"] >= 1 and ov["total"]["cells"] >= mine["reading"]["cells"]
    d = c.get(f"/api/guides/{g['id']}/accuracy").json()
    assert d["reading"]["misread"] == [] and c.get("/api/guides/nope-1/accuracy").status_code == 404
