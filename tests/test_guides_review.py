import pytest

from app import guides, rcodes_ref
from tests.guide_fixtures import make_table_pdf


@pytest.fixture
def gid(tmp_path):
    before = rcodes_ref.load()
    g = guides.create("T", "council", "testcouncil", "WA", make_table_pdf(tmp_path).read_bytes(), [])
    guides.save(guides.compare(g))
    yield g["id"]
    rcodes_ref.save(before)


def rid(gid, key):
    return next(r["id"] for r in guides.get(gid)["rows"] if r["key"] == key)


def test_blocked_until_reference_verified(gid):
    with pytest.raises(ValueError, match="reference"):
        guides.decide(gid, rid(gid, "primary_street_setback_m"), "R20", "accept", "Reviewer")


def test_decide_needs_name(gid):
    rcodes_ref.verify("Ref Reviewer")
    with pytest.raises(ValueError, match="reviewer"):
        guides.decide(gid, rid(gid, "primary_street_setback_m"), "R20", "accept", " ")


def test_accept_match_without_citation_ok(gid):
    rcodes_ref.verify("Ref Reviewer")
    g = guides.decide(gid, rid(gid, "primary_street_setback_m"), "R20", "accept", "Reviewer")
    d = next(r for r in g["rows"] if r["key"] == "primary_street_setback_m")["review"]["R20"]
    assert d["decision"] == "accept" and d["by"] == "Reviewer" and d["on"] and d["value"] == "6.0m"


def test_accept_differing_needs_citation(gid):
    rcodes_ref.verify("Ref Reviewer")
    r = rid(gid, "primary_street_setback_m")      # R40 4.0m vs 3m; reference cites LPP 4.19 -> source_needed
    with pytest.raises(ValueError, match="citation"):
        guides.decide(gid, r, "R40", "accept", "Reviewer")
    g = guides.decide(gid, r, "R40", "accept", "Reviewer", citation="Wanneroo LPP 4.19 App 1")
    assert next(x for x in g["rows"] if x["id"] == r)["review"]["R40"]["citation"] == "Wanneroo LPP 4.19 App 1"


def test_correct_needs_parsable_value(gid):
    rcodes_ref.verify("Ref Reviewer")
    r = rid(gid, "primary_street_setback_m")
    with pytest.raises(ValueError, match="value"):
        guides.decide(gid, r, "R40", "correct", "Reviewer", value="three metres")
    g = guides.decide(gid, r, "R40", "correct", "Reviewer", value="3m", note="Table 3.3a")
    assert next(x for x in g["rows"] if x["id"] == r)["review"]["R40"]["value"] == "3m"


def test_unknown_decision_and_cell(gid):
    rcodes_ref.verify("Ref Reviewer")
    with pytest.raises(ValueError):
        guides.decide(gid, rid(gid, "primary_street_setback_m"), "R20", "approve", "Reviewer")
    with pytest.raises(KeyError):
        guides.decide(gid, "r999", "R20", "accept", "Reviewer")
