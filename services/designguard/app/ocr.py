"""Reading pages that have no usable text layer (scanned drawings, PDFs whose fonts carry no text mapping) with a
local OCR model (RapidOCR on ONNX Runtime): pages never leave the machine. If the package is not installed,
`available()` is False and callers keep their no-text behaviour.

OCR can misread a figure, so callers mark what it reads (`ocr: True`) and never let it pass or fail a check alone.
"""
import re

_engine = None
MAX_PX = 4500   # longest side of the rendered page: A1 drawings are scaled down, guides render at SCALE
SCALE = 2.5


def available() -> bool:
    try:
        import rapidocr_onnxruntime  # noqa: F401
    except ImportError:
        return False
    return True


def _ocr():
    global _engine
    if _engine is None:
        from rapidocr_onnxruntime import RapidOCR

        _engine = RapidOCR()
    return _engine


def _spaced(text: str) -> str:
    """OCR drops some spaces between words ("ComplianceItem" -> "Compliance Item") and reads a zero inside a
    number as the letter O ("7.O STARS" -> "7.0 STARS", "R4O" -> "R40")."""
    text = re.sub(r"(?<=\d)[Oo](?=[\d.,]|\b)|(?<=\d[.,])[Oo]", "0", text)
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", text).strip()


def lines(page) -> list[dict]:
    """Text lines on a pdfplumber page, in PDF points (top-left origin, as pdfplumber), top to bottom."""
    import numpy as np

    scale = min(SCALE, MAX_PX / max(float(page.width), float(page.height)))
    img = page.to_image(resolution=72 * scale).original.convert("RGB")
    result, _ = _ocr()(np.array(img))
    out = []
    for box, text, score in result or []:
        xs, ys = [p[0] / scale for p in box], [p[1] / scale for p in box]
        out.append({"text": _spaced(text), "x0": min(xs), "x1": max(xs), "top": min(ys), "bottom": max(ys),
                    "score": round(float(score), 2)})
    return sorted(out, key=lambda ln: (round(ln["top"] / 4), ln["x0"]))


def page_text(page_lines: list[dict]) -> str:
    """The lines joined into reading order: lines whose middles sit within half a line height share a row."""
    rows: list[list[dict]] = []
    for ln in sorted(page_lines, key=lambda ln: (ln["top"] + ln["bottom"]) / 2):
        mid = (ln["top"] + ln["bottom"]) / 2
        if rows and abs(mid - rows[-1][0]["_mid"]) <= (ln["bottom"] - ln["top"]) / 2:
            rows[-1].append(ln | {"_mid": mid})
        else:
            rows.append([ln | {"_mid": mid}])
    return "\n".join(" ".join(ln["text"] for ln in sorted(r, key=lambda ln: ln["x0"])) for r in rows)


def table_rows(table, page_lines: list[dict]) -> list[list[str | None]]:
    """A pdfplumber table's cells filled from OCR lines (each line goes to the cell holding its middle),
    shaped like `table.extract()`: None where a merged cell continues."""
    out = []
    for row in table.rows:
        cells = []
        for box in row.cells:
            if box is None:
                cells.append(None)
                continue
            inside = [ln for ln in page_lines if box[0] <= (ln["x0"] + ln["x1"]) / 2 <= box[2]
                      and box[1] <= (ln["top"] + ln["bottom"]) / 2 <= box[3]]
            cells.append(page_text(inside))
        out.append(cells)
    return out
