from app import sheets
from qg_fixtures import make_pdf


def test_sheet_ids_drawing_number():
    assert sheets.sheet_ids("DWG NO: A-102") == {"A102"}


def test_sheet_ids_sheet_of():
    assert sheets.sheet_ids("SHEET 3 OF 7") == {"3"}


def test_sheet_ids_discipline_code():
    assert sheets.sheet_ids("A101 FLOOR PLAN") == {"A101"}
    assert sheets.sheet_ids("sheet a101") == {"A101"}


def test_sheet_ids_ignore_density_codes_and_lots():
    assert sheets.sheet_ids("R30 density LOT 101") == set()
    assert sheets.sheet_ids("") == set()


def test_sheet_ids_ignore_cross_references_paper_sizes_and_years():
    assert sheets.sheet_ids("refer to sheet 3") == set()
    assert sheets.sheet_ids("SHEET: A3") == set()
    assert sheets.sheet_ids("SHEET SIZE A3") == set()
    assert sheets.sheet_ids("DWG 2026") == set()
    assert sheets.sheet_ids("DRAWING NO. 2024") == set()
    assert sheets.sheet_ids("DWG NO: 3") == {"3"}


def test_page_text():
    data = make_pdf([["SHEET A101"], ["SHEET A102"]])
    assert "A102" in sheets.page_text(data, "plans.pdf", 2)
    assert sheets.page_text(data, "plans.pdf", 3) == ""
    assert sheets.page_text(data, "plans.pdf", 0) == ""
    assert sheets.page_text(data, "photo.png", 1) == ""
    assert sheets.page_text(b"not a pdf", "plans.pdf", 1) == ""


def _page(doc, page, text=""):
    return {"doc": doc, "page": page, "text": text}


def test_match_revised_sheet_id_before_page_number():
    revised = [_page("rev.pdf", 1, "DWG NO: A-100"), _page("rev.pdf", 2, "DWG NO: A-101")]
    assert sheets.match_revised("REV A | SHEET A101", 1, revised) == [{"doc": "rev.pdf", "page": 2}]


def test_match_revised_same_page_without_ids():
    revised = [_page("a.pdf", 1), _page("a.pdf", 2), _page("b.pdf", 1), _page("b.pdf", 2)]
    assert sheets.match_revised("bedroom door", 2, revised) == [{"doc": "a.pdf", "page": 2},
                                                                {"doc": "b.pdf", "page": 2}]
    unmatched_id = [_page("a.pdf", 1, "SHEET A200"), _page("a.pdf", 2, "SHEET A201")]
    assert sheets.match_revised("SHEET A101", 2, unmatched_id) == [{"doc": "a.pdf", "page": 2}]


def test_match_revised_image_is_page_one_only():
    revised = [_page("photo.jpg", 1)]
    assert sheets.match_revised("", 1, revised) == [{"doc": "photo.jpg", "page": 1}]
    assert sheets.match_revised("", 2, revised) == []


def test_match_revised_nothing_matches():
    assert sheets.match_revised("SHEET A101", 3, [_page("a.pdf", 1, "SHEET A200")]) == []
    assert sheets.match_revised("SHEET A101", 1, []) == []


def test_match_revised_at_most_two():
    by_id = [_page(f"r{i}.pdf", 1, "SHEET A101") for i in range(4)]
    assert len(sheets.match_revised("SHEET A101", 5, by_id)) == 2
    by_page = [_page(f"r{i}.pdf", 1) for i in range(4)]
    assert len(sheets.match_revised("", 1, by_page)) == 2
