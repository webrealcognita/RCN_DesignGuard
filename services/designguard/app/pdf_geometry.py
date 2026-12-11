"""Areas from PDF linework: closed outlines on named PDF layers (optional content, which CAD PDF exports keep:
LOT-BOUNDARY, BUILDING-FOOTPRINT, ...; see geometry.AREA_LAYERS), measured at the sheet's stated scale.

A sheet that states no scale, several scales, or a scale for another paper size gives no values. The scale is read
from the sheet, not known, so these values are indicative (`pdf_geometry`): alone they never pass or fail a check
(VERIFY). Their main use is the cross-check: a drawn area more than 1% off the stated figure is a conflict.
"""
import re

from .geometry import area_key, combine

PT_MM = 25.4 / 72
PAPER_MM = {"A0": 1189, "A1": 841, "A2": 594, "A3": 420, "A4": 297}   # long side
_SCALE = re.compile(r"\bSCALE\b[^0-9\n]{0,6}1\s*:\s*(\d{1,4})\b(?:\s*@\s*(A[0-4])\b)?", re.I)


def sheet_scale(text: str, width_pt: float, height_pt: float) -> tuple[float | None, str]:
    """(metres of the real thing per PDF point, "1:200"), or (None, why not)."""
    found = {(int(m.group(1)), (m.group(2) or "").upper()) for m in _SCALE.finditer(text)}
    scales = sorted({s for s, _ in found})
    if not scales:
        return None, "the sheet states no scale"
    if len(scales) > 1:
        return None, f"the sheet states several scales ({', '.join(f'1:{s}' for s in scales)})"
    long_mm = max(width_pt, height_pt) * PT_MM
    for _, paper in found:
        if paper and abs(PAPER_MM[paper] - long_mm) > 0.02 * PAPER_MM[paper]:
            return None, f"the scale is stated for {paper} but the sheet is another size"
    return PT_MM * scales[0] / 1000, f"1:{scales[0]}"


def _same(a, b) -> bool:
    return abs(a[0] - b[0]) < 0.01 and abs(a[1] - b[1]) < 0.01


def _bezier(p0, c1, c2, p3, n: int = 8) -> list[tuple[float, float]]:
    def at(t):
        u = 1 - t
        return (u ** 3 * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * p3.x,
                u ** 3 * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * p3.y)
    return [at(i / n) for i in range(n + 1)]


def polygons(path: dict) -> list[list[tuple[float, float]]]:
    """Closed shapes in one PyMuPDF drawing path: rectangles, quads, and chains of lines/curves that end where
    they start (or that the path closes)."""
    polys: list[list[tuple[float, float]]] = []
    chain: list[tuple[float, float]] = []

    def end_chain():
        if len(chain) >= 3 and (path.get("closePath") or _same(chain[0], chain[-1])):
            polys.append(chain[:])
        chain.clear()

    for it in path["items"]:
        op = it[0]
        if op == "re":
            end_chain()
            r = it[1]
            polys.append([(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1)])
        elif op == "qu":
            end_chain()
            q = it[1]
            polys.append([(p.x, p.y) for p in (q.ul, q.ur, q.lr, q.ll)])
        elif op in ("l", "c"):
            pts = [(it[1].x, it[1].y), (it[-1].x, it[-1].y)] if op == "l" else _bezier(*it[1:5])
            if chain and not _same(chain[-1], pts[0]):
                end_chain()
            if not chain:
                chain.append(pts[0])
            chain.extend(pts[1:])
    end_chain()
    return polys


def _shoelace(poly) -> float:
    return abs(sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]))) / 2


def has_area_layers(doc) -> bool:
    """Whether the PDF has a layer this module measures (checked first: reading linework is slow on big sheets)."""
    return any(area_key(ocg.get("name", "")) for ocg in (doc.get_ocgs() or {}).values())


def areas(page, page_no: int, text: str) -> tuple[dict[str, list[dict]], str | None]:
    """(areas on a PyMuPDF page, located by bounding box in PDF points (top-left), None), or ({}, why the outlines on
    it were not measured). `text` is the page's text, where its scale is stated."""
    shapes = [(key, layer, poly) for path in page.get_drawings()
              for layer in [path.get("layer") or ""] for key in [area_key(layer)] if key for poly in polygons(path)]
    if not shapes:
        return {}, None
    mpp, scale = sheet_scale(text, page.rect.width, page.rect.height)
    if mpp is None:
        return {}, f"p.{page_no}: {scale}"
    found: dict[str, list[dict]] = {}
    for key, layer, poly in shapes:
        a = round(_shoelace(poly) * mpp * mpp, 2)
        if a <= 0:
            continue
        xs, ys = [p[0] for p in poly], [p[1] for p in poly]
        found.setdefault(key, []).append({
            "value": a, "page": page_no, "bbox": [min(xs), min(ys), max(xs), max(ys)], "layer": layer,
            "text": f"closed outline on PDF layer {layer}, measured at {scale}: {a:.2f} m²"})
    return combine(found), None
