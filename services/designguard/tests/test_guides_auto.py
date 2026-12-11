"""Fewer manual calls on a guide: header rows skipped, text rows as a checklist, per-code cells read,
the guide's dwelling type applied, and bulk acceptance of plain matches by a named reviewer."""
import io

import pdfplumber
import pytest

from app import config, guide_report, guides, rcodes_ref


def row(rid, item, sub, values, reference="WA R-Codes Vol 1"):
    return {"id": rid, "item": item, "sub": sub, "key": guides.key_for(item, sub), "values": values,
            "principle": "", "reference": reference, "guide_status": "", "page": 1, "results": {}, "review": {}}


def guide(*rows, **extra):
    return {"id": "auto-1", "name": "Auto guide", "authority": "council", "authority_slug": "autotest", "state": "WA",
            "rows": list(rows), "changed_cells": [], **extra}


def res(g, rid, code):
    return next(r for r in g["rows"] if r["id"] == rid)["results"].get(code)


@pytest.fixture
def verified():
    before = rcodes_ref.load()
    rcodes_ref.verify("Ref Reviewer")
    yield
    rcodes_ref.save(before)
    config.REFERENCE_VERIFY_FILE.unlink(missing_ok=True)


def test_header_rows_get_no_result():
    g = guides.compare(guide(
        row("r1", "Compliance Item", "Sub-Requirement", {"R20": "Deemed-to-Comply", "R40": ""}),
        row("r2", "Compliance Topic", "Applicable Zone / Suburb Context", {"R20": "Key Rule", "R40": "Policy Reference"})))
    assert all(r["results"] == {} for r in g["rows"])


def test_text_row_is_a_checklist_and_blank_cells_are_skipped():
    g = guides.compare(guide(row("r1", "Vehicular Access", "Driveway Width (at street)",
                                 {"R20": "Min: 3.0m | Max: 6.0m | Min. 0.5m from boundary", "R40": "", "R60": ""})))
    assert res(g, "r1", "R20")["status"] == "checklist" and "no single figure" in res(g, "r1", "R20")["note"]
    assert res(g, "r1", "R40") is None and res(g, "r1", "R60") is None


def test_unmapped_row_with_a_figure_still_needs_judgement():
    g = guides.compare(guide(row("r1", "Garage Setbacks (minimum)", "Secondary Street", {"R20": "1.5m"})))
    assert res(g, "r1", "R20")["status"] == "needs_judgement"


def test_cell_giving_several_codes_is_read_for_its_own_code():
    g = guides.compare(guide(row("r1", "Site Area", "Minimum Lot Area per Dwelling", {"R15": "R15: 580m² R25: 300m²"})))
    c = res(g, "r1", "R15")
    assert c["status"] == "match" and c["guide"] == 580 and c["extra"] == ""


def test_cell_without_its_own_code_label_is_not_guessed():
    g = guides.compare(guide(row("r1", "Site Area", "Minimum Lot Area per Dwelling", {"R20": "R15: 580m² R25: 300m²"})))
    assert res(g, "r1", "R20")["guide"] is None and res(g, "r1", "R20")["status"] == "needs_judgement"


def test_bracketed_code_list_is_ignored():
    g = guides.compare(guide(row("r1", "Street Setbacks (minimum)", "Primary Street", {"R20": "6.0m (R20 & R25)"})))
    c = res(g, "r1", "R20")
    assert c["status"] == "match" and c["guide"] == 6.0 and c["extra"] == ""


def test_leading_figure_is_checked_and_the_variation_is_noted():
    g = guides.compare(guide(row("r1", "Street Setbacks (minimum)", "Primary Street",
                                 {"R60": "2.0m (1.5m–2.0m under LPP 3.3.22)"})))
    c = res(g, "r1", "R60")
    assert c["status"] == "match" and c["guide"] == 2.0
    assert c["extra"] == "(1.5m–2.0m under LPP 3.3.22)" and "Guide adds: (1.5m–2.0m under LPP 3.3.22)" in c["note"]


def test_site_area_min_and_average_in_one_cell():
    g = guides.compare(guide(row("r1", "Site Area", "Minimum Lot Area per Dwelling", {"R40": "180m² min (220m² avg)"})))
    c = res(g, "r1", "R40")
    assert c["status"] == "match" and c["guide"] == 180 and "220m² avg" in c["extra"]


def test_guide_dwelling_type_resolves_r30_to_r40():
    rows = lambda: [row("r1", "Street Setbacks (minimum)", "Primary Street", {"R40": "4.0m"})]  # noqa: E731
    assert res(guides.compare(guide(*rows())), "r1", "R40")["status"] == "needs_judgement"
    single = res(guides.compare(guide(*rows(), dwelling="single house")), "r1", "R40")
    assert single["status"] == "match" and single["rcodes"] == 4
    grouped = res(guides.compare(guide(*rows(), dwelling="grouped dwelling")), "r1", "R40")
    assert grouped["status"] == "mismatch" and grouped["rcodes"] == 3


def test_text_row_relabelled_to_checklist_keeps_its_decision():
    r = row("r1", "Crossover (Verge Crossing)", "Width & Construction Specs", {"R20": "Boundary: 3.0m–6.0m"})
    r["results"]["R20"] = {"status": "needs_judgement", "guide": None, "rcodes": None, "unit": "", "table": "",
                           "clause": "", "page": None, "note": ""}
    r["review"]["R20"] = {"decision": "accept", "by": "Reviewer", "on": "2026-12-10"}
    g = guides.compare(guide(r))
    assert res(g, "r1", "R20")["status"] == "checklist"
    assert g["rows"][0]["review"]["R20"]["by"] == "Reviewer" and g["changed_cells"] == []


def test_header_row_loses_old_result_and_decision():
    r = row("r1", "Compliance Item", "Sub-Requirement", {"R20": "Deemed-to-Comply"})
    r["results"]["R20"] = {"status": "needs_judgement", "guide": None, "rcodes": None}
    r["review"]["R20"] = {"decision": "not_applicable", "by": "Reviewer", "on": "2026-12-10"}
    g = guides.compare(guide(r))
    assert g["rows"][0]["results"] == {} and g["rows"][0]["review"] == {}


def test_accept_matches_takes_plain_matches_only(verified):
    decided = row("r3", "Street Setbacks (minimum)", "Secondary Street", {"R20": "1.5m"})
    g = guides.compare(guide(
        row("r1", "Street Setbacks (minimum)", "Primary Street", {"R20": "6.0m", "R60": "2.0m (1.5m under LPP 3.3.22)"}),
        row("r2", "Site Area", "Minimum Lot Area per Dwelling", {"R15": "R15: 580m² R25: 300m²", "R20": "999m²"}),
        decided))
    guides.save(g)
    guides.decide("auto-1", "r3", "R20", "not_applicable", "Earlier Reviewer")
    with pytest.raises(ValueError, match="reviewer"):
        guides.accept_matches("auto-1", " ")
    g, n = guides.accept_matches("auto-1", "Bulk Reviewer")
    rv = {r["id"]: r["review"] for r in g["rows"]}
    assert n == 2
    assert rv["r1"]["R20"]["by"] == "Bulk Reviewer" and rv["r1"]["R20"]["value"] == "6.0m"
    assert rv["r2"]["R15"]["value"] == "580m²" and guides.parse_value(rv["r2"]["R15"]["value"]) == (580.0, "m2")
    assert "R60" not in rv["r1"] and "R20" not in rv["r2"] and rv["r3"]["R20"]["by"] == "Earlier Reviewer"


def test_accept_matches_needs_verified_reference():
    guides.save(guides.compare(guide(row("r1", "Street Setbacks (minimum)", "Primary Street", {"R20": "6.0m"}))))
    if rcodes_ref.is_verified():
        pytest.skip("reference verified in this environment")
    with pytest.raises(ValueError, match="Verify the R-Codes"):
        guides.accept_matches("auto-1", "Reviewer")


def test_setting_dwelling_type_reruns_the_check():
    guides.save(guides.compare(guide(row("r1", "Street Setbacks (minimum)", "Primary Street", {"R40": "4.0m"}))))
    with pytest.raises(ValueError, match="Dwelling type"):
        guides.update_meta("auto-1", "Editor", dwelling="villa")
    g = guides.update_meta("auto-1", "Editor", dwelling="single house")
    assert g["dwelling"] == "single house" and res(g, "r1", "R40")["status"] == "match"
    assert guides.update_meta("auto-1", "Editor", dwelling="")["dwelling"] is None


def test_report_lists_checklist_and_leaves_out_header_rows():
    g = guides.compare(guide(
        row("r1", "Compliance Item", "Sub-Requirement", {"R20": "Deemed-to-Comply"}),
        row("r2", "Vehicular Access", "Driveway Width (at street)", {"R20": "Min: 3.0m | Max: 6.0m"}),
        dwelling="single house"))
    with pdfplumber.open(io.BytesIO(guide_report.guide_report_pdf(g, "Tester"))) as pdf:
        text = " ".join(p.extract_text() or "" for p in pdf.pages)
    assert "Checklist 1" in text and "Decided 0/1" in text and "single house" in text
    assert "Deemed-to-Comply" not in text


def _pdf_text(pdf: bytes) -> str:
    with pdfplumber.open(io.BytesIO(pdf)) as doc:
        return " ".join(p.extract_text() or "" for p in doc.pages)


def test_report_header_names_the_density_codes_and_one_code_gives_a_short_report():
    g = guides.compare(guide(row("r1", "Street Setbacks (minimum)", "Primary Street",
                                 {"R20": "6.0m", "R40": "9.9m", "R60": "2.0m"}), codes=["R20", "R40", "R60"],
                             dwelling="single house"))
    full = _pdf_text(guide_report.guide_report_pdf(g, "Tester"))
    assert "Density code R20, R40, R60" in full and "Decided 0/3" in full
    short = _pdf_text(guide_report.guide_report_pdf(g, "Tester", code="R40"))
    assert "(R40)" in short and "R40 (this report; the guide covers R20, R40, R60)" in short
    assert "Decided 0/1" in short and "Differs 1" in short and "9.9m" in short and "6.0m" not in short


def test_report_api_refuses_an_unknown_code():
    from fastapi.testclient import TestClient
    from app.main import app

    guides.save(guides.compare(guide(row("r1", "Street Setbacks (minimum)", "Primary Street", {"R20": "6.0m"}),
                                     codes=["R20"])))
    c = TestClient(app)
    assert c.get("/api/guides/auto-1/report.pdf?code=R99").status_code == 422
    r = c.get("/api/guides/auto-1/report.pdf?code=R20")
    assert r.status_code == 200 and "autotest-compliance-guide-R20.pdf" in r.headers["content-disposition"]
    r = c.get("/api/guides/auto-1/report.pdf?code=R20&format=detailed")
    assert r.status_code == 200 and "guide-check-auto-1-R20.pdf" in r.headers["content-disposition"]
