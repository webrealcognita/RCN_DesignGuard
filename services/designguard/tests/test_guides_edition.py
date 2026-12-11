"""A corrected guide uploaded as a new edition of the same guide."""
import json

import pytest

from app import guides, rcodes_ref
from app.config import GUIDES_DIR, PUBLISHED_RULES_DIR
from tests.guide_fixtures import make_cid_pdf, make_table_pdf

ROWS = [["Street Setbacks", "Primary Street", "6.0m", "4.0m", "2.0m", "", "WA R-Codes Vol 1", ""],
        ["Street Setbacks", "Secondary Street", "1.5m", "1.0m", "1.0m", "", "WA R-Codes Vol 1", ""]]


@pytest.fixture
def g(tmp_path):
    before = rcodes_ref.load()
    rcodes_ref.verify("Ref Reviewer")
    gd = guides.create("Edition test", "council", "edtest", "WA", make_table_pdf(tmp_path, rows=ROWS).read_bytes(), [])
    guides.confirm_rows(gd["id"], gd["rows"], "Row Checker")
    guides.save(guides.compare(guides.get(gd["id"])))
    yield gd["id"]
    rcodes_ref.save(before)
    for f in PUBLISHED_RULES_DIR.rglob("edtest.json*"):
        f.unlink()
    for f in GUIDES_DIR.glob(f"{gd['id']}*"):
        f.unlink()


def pdf(tmp_path, rows):
    d = tmp_path / "next"
    d.mkdir(exist_ok=True)
    return make_table_pdf(d, rows=rows).read_bytes()


def row(gid, sub):
    return next(r for r in guides.get(gid)["rows"] if r["sub"] == sub)


def test_unchanged_cells_keep_decisions_changed_cells_need_new_ones(g, tmp_path):
    rid = row(g, "Primary Street")["id"]
    guides.decide(g, rid, "R20", "accept", "Reviewer")
    guides.decide(g, rid, "R60", "correct", "Reviewer", value="3m")
    fixed = [["Street Setbacks", "Primary Street", "6.0m", "4.0m", "3.0m", "", "WA R-Codes Vol 1", ""], ROWS[1]]
    out = guides.new_edition(g, pdf(tmp_path, fixed), "Paul")
    r = row(g, "Primary Street")
    assert r["id"] == rid and r["review"]["R20"]["decision"] == "accept"
    assert "R60" not in r["review"] and r["results"]["R60"]["guide"]          # checked again, undecided
    assert out["edition"] == 2 and out["rows_confirmed_by"] is None
    assert out["edition_changes"] == [{"kind": "changed", "row_id": rid, "item": "Street Setbacks",
                                       "sub": "Primary Street", "code": "R60", "before": "2.0m", "after": "3.0m"}]
    assert [rid, "R60"] in out["changed_cells"]
    assert out["editions"][-1] | {"uploaded_on": None} == {"edition": 2, "uploaded_on": None, "uploaded_by": "Paul",
                                                         "changes": 1, "decisions_kept": 1}
    assert (GUIDES_DIR / f"{g}.e1.pdf").exists() and guides.pdf_path(g).exists()
    assert guides._summary(guides.get(g))["edition"] == 2


def test_added_and_removed_rows_are_listed(g, tmp_path):
    old_ids = {r["id"] for r in guides.get(g)["rows"]}
    rows = [ROWS[0], ["Boundary Wall", "Height", "3.5m", "3.5m", "3.5m", "", "WA R-Codes Vol 1", ""]]
    out = guides.new_edition(g, pdf(tmp_path, rows), "Paul")
    kinds = {(c["kind"], c["sub"]) for c in out["edition_changes"]}
    assert ("added", "Height") in kinds and ("removed", "Secondary Street") in kinds
    new_row = row(g, "Height")
    assert new_row["id"] not in old_ids


def test_changed_cell_makes_its_published_rule_draft(g, tmp_path):
    rid = row(g, "Primary Street")["id"]
    guides.decide(g, rid, "R60", "correct", "Reviewer", value="3m")
    path = guides.publish(g, "Publisher")
    assert json.loads(path.read_text(encoding="utf-8"))["library"]["edition"] == 1
    fixed = [["Street Setbacks", "Primary Street", "6.0m", "4.0m", "", "", "WA R-Codes Vol 1", ""], ROWS[1]]
    guides.new_edition(g, pdf(tmp_path, fixed), "Paul")
    (rule,) = json.loads(path.read_text(encoding="utf-8"))["rules"]
    assert rule["validated"] is False and "re-decide" in rule["explanation"]


def test_unreadable_edition_keeps_the_current_one(g, tmp_path):
    before = guides.get(g)
    with pytest.raises(ValueError, match="current edition is kept"):
        guides.new_edition(g, make_cid_pdf(tmp_path).read_bytes(), "Paul")
    assert guides.get(g) == before and not list(GUIDES_DIR.glob(f"{g}.next.pdf"))


def test_new_edition_needs_a_name(g, tmp_path):
    with pytest.raises(ValueError, match="Name the person"):
        guides.new_edition(g, pdf(tmp_path, ROWS), " ")


def test_delete_removes_earlier_editions(g, tmp_path):
    guides.new_edition(g, pdf(tmp_path, ROWS), "Paul")
    guides.delete(g, "Paul")
    assert not list(GUIDES_DIR.glob(f"{g}*"))
