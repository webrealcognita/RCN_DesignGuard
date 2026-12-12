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


def test_21mb_file_rejected():
    with pytest.raises(ValueError, match="larger than 20 MB"):
        documents.validate(b"%PDF-" + b"0" * (21 * 1024 * 1024), "big.pdf")


def test_81_page_pdf_rejected():
    assert documents.validate(blank_pdf(80), "eighty.pdf")["pages"] == 80
    with pytest.raises(ValueError, match="80 pages"):
        documents.validate(blank_pdf(81), "long.pdf")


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
