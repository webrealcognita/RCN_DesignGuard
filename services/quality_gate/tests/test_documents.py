import io

import openpyxl
import pytest

from app import documents
from qg_fixtures import blank_pdf, encrypted_pdf, make_pdf, sample


@pytest.mark.parametrize("name,data", [
    ("plan.pdf", make_pdf([["SCALE 1:100"]])),
    ("photo.png", b"\x89PNG\r\n\x1a\n" + b"\0" * 64),
    ("photo.jpg", b"\xff\xd8\xff\xe0" + b"\0" * 64),
    ("photo.JPEG", b"\xff\xd8\xff\xe0" + b"\0" * 64),
    ("programme.csv", b"Activity,Start Date,Finish Date\nDrafting,2026-12-10,2026-12-12\n"),
])
def test_allowed_types(name, data):
    meta = documents.validate(data, name)
    assert meta["size"] == len(data) and len(meta["sha256"]) == 64
    assert meta["pages"] == (1 if name.endswith(".pdf") else None)


def test_xlsx_allowed():
    wb = openpyxl.Workbook()
    wb.active.append(["Item", "Quantity", "Unit Rate", "Amount"])
    buf = io.BytesIO()
    wb.save(buf)
    assert documents.validate(buf.getvalue(), "boq.xlsx")["pages"] is None


@pytest.mark.parametrize("name", ["virus.exe", "plan.dwg", "notes.docx", "noextension"])
def test_rejected_extensions(name):
    with pytest.raises(ValueError, match="PDF, PNG, JPG, CSV and XLSX"):
        documents.validate(b"data", name)


def test_empty_file_rejected():
    with pytest.raises(ValueError, match="empty"):
        documents.validate(b"", "plan.pdf")


def test_101mb_file_rejected():
    with pytest.raises(ValueError, match="larger than 100 MB"):
        documents.validate(b"%PDF-" + b"0" * (101 * 1024 * 1024), "big.pdf")


def test_301_page_pdf_rejected():
    """A full drawing set (about 250 pages) fits; the limit is 300 pages."""
    assert documents.validate(blank_pdf(300), "full_set.pdf")["pages"] == 300
    with pytest.raises(ValueError, match="300 pages"):
        documents.validate(blank_pdf(301), "long.pdf")


def test_encrypted_pdf_rejected():
    with pytest.raises(ValueError, match="[Pp]assword"):
        documents.validate(encrypted_pdf(), "locked.pdf")


def test_not_a_pdf_rejected():
    with pytest.raises(ValueError, match="not a PDF"):
        documents.validate(b"hello world", "fake.pdf")


def test_bad_image_and_csv_rejected():
    with pytest.raises(ValueError, match="image"):
        documents.validate(b"GIF89a....", "photo.png")
    with pytest.raises(ValueError, match="UTF-8"):
        documents.validate("Activité,Start\n".encode("cp1252"), "programme.csv")


def test_scan_pdf_on_demo_markup():
    tasks = documents.scan_pdf(sample("original_markup_DEMO.pdf"), "original_markup_DEMO.pdf")
    assert len(tasks) >= 1
    assert all(t["page"] >= 1 and t["description"] for t in tasks)
    by_text = {t["description"]: t for t in tasks}
    assert by_text["Confirm bedroom door swing meets client instruction"]["confidence"] == 0.9
    assert by_text["Move bedroom 2 door opening 250 mm east."]["confidence"] == 0.75
    assert "Change window W03 width to 1200 mm." in by_text


def test_scan_pdf_reads_each_page():
    data = make_pdf([["Nothing here"], ["MARKUP - Add note to sheet 2"], ["revision request: fix gutter"]])
    tasks = documents.scan_pdf(data, "set.pdf")
    assert [(t["page"], t["description"]) for t in tasks] == [(2, "Add note to sheet 2"), (3, "fix gutter")]


# ------------------------------------------------------------------ quality check rules (v0.4 rules())

def _kinds(found):
    return [(f["kind"], f["result"]) for f in found]


def test_checks_estimate_arithmetic_and_schedule():
    boq = b"Item,Qty,Unit Rate,Amount\nWall framing,3,120,360\nWindow,2,250,490\n"
    found = documents.checks([{"filename": "estimate.csv", "data": boq}])
    assert ("estimate_arithmetic", "FAIL") in _kinds(found) and ("estimate_structure", "PASS") in _kinds(found)
    fail = next(f for f in found if f["result"] == "FAIL")
    assert "row 3" in fail["explanation"] and fail["title"]
    programme = b"Activity,Start Date,Finish Date\nDrafting,2026-12-10,2026-12-08\n"
    found = documents.checks([{"filename": "programme.csv", "data": programme}])
    assert ("schedule_date_order", "FAIL") in _kinds(found)


def test_checks_demo_boq_and_schedule_are_clean():
    found = documents.checks([{"filename": "estimate_BOQ_DEMO.xlsx", "data": sample("estimate_BOQ_DEMO.xlsx")},
                              {"filename": "schedule_DEMO.csv", "data": sample("schedule_DEMO.csv")}])
    assert not [f for f in found if f["result"] == "FAIL"]
    assert ("estimate_structure", "PASS") in _kinds(found) and ("schedule_structure", "PASS") in _kinds(found)


def test_checks_unmapped_spreadsheet_needs_review():
    found = documents.checks([{"filename": "notes.csv", "data": b"Name,Colour\nA,Blue\n"}])
    assert ("unmapped_spreadsheet", "REVIEW") in _kinds(found)


def test_checks_pdf_revision_and_scale():
    found = documents.checks([{"filename": "plan.pdf", "data": make_pdf([["FLOOR PLAN"]])}])
    assert ("revision_control", "REVIEW") in _kinds(found) and ("drawing_scale", "REVIEW") in _kinds(found)
    found = documents.checks([{"filename": "rev.pdf", "data": sample("revised_DEMO.pdf")}])
    assert ("revision_control", "REVIEW") not in _kinds(found) and ("drawing_scale", "REVIEW") not in _kinds(found)
    blank = documents.checks([{"filename": "scan.pdf", "data": blank_pdf(1)}])
    assert ("searchable_text", "REVIEW") in _kinds(blank)


def test_checks_without_approved_pack_is_one_review():
    found = documents.checks([], "Toll Brothers", "TX / Dallas")
    assert [(f["kind"], f["result"], f["title"]) for f in found] == \
        [("regional_standard", "REVIEW", "No approved client/region rule pack")]
    draft = documents.checks([], "Simonds Homes", "VIC")   # only the unapproved .example pack exists
    assert [f["title"] for f in draft] == ["No approved client/region rule pack"]


def test_checks_with_approved_pack(tmp_path, monkeypatch):
    (tmp_path / "demo_homes__vic.json").write_text(
        '{"version": "test-1", "approved": true, "text_checks": ['
        '{"name": "Revision identifier present", "required_pattern": "\\\\bREV(?:ISION)?\\\\s*[A-Z0-9]+\\\\b"},'
        '{"name": "Master plan id present", "required_pattern": "\\\\bMASTER\\\\s*PLAN\\\\b"}]}', encoding="utf-8")
    monkeypatch.setattr(documents, "RULE_PACKS_DIR", tmp_path)
    found = documents.checks([{"filename": "rev.pdf", "data": sample("revised_DEMO.pdf")}], "Demo Homes", "VIC")
    results = {f["title"]: f["result"] for f in found}
    assert results["Revision identifier present"] == "PASS"
    assert results["Master plan id present"] == "REVIEW"
    assert any(f["kind"] == "regional_scope" and f["result"] == "REVIEW" for f in found)


def test_check_text_never_says_compliant():
    found = documents.checks([{"filename": "estimate.csv", "data": b"Qty,Rate,Amount\n1,2,3\n"}], "A", "B")
    assert all("compliant" not in (f["title"] + f["explanation"]).lower() for f in found)
