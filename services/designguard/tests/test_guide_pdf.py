"""The guide printed back in the compliance team's own format (guide_pdf.py) and the layout extract keeps for it."""
import io

import pdfplumber

from app import guide_pdf, guides
from tests.guide_fixtures import make_tables_pdf
from tests.test_guides_lot_types import LOT_TABLE, MATRIX_TABLE, TEXT_TABLE


def _text(pdf: bytes) -> tuple[int, str]:
    with pdfplumber.open(io.BytesIO(pdf)) as doc:
        return len(doc.pages), "\n".join(p.extract_text() or "" for p in doc.pages)


def _guide(tmp_path) -> dict:
    g = guides.extract(make_tables_pdf(tmp_path, [LOT_TABLE, TEXT_TABLE]))
    g.update(id="probe", name="Probe estate guide (fictional)", edition=1)
    return guides.compare(g)


def test_extract_keeps_each_tables_title_header_and_column_headings(tmp_path):
    ex = guides.extract(make_tables_pdf(tmp_path, [LOT_TABLE, TEXT_TABLE]))
    lot, text = ex["layout"]
    assert lot["title"] == "Table 1 - Estate lot typologies"
    assert lot["header"][:2] == ["Compliance Item", "Sub-Requirement"] and lot["header"][-1] == "Review Status"
    assert lot["col_index"] == {"R40-R60": 2, "R30-R40": 3, "R20-R25": 4}
    assert lot["columns"]["R30-R40"].startswith("Villa Lots")
    assert text["title"] == "Table 2 - Local policy overrides" and text["header"][0] == "Compliance Topic"
    assert ex["doc_title"] is None   # the PDF starts with a table title, not a document title


def test_drafting_note_is_read_without_the_page_footer():
    class Page:
        def extract_text(self):
            return "rows...\nDrafting Note: Always check the LDP\nbefore final drawings.\nPage 3 of 3 | Rev 2"
    assert guides._page_note(Page()) == "Always check the LDP before final drawings."


def test_pdf_has_the_guides_columns_and_review_status_and_fits_three_pages(tmp_path):
    pages, text = _text(guide_pdf.guide_pdf(_guide(tmp_path), "Paul Probe"))
    assert pages <= 3
    for heading in ("Compliance Item", "Sub-Requirement", "Deemed-to-Comply", "Design Principles", "Reference",
                    "Review Status", "Meets requirement", "Needs review", "N/A", "Villa Lots",
                    "Table 1 - Estate lot typologies", "Table 2 - Local policy overrides", "Compliance Topic",
                    "Lodge a crossover application", "Paul Probe"):
        assert heading in text, heading
    assert "compliant" not in text.lower()


def test_review_status_is_ticked_only_from_named_reviewers():
    row = {"results": {"R40": {"status": "match"}, "R60": {"status": "mismatch"}}, "review": {}}
    assert guide_pdf.review_status(row) == ("Needs review", "")
    row["review"] = {"R40": {"decision": "accept", "by": "Ann", "on": "2026-12-10"}}
    assert guide_pdf.review_status(row)[0] == "Needs review"   # R60 still undecided
    row["review"]["R60"] = {"decision": "correct", "by": "Bo", "on": "2026-12-11", "value": "7m"}
    assert guide_pdf.review_status(row) == ("Meets requirement", "Ann, Bo · 2026-12-11")
    row["review"] = {c: {"decision": "not_applicable", "by": "Ann", "on": "2026-12-10"} for c in ("R40", "R60")}
    assert guide_pdf.review_status(row)[0] == "N/A"
    assert guide_pdf.review_status({"results": {}, "review": {}}) == (None, "")


def test_result_line_under_each_figure():
    row = {"key": "primary_street_setback_m", "values": {"R40": "1.0m – 1.5m"},
           "results": {"R40": {"status": "needs_judgement", "rcodes": 4.0, "unit": ""}}, "review": {}}
    assert guide_pdf.result_line(row, "R40") == ("R-Codes 4m · judgement", "muted")   # unit from the measure
    row["results"]["R40"].update(status="mismatch", unit="m")
    assert guide_pdf.result_line(row, "R40") == ("R-Codes 4m", "bad")
    row["review"]["R40"] = {"decision": "correct", "value": "4.0m", "by": "Ann", "on": "2026-12-11"}
    assert guide_pdf.result_line(row, "R40")[0] == "Corrected (guide: 1.0m – 1.5m)"
    row["results"]["R40"]["status"] = "checklist"
    row["review"] = {}
    assert guide_pdf.result_line(row, "R40") is None


def test_one_code_column_only(tmp_path):
    pages, text = _text(guide_pdf.guide_pdf(_guide(tmp_path), "Paul Probe", code="R30-R40"))
    assert "Villa Lots" in text and "Cottage Lots" not in text and "Compliance Topic" not in text
    _, text = _text(guide_pdf.guide_pdf(_guide(tmp_path), "Paul Probe", code=guides.TEXT_COL))
    assert "Compliance Topic" in text and "Villa Lots" not in text


def test_side_by_side_table_prints_one_row_per_place(tmp_path):
    g = guides.extract(make_tables_pdf(tmp_path, [LOT_TABLE, MATRIX_TABLE]))
    g.update(id="probe", name="Probe estate guide (fictional)", edition=1)
    g = guides.compare(g)
    for r in g["rows"]:
        if r.get("item") == "Alkimos Beach":
            r["review"][guides.TEXT_COL] = {"decision": "accept", "by": "Ann", "on": "2026-12-11"}
    pages, text = _text(guide_pdf.guide_pdf(g, "Paul Probe"))
    assert "Table 3 - Side-by-side estates" in text and "Suburb & Local Council" in text
    assert text.count("Alkimos Beach") == 1 and "Hilbert (City of Armadale)" in text
    assert "Ann · 2026-12-11" in text   # both Alkimos Beach cells decided: one status for the place


def test_guide_uploaded_before_layouts_reads_it_from_its_stored_pdf(tmp_path):
    from fastapi.testclient import TestClient
    from app.main import app

    c = TestClient(app)
    pdf = make_tables_pdf(tmp_path, [LOT_TABLE, TEXT_TABLE]).read_bytes()
    g = c.post("/api/guides", data={"name": "Old upload (fictional)", "authority": "estate", "authority_slug": "oldup",
                                    "state": "WA", "links": "[]"}, files={"file": ("g.pdf", pdf, "application/pdf")}).json()
    stored = guides.get(g["id"])
    del stored["layout"], stored["doc_title"]
    guides.save(stored)
    _, text = _text(c.get(f"/api/guides/{g['id']}/report.pdf").content)
    assert "Table 1 - Estate lot typologies" in text and "Villa Lots" in text
    assert "layout" not in guides.get(g["id"])   # read for the PDF only, not written back
