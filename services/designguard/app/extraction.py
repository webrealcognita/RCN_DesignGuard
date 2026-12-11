"""Text + measurement extraction from PDF (pdfplumber) and DXF (ezdxf).

Every extracted value keeps its location (page + bbox for PDF, insert point for DXF)
so findings can be traced back to the drawing and marked up.
"""
import re
from pathlib import Path

from . import geometry
from .measures import MEASURES, NUM, SEP

# "SETBACK: REQ. ACHIEVED" style header: the second figure on a line is what the design achieves.
_REQ_ACHIEVED = re.compile(r"\bREQ(?:UIRED|D)?\.?\s+(?:ACHIEVED|PROVIDED|ACTUAL|PROPOSED)\b", re.I)
_SCHEDULE = re.compile(r"FLOOR\s+AREA\s+SCHEDULE", re.I)
_GROUND = re.compile(r"GROUND\s+FLOOR", re.I)
_UPPER = re.compile(r"\b(?:FIRST|SECOND|UPPER|MEZZANINE)\s+FLOOR\b|\bLEVEL\s+[1-9]\b", re.I)
_SCHEDULE_TOTAL = rf"TOTAL{SEP}{NUM}\s*(?:m²|m2|sq\.?\s?m|sqm)"


def _value(groups) -> float:
    num = float(groups[0].replace(",", ""))
    if len(groups) > 1 and groups[1] and groups[1].lower() == "mm":
        num /= 1000.0
    return round(num, 4)


def _values(groups, req_achieved: bool) -> list[float]:
    """One figure -> it. Two figures on the line -> the achieved one under a REQ / ACHIEVED header, else both
    (a single-value measure then shows a conflict -> VERIFY; a min/max measure takes the governing figure)."""
    first = _value(groups)
    if len(groups) < 4 or not groups[2]:
        return [first]
    second = _value(groups[2:4])
    return [second] if req_achieved else [first, second]


def _footprint_from_schedule(text: str) -> bool:
    """A floor area schedule's total is the footprint only for a single-storey schedule. Only the schedule's own
    lines (heading to TOTAL) count, so a title-block address such as "Level 5" is not read as a storey."""
    m = _SCHEDULE.search(text)
    if not m:
        return False
    block = text[m.end():]
    end = re.search(r"\bTOTAL\b", block, re.I)
    block = block[: end.start()] if end else block[:600]
    return bool(_GROUND.search(block) and not _UPPER.search(block))


def _searches(text: str) -> list[tuple[str, str]]:
    out = [(key, m["pattern"]) for key, m in MEASURES.items()]
    return out + ([("building_footprint_m2", _SCHEDULE_TOTAL)] if _footprint_from_schedule(text) else [])


def _ocr_measures(lines: list[dict], text: str, page_no: int, found: dict) -> None:
    """Measurements on a page read by OCR, each located at its OCR line and marked `ocr` (never confirmed alone)."""
    req_achieved = bool(_REQ_ACHIEVED.search(text))
    for key, pattern in _searches(text):
        for ln in lines:
            for mt in re.finditer(pattern, ln["text"], re.I):
                try:
                    vals = _values(mt.groups(), req_achieved)
                except (ValueError, TypeError, IndexError):
                    continue
                for val in vals:
                    found[key].append({"value": val, "page": page_no, "text": mt.group(0), "ocr": True,
                                       "bbox": [ln["x0"], ln["top"], ln["x1"], ln["bottom"]]})


def _text_measures(page, text: str, page_no: int, found: dict) -> None:
    """Measurements in a page's text layer, each located by `page.search` (page + bbox)."""
    req_achieved = bool(_REQ_ACHIEVED.search(text))
    seen = set()
    for key, pattern in _searches(text):
        for hit in page.search(pattern, regex=True, case=False, return_chars=False):
            try:
                vals = _values(hit["groups"], req_achieved)
            except (ValueError, TypeError, IndexError):
                continue
            sig = (key, round(hit["x1"]), round(hit["bottom"]))
            if sig in seen:
                continue
            seen.add(sig)
            for val in vals:
                found[key].append({"value": val, "page": page_no, "text": hit["text"],
                                   "bbox": [hit["x0"], hit["top"], hit["x1"], hit["bottom"]]})


def extract_pdf(path: Path) -> dict:
    import pdfplumber
    import pymupdf

    from . import ocr, pdf_geometry

    page_text, found, sizes, warnings, ocr_pages = [], {k: [] for k in MEASURES}, [], [], []
    measured, not_measured = {}, []
    with pdfplumber.open(str(path)) as pdf, pymupdf.open(str(path)) as mdoc:
        layered = pdf_geometry.has_area_layers(mdoc)
        for i, page in enumerate(pdf.pages, start=1):
            sizes.append([float(page.width), float(page.height)])
            text = page.extract_text() or ""
            if not text.strip() and ocr.available():   # a scanned sheet: read it from the page image
                lines = ocr.lines(page)
                text = ocr.page_text(lines)
                ocr_pages.append(i)
                _ocr_measures(lines, text, i, found)
            else:
                _text_measures(page, text, i, found)
            page_text.append(text)
            if layered:
                areas, why_not = pdf_geometry.areas(mdoc[i - 1], i, text)
                for key, items in areas.items():
                    measured.setdefault(key, []).extend(items)
                not_measured += [why_not] if why_not else []
    geometry.merge(found, measured, pdf_geometry=True)
    if not_measured:
        warnings.append(f"Outlines on PDF layers were not measured ({'; '.join(not_measured)}).")
    if ocr_pages:
        warnings.append(f"Page{'s' if len(ocr_pages) > 1 else ''} {', '.join(map(str, ocr_pages))} read by OCR (no text "
                        "layer). OCR can misread figures, so checks on them show VERIFY: confirm each figure by "
                        "entering it as a manual measurement.")
    if not any(t.strip() for t in page_text):
        warnings.append("No extractable text found - this may be a scanned drawing"
                        + (" that OCR could not read" if ocr_pages else " (OCR is not installed)")
                        + "; enter measurements manually.")
    return {"pages": len(page_text), "page_text": page_text, "page_sizes": sizes,
            "measures": found, "warnings": warnings, "ocr_pages": ocr_pages}


def extract_dxf(path: Path) -> dict:
    import ezdxf

    from . import dxf_geometry

    doc = ezdxf.readfile(str(path))
    msp = doc.modelspace()
    found, texts, warnings = {k: [] for k in MEASURES}, [], []
    entities = []
    for e in msp.query("TEXT MTEXT"):
        txt = e.plain_text() if e.dxftype() == "MTEXT" else e.dxf.text
        if txt:
            texts.append(txt)
            entities.append((txt, e.dxf.insert))
    req_achieved = bool(_REQ_ACHIEVED.search("\n".join(texts)))
    for txt, pt in entities:
        for key, m in MEASURES.items():
            for mt in re.finditer(m["pattern"], txt, re.I):
                try:
                    vals = _values(mt.groups(), req_achieved)
                except (ValueError, TypeError):
                    continue
                for val in vals:
                    found[key].append({"value": val, "page": 1, "text": mt.group(0),
                                       "point": [float(pt[0]), float(pt[1])]})
    k = dxf_geometry.scale(doc)
    if k is None:
        warnings.append("DXF drawing units ($INSUNITS) are not set to mm, cm or m, so dimensions and outlines are "
                        "not measured; only the drawing's text is read.")
    else:
        geometry.merge(found, dxf_geometry.dimensions(msp, k) | dxf_geometry.areas(msp, k), page=1, geometry=True)
    if not texts:
        warnings.append("No TEXT/MTEXT entities found in model space.")
    warnings.append("DXF: dimensions count only when their text or layer names what they measure, and areas come "
                    "from closed outlines on named layers (e.g. LOT-BOUNDARY, BUILDING-FOOTPRINT). Paper-space "
                    "layouts are not read; mark-up output is PDF only.")
    return {"pages": 1, "page_text": ["\n".join(texts)], "page_sizes": [], "measures": found, "warnings": warnings}


def extract(path: Path) -> dict:
    ext = path.suffix.lower()
    if ext == ".pdf":
        return extract_pdf(path)
    if ext == ".dxf":
        return extract_dxf(path)
    raise ValueError(f"Unsupported file type: {ext}")
