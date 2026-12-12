"""Which revised sheet(s) AI should compare a change's markup page with.

Sheet number first (title-block patterns such as A101, SHEET 3, DWG NO: A-102), then the same page number,
otherwise no match: no AI time is spent comparing the wrong sheets. Density codes (R30) and lot numbers are not
sheet numbers.
"""
import io
import re
from pathlib import Path

from pypdf import PdfReader

_LABEL = r"(?:SHEET|DWG|DRAWING)"
_NO = r"(?:NO\.?|NUMBER|#)"
# "SHEET A101", "DWG NO: A-102": the label then an id that has a letter
_LETTERED = re.compile(rf"{_LABEL}\s*(?:{_NO})?\s*[:.]?\s*([A-Z]{{1,2}}-?\d{{1,4}}[A-Z]?)", re.I)
# "DWG NO: 3", "SHEET # 12": a digits-only id needs an explicit number marker ...
_NUMBERED = re.compile(rf"{_LABEL}\s*{_NO}\s*[:.]?\s*(\d{{1,4}}[A-Z]?)", re.I)
# ... or the title-block "SHEET 3 OF 7" (a bare "refer to sheet 3" is a cross-reference, not this sheet)
_SHEET_OF = re.compile(r"SHEET\s*(\d{1,3})\s*OF\s*\d+", re.I)
_DISCIPLINE = re.compile(r"\b([ASEML])-?(\d{3})\b", re.I)
_PAPER_SIZE = re.compile(r"A[0-4]")
_YEAR = re.compile(r"(?:19|20)\d\d")
MAX_MATCHES = 2


def sheet_ids(text: str) -> set[str]:
    """Sheet identifiers in a page's text, upper case without hyphens: {"A102"} for "DWG NO: A-102"."""
    text = text or ""
    found = [m.group(1) for rx in (_LETTERED, _NUMBERED, _SHEET_OF) for m in rx.finditer(text)]
    found += [letter + digits for letter, digits in _DISCIPLINE.findall(text)]
    ids = {f.upper().replace("-", "") for f in found}
    return {i for i in ids if not (_PAPER_SIZE.fullmatch(i) or _YEAR.fullmatch(i))}


def page_text(data: bytes, filename: str, page: int) -> str:
    """Text layer of one PDF page (1-based). "" for other files, pages that do not exist and unreadable PDFs."""
    if Path(filename).suffix.lower() != ".pdf" or page < 1:
        return ""
    try:
        reader = PdfReader(io.BytesIO(data))
        return (reader.pages[page - 1].extract_text() or "") if page <= len(reader.pages) else ""
    except Exception:  # pypdf raises many types on damaged files; no text is the safe answer
        return ""


def match_revised(original_text: str, page: int, revised: list[dict]) -> list[dict]:
    """At most 2 `{doc, page}` from `revised` (`{doc, page, text}` for every current revised page; an image is
    page 1 only): pages sharing a sheet id with the original page, else the same page number, else none."""
    ids = sheet_ids(original_text)
    hits = [r for r in revised if ids & sheet_ids(r["text"])] if ids else []
    if not hits:
        hits = [r for r in revised if r["page"] == page]
    return [{"doc": r["doc"], "page": r["page"]} for r in hits[:MAX_MATCHES]]
