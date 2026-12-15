"""Markup and revision files: upload limits, PDF text and annotations, rules-only redline scan.

Ported from the v0.4 pilot (pypdf instead of PyMuPDF; no image library: images are checked by signature).
Text matches are evidence for a human reviewer, never a statement that a drawing is correct.
"""
import csv
import hashlib
import io
import json
import re
import zipfile
from datetime import date, datetime
from pathlib import Path

import openpyxl
from pypdf import PdfReader

from .config import RULE_PACKS_DIR

MAX_FILE_MB = 100   # a full drawing set (about 250 sheets) fits; same limits in apps/web/src/lib/qgFiles.ts
MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024
MAX_PDF_PAGES = 300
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
        raise ValueError(f"The file is larger than {MAX_FILE_MB} MB.")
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


# ------------------------------------------------------------------ quality check (v0.4 rules())

def _finding(kind: str, result: str, title: str, explanation: str) -> dict:
    return {"kind": kind, "result": result, "title": title, "explanation": explanation}


def checks(docs: list[dict], client: str = "", region: str = "") -> list[dict]:
    """Deterministic checks of the revised files ({filename, data}): drawing labels, BOQ and schedule
    spreadsheets, approved client/region rule packs. Each item is {kind, result, title, explanation}."""
    found, texts = [], []
    for d in docs:
        ext = Path(d["filename"]).suffix.lower()
        if ext in (".csv", ".xlsx"):
            found += spreadsheet_checks(d["data"], d["filename"])
        elif ext == ".pdf":
            pages = pdf_text(d["data"])
            texts += pages
            found += _drawing_checks(d["filename"], " ".join(pages).lower())
    return found + region_pack_checks(texts, client, region)


def _drawing_checks(name: str, text: str) -> list[dict]:
    found = []
    if not text.strip():
        found.append(_finding("searchable_text", "REVIEW", "No selectable text",
                              f"{name}: no selectable text. Visual inspection is required."))
    if "revision" not in text and not re.search(r"\brev\s*[a-z0-9]+\b", text):
        found.append(_finding("revision_control", "REVIEW", "Revision label not found",
                              f"{name}: revision indicator not found in extracted text; visually check the title block."))
    if not re.search(r"\b(scale|nts|not to scale)\b", text):
        found.append(_finding("drawing_scale", "REVIEW", "Drawing scale not found",
                              f"{name}: drawing scale not located in extracted text; check each sheet manually."))
    return found


def _normalised(x) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(x or "").lower())


def _column(header: list, names: list[str]) -> int | None:
    look = {_normalised(v): i for i, v in enumerate(header)}
    return next((look[_normalised(n)] for n in names if _normalised(n) in look), None)


def _number(x) -> float | None:
    if isinstance(x, (int, float)) and not isinstance(x, bool):
        return float(x)
    if x is None:
        return None
    s = str(x).replace(",", "").replace("$", "").replace("AUD", "").replace("USD", "").strip()
    try:
        return float(s)
    except ValueError:
        return None


def _date(x) -> date | None:
    if isinstance(x, datetime):
        return x.date()
    if isinstance(x, date):
        return x
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%b-%Y"):
        try:
            return datetime.strptime(str(x or "").strip(), fmt).date()
        except ValueError:
            pass
    return None


def _cell(line: list, i: int):
    return line[i] if i < len(line) else None


def _estimate_checks(name: str, sheet: str, rows: list[list], q: int, r: int, a: int) -> list[dict]:
    found = []
    for n, line in enumerate(rows[1:], start=2):
        qty, rate, amount = _number(_cell(line, q)), _number(_cell(line, r)), _number(_cell(line, a))
        if qty is None or rate is None or amount is None:
            continue
        expected = round(qty * rate, 2)
        if abs(expected - amount) > max(.02, abs(expected) * .001):
            found.append(_finding("estimate_arithmetic", "FAIL", "Quantity × rate does not match the amount",
                                  f"{name} / {sheet} row {n}: quantity × rate = {expected:,.2f}; amount = {amount:,.2f}."))
    found.append(_finding("estimate_structure", "PASS", "Estimate columns mapped",
                          f"{name} / {sheet}: quantity, rate and amount columns mapped; arithmetic mismatches "
                          "separately flagged."))
    return found


def _schedule_checks(name: str, sheet: str, rows: list[list], s: int, f: int) -> list[dict]:
    found = []
    for n, line in enumerate(rows[1:], start=2):
        start, finish = _date(_cell(line, s)), _date(_cell(line, f))
        if start and finish and finish < start:
            found.append(_finding("schedule_date_order", "FAIL", "Finish date is before the start date",
                                  f"{name} / {sheet} row {n}: finish date precedes start date."))
    found.append(_finding("schedule_structure", "PASS", "Schedule columns mapped",
                          f"{name} / {sheet}: start and finish columns mapped; date-order mismatches separately flagged."))
    return found


def spreadsheet_checks(data: bytes, filename: str) -> list[dict]:
    """BOQ / estimate (quantity × rate = amount) and schedule (finish not before start) checks."""
    found, mapped = [], False
    for sheet, rows in sheet_rows(data, filename):
        if not rows:
            continue
        header = [str(x or "") for x in rows[0]]
        q = _column(header, ["quantity", "qty"])
        r = _column(header, ["unit rate", "rate", "unit cost", "unit price"])
        a = _column(header, ["amount", "total", "extended cost", "extended price", "line total"])
        if None not in (q, r, a):
            mapped = True
            found += _estimate_checks(filename, sheet, rows, q, r, a)
        s = _column(header, ["start date", "start", "planned start"])
        f = _column(header, ["finish date", "finish", "planned finish", "end date"])
        if s is not None and f is not None:
            mapped = True
            found += _schedule_checks(filename, sheet, rows, s, f)
    if not mapped:
        found.append(_finding("unmapped_spreadsheet", "REVIEW", "Spreadsheet columns not recognised",
                              f"{filename}: no approved schedule/estimate column map. Manual check required."))
    return found


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (s or "").lower()).strip("_")[:60]


def _load_pack(client: str, region: str) -> tuple[Path, bytes, dict | None]:
    """The exact client/region pack file: (path, raw bytes, parsed pack). The pack is None when there is no file and
    {"approved": False} when it can't be read; nothing is borrowed from another client or region."""
    path = RULE_PACKS_DIR / f"{_slug(client)}__{_slug(region)}.json"
    try:
        raw = path.read_bytes() if path.is_file() else b""
        pack = json.loads(raw.decode("utf-8")) if raw else None
    except (OSError, ValueError):
        raw, pack = b"", {"approved": False}
    return path, raw, pack if pack is None or isinstance(pack, dict) else {"approved": False}


def approved_pack(client: str, region: str) -> dict:
    """AI context from the exact client/region pack (v0.4 `approved_pack`): only an approved, versioned pack counts.
    {"status": "NO_APPROVED_PACK"} or {"status": "APPROVED_PACK", version, sha256, references[:30], text_checks[:30]}."""
    _, raw, pack = _load_pack(client, region)
    if not pack or pack.get("approved") is not True or not pack.get("version"):
        return {"status": "NO_APPROVED_PACK"}
    first30 = lambda value: value[:30] if isinstance(value, list) else []
    return {"status": "APPROVED_PACK", "version": pack["version"], "sha256": hashlib.sha256(raw).hexdigest(),
            "references": first30(pack.get("references")), "text_checks": first30(pack.get("text_checks"))}


def installed_packs() -> list[dict]:
    """Every rule_packs/*.json file, read-only: {file, client, region, version, approved, example}. Client and region
    are the file name's slugs. An `.example.json` file is never used; `approved` follows `approved_pack` (approved: true
    and a version)."""
    out = []
    for path in sorted(RULE_PACKS_DIR.glob("*.json")):
        example = path.name.endswith(".example.json")
        client, _, region = path.name.removesuffix(".json").removesuffix(".example").partition("__")
        try:
            pack = json.loads(path.read_text("utf-8"))
        except (OSError, ValueError):
            pack = None
        pack = pack if isinstance(pack, dict) else {}
        version = str(pack["version"]) if pack.get("version") else None
        out.append({"file": path.name, "client": client or None, "region": region or None, "version": version,
                    "approved": pack.get("approved") is True and version is not None, "example": example})
    return out


def region_pack_checks(texts: list[str], client: str, region: str) -> list[dict]:
    """Approved client/region rule packs only (rule_packs/<client>__<region>.json with approved: true).
    A text match shows only that the text exists; it is never a statement that a drawing meets a code."""
    path, _, pack = _load_pack(client, region)
    if pack is None or pack.get("approved") is not True:
        why = (f"{client} / {region}: no client-approved, version-controlled regional rule pack installed. Qualified "
               "regional reviewer must verify applicable codes, local amendments, developer requirements and client "
               "standards.") if pack is None else f"{path.name}: rule pack is not client-approved; human review mandatory."
        return [_finding("regional_standard", "REVIEW", "No approved client/region rule pack", why)]
    text, version = "\n".join(texts), pack.get("version", "unversioned")
    found = []
    for rule in pack.get("text_checks", []):
        present = bool(re.search(rule["required_pattern"], text, re.I))
        found.append(_finding("regional_" + re.sub(r"\W+", "_", rule["name"].lower())[:30],
                              "PASS" if present else "REVIEW", rule["name"],
                              f"{rule['name']}: {'matched' if present else 'not detected'} in PDF extracted text. "
                              f"Pack {version} — verify against drawings."))
    found.append(_finding("regional_scope", "REVIEW", "Rule pack applied: confirm against the drawings",
                          f"Rule pack {version} is applied; manual verification of actual regulatory compliance "
                          "is required."))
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
