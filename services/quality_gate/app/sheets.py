"""Which revised sheet(s) AI should compare a change's markup page with.

Sheet number first (title-block patterns such as A101, SHEET 3, DWG NO: A-102), then the same page number,
otherwise no match: no AI time is spent comparing the wrong sheets. Density codes (R30) and lot numbers are not
sheet numbers.
"""
import io
import re
from pathlib import Path

from pypdf import PdfReader

_TITLE = re.compile(r"(?:SHEET|DWG|DRAWING)\s*(?:NO\.?|NUMBER|#)?\s*[:.]?\s*([A-Z]{0,2}-?\d{1,4}[A-Z]?)", re.I)
_DISCIPLINE = re.compile(r"\b([ASEML])-?(\d{3})\b", re.I)
MAX_MATCHES = 2


def sheet_ids(text: str) -> set[str]:
    """Sheet identifiers in a page's text, upper case without hyphens: {"A102"} for "DWG NO: A-102"."""
    found = [m.group(1) for m in _TITLE.finditer(text or "")]
    found += [letter + digits for letter, digits in _DISCIPLINE.findall(text or "")]
    return {f.upper().replace("-", "") for f in found}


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
