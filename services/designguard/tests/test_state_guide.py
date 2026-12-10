"""State compliance guides: generated from the state rule libraries, never a statement of compliance."""
import io

import pdfplumber
import pytest

from app import sources, state_guide


def _text(pdf: bytes) -> str:
    with pdfplumber.open(io.BytesIO(pdf)) as d:
        return "\n".join(p.extract_text() or "" for p in d.pages)


@pytest.fixture(autouse=True)
def _register():
    sources.seed()


def test_every_state_is_listed_with_its_rule_counts():
    out = {g["state"]: g for g in state_guide.state_guides()}
    assert list(out) == ["ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA"]
    assert out["WA"]["counts"]["rules"] == 7 and out["WA"]["counts"]["draft"] == 7
    assert out["NSW"]["counts"]["rules"] == 10 and out["NSW"]["library"]["status"] == "draft"
    counts = {s: g["counts"]["rules"] for s, g in out.items()}
    assert counts == {"ACT": 9, "NSW": 10, "NT": 9, "QLD": 7, "SA": 19, "TAS": 24, "VIC": 14, "WA": 7}
    assert out["ACT"]["library"]["status"] == "draft"


def test_wa_guide_carries_the_density_code_table_and_source():
    g = state_guide.state_guide("wa")
    assert g["state"] == "WA" and g["name"] == "Western Australia"
    sb = next(r for r in g["rules"] if r["id"] == "WA-RC-STREET-SETBACK")
    assert sb["library_id"] == "WA" and sb["section"] == "state"
    assert sb["requirement"] == "min. by density code (table)" and sb["table_key"] == "density_code"
    assert {"key": "R40", "value": 4, "text": "4 m"} in sb["table"]
    assert sb["applies"] == "Building type: Single dwelling"
    assert sb["source"]["id"] == "wa-rcodes-vol1-v3-2026-04-10"
    assert sb["status"] == "draft" and "not validated" in sb["status_text"]
    assert "NCC-RH-01" in {r["id"] for r in g["national"]}
    assert "NCC-EE-01" not in {r["id"] for r in g["national"]}   # limited to VIC


def test_vic_guide_shows_fixed_and_calculated_figures():
    rules = {r["id"]: r for r in state_guide.state_guide("VIC")["rules"]}
    assert rules["VIC-A6"]["requirement"] == "min. 20 %"
    assert rules["VIC-A10"]["requirement"].startswith("min. ")
    assert rules["VIC-A2-1"]["on_breach_verify"] is True
    assert rules["VIC-GRZ-H"]["applies"] == "Building type: Single dwelling; Zone: GRZ*"
    assert rules["VIC-BAL"]["applies"] == "Overlay: BMO, BPA"
    assert "NCC-EE-01" in {r["id"] for r in state_guide.state_guide("VIC")["national"]}


def test_unknown_state_is_refused():
    with pytest.raises(LookupError):
        state_guide.state_guide("XX")


def test_pdf_lists_rules_and_never_says_compliant():
    text = _text(state_guide.state_guide_pdf(state_guide.state_guide("WA"), "Riley Reviewer"))
    assert "Western Australia compliance guide" in text and "Riley Reviewer" in text
    assert "WA-RC-STREET-SETBACK" in text and "R40: 4 m" in text and "NCC-RH-01" in text
    assert "Source: Residential Design Codes Volume 1" in text
    assert "Not an approval and not a statement of compliance." in text
    assert "compliant" not in text.lower()


@pytest.mark.parametrize("state", ["NT", "SA", "NSW"])
def test_pdf_shows_every_rule_id_on_one_line(state):
    g = state_guide.state_guide(state)
    lines = _text(state_guide.state_guide_pdf(g, "Riley Reviewer")).splitlines()
    for r in g["rules"] + g["national"]:
        assert any(r["id"] in line for line in lines), r["id"]


def test_rule_column_fits_the_longest_id_within_limits():
    entry = lambda i: {"id": i}  # noqa: E731
    assert state_guide._id_col_width([entry("WA-RC-SITE-AREA")]) == state_guide.ID_COL_MIN
    wide = state_guide._id_col_width([entry("NT-NTPS-FRONT-SETBACK-MRHR")])
    assert state_guide.ID_COL_MIN < wide < state_guide.ID_COL_MAX
    assert state_guide._id_col_width([entry("X" * 40)]) == state_guide.ID_COL_MAX


def test_pdf_for_a_state_with_no_rules_says_so():
    empty = {**state_guide.state_guide("ACT"), "rules": []}   # every state has rules now
    text = _text(state_guide.state_guide_pdf(empty, "Riley Reviewer"))
    assert "No rules are configured for this state yet." in text and "NCC-RH-01" in text


def test_api_serves_list_guide_and_pdf(platform):
    assert len(platform.get("/api/state-guides").json()) == 8
    assert platform.get("/api/state-guides/VIC").json()["state"] == "VIC"
    assert platform.get("/api/state-guides/XX").status_code == 404
    r = platform.get("/api/state-guides/WA/guide.pdf")
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    assert 'filename="state-guide-WA.pdf"' in r.headers["content-disposition"]


def test_nsw_guide_shows_limit_tables_by_lot_area_and_width():
    g = state_guide.state_guide("NSW")
    rear = next(r for r in g["rules"] if r["id"] == "NSW-HC-REAR-SETBACK")
    assert rear["requirement"] == "min. by site area and building height (table)" and rear["table_key"] == "value_table"
    assert {"key": "site area over 300 up to 900 m², building height over 4.5 m", "value": 8, "text": "8 m",
            "verify": True, "firm": 3} in rear["table"]
    assert rear["source"]["id"] == "nsw-codes-sepp-2008-2026-12-04"
    text = _text(state_guide.state_guide_pdf(g, "Riley Reviewer"))
    flat = " ".join(text.split())
    assert "NSW-HC-GFA" in flat and "0.25 × site area + 150" in flat and "under 3 m is a shortfall" in flat
    assert "compliant" not in text.lower()
