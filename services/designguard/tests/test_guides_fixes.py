"""Final-review fixes: unit enforcement, live invalidation, row payload trust, confirmation gate, corrupt PDF, R-MD codes."""
import json

import pytest
from fastapi.testclient import TestClient

from app import guides, rcodes_ref
from app.config import GUIDES_DIR, PUBLISHED_RULES_DIR
from app.main import app
from tests.guide_fixtures import make_table_pdf

ROWS = [["Street Setbacks", "Primary Street", "6.0m", "4.0m", "2.0m", "", "WA R-Codes Vol 1", ""],
        ["Garage", "Width (% of frontage)", "6.0m", "50%", "50%", "", "WA R-Codes Vol 1", ""]]


@pytest.fixture
def gid(tmp_path):
    before = rcodes_ref.load()
    rcodes_ref.verify("Ref Reviewer")
    g = guides.create("Fixtown", "council", "fixtown", "WA", make_table_pdf(tmp_path, rows=ROWS).read_bytes(), [])
    guides.confirm_rows(g["id"], g["rows"], "Row Checker")
    guides.save(guides.compare(guides.get(g["id"])))
    yield g["id"]
    rcodes_ref.save(before)
    for f in PUBLISHED_RULES_DIR.rglob("fixtown.json*"):
        f.unlink()


def rid(gid, key):
    return next(r["id"] for r in guides.get(gid)["rows"] if r["key"] == key)


def test_correct_with_wrong_unit_rejected(gid):
    with pytest.raises(ValueError, match="unit"):
        guides.decide(gid, rid(gid, "primary_street_setback_m"), "R40", "correct", "Reviewer", value="60%")


def test_accept_wrong_unit_rejected(gid):
    with pytest.raises(ValueError, match="unit"):      # garage width "6.0m" vs R-Codes %
        guides.decide(gid, rid(gid, "garage_width_max_pct"), "R20", "accept", "Reviewer")


def test_publish_skips_wrong_unit_even_if_stored(gid):
    g = guides.get(gid)
    r = next(x for x in g["rows"] if x["key"] == "garage_width_max_pct")
    r["review"]["R20"] = {"decision": "accept", "value": "6.0m", "by": "X", "on": "2026-12-03"}
    guides.save(g)
    assert json.loads(guides.publish(gid, "P").read_text(encoding="utf-8"))["rules"] == []


def test_compare_downgrades_published_rule_without_republish(gid):
    r = rid(gid, "primary_street_setback_m")
    guides.decide(gid, r, "R20", "accept", "Reviewer")
    path = guides.publish(gid, "Publisher")
    g = guides.get(gid)
    next(x for x in g["rows"] if x["id"] == r)["values"]["R20"] = "5.0m"
    guides.save(guides.compare(g))
    (rule,) = json.loads(path.read_text(encoding="utf-8"))["rules"]
    assert rule["validated"] is False


def test_confirm_rows_ignores_injected_review_and_rejects_bad_values(gid):
    g = guides.get(gid)
    rows = [dict(x) for x in g["rows"]]
    rows[0]["review"] = {"R40": {"decision": "accept", "value": "4.0m", "by": "Mallory", "on": "2026-12-03"}}
    out = guides.confirm_rows(gid, rows, "Row Checker")
    assert "R40" not in out["rows"][0]["review"]
    with pytest.raises(ValueError):
        guides.confirm_rows(gid, [{"id": rows[0]["id"], "item": "x"}], "Row Checker")      # no values dict
    with pytest.raises(ValueError):
        guides.confirm_rows(gid, [{**rows[0], "values": {"R40": 5}}], "Row Checker")         # non-string value


def test_publish_needs_confirmed_rows(tmp_path):
    before = rcodes_ref.load()
    rcodes_ref.verify("Ref Reviewer")
    g = guides.create("Fixtown", "council", "fixtown", "WA", make_table_pdf(tmp_path, rows=ROWS).read_bytes(), [])
    try:
        with pytest.raises(ValueError, match="(?i)confirm"):
            guides.publish(g["id"], "Publisher")
    finally:
        rcodes_ref.save(before)


def test_corrupt_pdf_upload_422_and_no_orphan():
    c = TestClient(app)
    n = len(list(GUIDES_DIR.glob("*.pdf"))) if GUIDES_DIR.exists() else 0
    r = c.post("/api/guides", data={"name": "junk", "authority": "council", "authority_slug": "junk", "state": "WA"},
               files={"file": ("junk.pdf", b"%PDF-1.4 garbage", "application/pdf")})
    assert r.status_code == 422
    assert len(list(GUIDES_DIR.glob("*.pdf"))) == n


def test_rmd_header_normalised():
    assert guides.norm_code("RMD60") == "R-MD60" and guides.norm_code("R-MD 40") == "R-MD40" and guides.norm_code("r40") == "R40"
