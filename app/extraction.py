"""Text + measurement extraction from PDF (pdfplumber) and DXF (ezdxf).

Every extracted value keeps its location (page + bbox for PDF, insert point for DXF)
so findings can be traced back to the drawing and marked up.
"""
import re
from pathlib import Path

from .measures import MEASURES


def _value(groups) -> float:
    num = float(groups[0].replace(",", ""))
    if len(groups) > 1 and groups[1] and groups[1].lower() == "mm":
        num /= 1000.0
    return round(num, 4)


def extract_pdf(path: Path) -> dict:
    import pdfplumber

    page_text, found, sizes, warnings = [], {k: [] for k in MEASURES}, [], []
    with pdfplumber.open(str(path)) as pdf:
        for i, page in enumerate(pdf.pages, start=1):
            sizes.append([float(page.width), float(page.height)])
            page_text.append(page.extract_text() or "")
            seen = set()
            for key, m in MEASURES.items():
                for hit in page.search(m["pattern"], regex=True, case=False, return_chars=False):
                    try:
                        val = _value(hit["groups"])
                    except (ValueError, TypeError, IndexError):
                        continue
                    sig = (key, round(hit["x1"]), round(hit["bottom"]))
                    if sig in seen:
                        continue
                    seen.add(sig)
                    found[key].append({"value": val, "page": i, "text": hit["text"],
                                       "bbox": [hit["x0"], hit["top"], hit["x1"], hit["bottom"]]})
    if not any(t.strip() for t in page_text):
        warnings.append("No extractable text found - this may be a scanned drawing. OCR is not supported in v0.1; "
                        "enter measurements manually.")
    return {"pages": len(page_text), "page_text": page_text, "page_sizes": sizes,
            "measures": found, "warnings": warnings}


def extract_dxf(path: Path) -> dict:
    import ezdxf

    doc = ezdxf.readfile(str(path))
    found, texts, warnings = {k: [] for k in MEASURES}, [], []
    for e in doc.modelspace().query("TEXT MTEXT"):
        txt = e.plain_text() if e.dxftype() == "MTEXT" else e.dxf.text
        if not txt:
            continue
        texts.append(txt)
        pt = e.dxf.insert
        for key, m in MEASURES.items():
            for mt in re.finditer(m["pattern"], txt, re.I):
                try:
                    found[key].append({"value": _value(mt.groups()), "page": 1, "text": mt.group(0),
                                       "point": [float(pt[0]), float(pt[1])]})
                except (ValueError, TypeError):
                    continue
    if not texts:
        warnings.append("No TEXT/MTEXT entities found in model space.")
    warnings.append("DXF: dimension entities and paper-space layouts are not read in v0.1; mark-up output is PDF only.")
    return {"pages": 1, "page_text": ["\n".join(texts)], "page_sizes": [], "measures": found, "warnings": warnings}


def extract(path: Path) -> dict:
    ext = path.suffix.lower()
    if ext == ".pdf":
        return extract_pdf(path)
    if ext == ".dxf":
        return extract_dxf(path)
    raise ValueError(f"Unsupported file type: {ext}")
