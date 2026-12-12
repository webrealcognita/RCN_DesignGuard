"""Markup and revision files: upload limits, PDF text and annotations, rules-only redline scan.

Ported from the v0.4 pilot (pypdf instead of PyMuPDF; no image library: images are checked by signature).
Text matches are evidence for a human reviewer, never a statement that a drawing is correct.
"""
import csv
import hashlib
import io
import re
import zipfile
from pathlib import Path

import openpyxl
from pypdf import PdfReader

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_PDF_PAGES = 80
MAX_SHEET_ROWS = 10000
MAX_SHEET_COLS = 100
ALLOWED = (".pdf", ".png", ".jpg", ".jpeg", ".csv", ".xlsx")
REDLINE = re.compile(r"^\s*(?:REDLINE|REVISION REQUEST|CHANGE REQUEST|MARKUP)\s*[:\-]\s*(.+)", re.I)
_IMAGE_MAGIC = (b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff")


def validate(data: bytes, filename: str) -> dict:
    """{sha256, size, pages}; pages is None for non-PDFs. Raises ValueError with a message for the user."""
    if not data:
        raise ValueError("The file is empty.")
    if len(data) > MAX_FILE_BYTES:
        raise ValueError("The file is larger than 20 MB.")
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED:
        raise ValueError("Only PDF, PNG, JPG, CSV and XLSX files are accepted.")
    pages = _pdf_pages(data) if ext == ".pdf" else None
    if ext == ".csv":
        _check_csv(data)
    elif ext == ".xlsx":
        _check_xlsx(data)
    elif ext in (".png", ".jpg", ".jpeg") and not data.startswith(_IMAGE_MAGIC):
        raise ValueError("The image file could not be read (PNG or JPG expected).")
    return {"sha256": hashlib.sha256(data).hexdigest(), "size": len(data), "pages": pages}


def _pdf_pages(data: bytes) -> int:
    if not data.startswith(b"%PDF-"):
        raise ValueError("This is not a PDF file.")
    try:
        reader = PdfReader(io.BytesIO(data))
        encrypted = reader.is_encrypted
        count = 0 if encrypted else len(reader.pages)
    except Exception as exc:
        if b"/Encrypt" in data:
            raise ValueError("Password-protected or encrypted PDFs are not supported.") from exc
        raise ValueError("The PDF could not be read.") from exc
    if encrypted:
        raise ValueError("Password-protected or encrypted PDFs are not supported.")
    if count > MAX_PDF_PAGES:
        raise ValueError(f"The PDF has {count} pages; the limit is {MAX_PDF_PAGES} pages.")
    return count


def _check_csv(data: bytes) -> None:
    try:
        lines = data.decode("utf-8-sig").splitlines()
    except UnicodeDecodeError as exc:
        raise ValueError("CSV files must be UTF-8 encoded.") from exc
    if len(lines) > MAX_SHEET_ROWS:
        raise ValueError("The CSV has more than 10,000 rows.")


def _check_xlsx(data: bytes) -> None:
    if not zipfile.is_zipfile(io.BytesIO(data)):
        raise ValueError("The XLSX workbook could not be read.")
    try:
        wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise ValueError("The XLSX workbook could not be read.") from exc
    try:
        if any((s.max_row or 0) > MAX_SHEET_ROWS or (s.max_column or 0) > MAX_SHEET_COLS for s in wb):
            raise ValueError("A sheet in the workbook has more than 10,000 rows or 100 columns.")
    finally:
        wb.close()


def _reader(data: bytes) -> PdfReader:
    return PdfReader(io.BytesIO(data))


def pdf_text(data: bytes) -> list[str]:
    """Extracted text per page (empty string for a page with no text layer)."""
    return [page.extract_text() or "" for page in _reader(data).pages]


def _annotation_notes(page) -> list[tuple[str, str]]:
    """(text, subtype) for every annotation on the page that carries text, popups excluded."""
    notes = []
    for ref in page.get("/Annots") or []:
        annot = ref.get_object()
        subtype = str(annot.get("/Subtype") or "").lstrip("/")
        text = str(annot.get("/Contents") or "").strip()
        if text and subtype != "Popup":
            notes.append((text, subtype or "Annotation"))
    return notes


def scan_pdf(data: bytes, filename: str) -> list[dict]:
    """Rules-only redline scan: annotations with text (confidence 0.9) and explicit change lines (0.75)."""
    found = []
    for n, page in enumerate(_reader(data).pages, start=1):
        for text, subtype in _annotation_notes(page):
            found.append({"page": n, "description": text[:2000], "evidence": f"PDF annotation: {subtype}",
                          "confidence": 0.9})
        for line in (page.extract_text() or "").splitlines():
            match = REDLINE.match(line)
            if match and match.group(1).strip():
                found.append({"page": n, "description": match.group(1).strip()[:2000],
                              "evidence": line.strip()[:300], "confidence": 0.75})
    return found


def sheet_rows(data: bytes, filename: str) -> list[tuple[str, list[list]]]:
    """(sheet name, rows) for a CSV or XLSX file; at most 10,001 rows per sheet."""
    ext = Path(filename).suffix.lower()
    if ext == ".csv":
        text = data.decode("utf-8-sig")
        return [("CSV", list(csv.reader(io.StringIO(text)))[:MAX_SHEET_ROWS + 1])]
    if ext == ".xlsx":
        wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        try:
            return [(s.title, [list(r) for r in s.iter_rows(values_only=True, max_row=MAX_SHEET_ROWS + 1)])
                    for s in wb]
        finally:
            wb.close()
    return []
