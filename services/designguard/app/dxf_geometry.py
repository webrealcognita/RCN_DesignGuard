"""Measurements from DXF geometry, not only its text.

- Linear and aligned DIMENSIONs count when their text ("FRONT SETBACK <>") or their layer ("FRONT-SETBACK") names
  what they measure; a bare dimension on a "DIM" layer says nothing about what it measures and is skipped.
- Closed outlines (LWPOLYLINE / 2D POLYLINE) on named layers give areas (geometry.AREA_LAYERS): lot boundary ->
  site area, building footprint, landscaped, permeable, private open space.

Values convert from the drawing units ($INSUNITS: mm, cm or m). A drawing without units gives no geometry values.
"""
import re

from ezdxf import path as ezpath
from ezdxf.math import area as poly_area

from .geometry import area_key, combine, words
from .measures import MEASURES

UNIT_M = {4: 0.001, 5: 0.01, 6: 1.0}   # $INSUNITS -> metres


def scale(doc) -> float | None:
    """Metres per drawing unit, or None when the drawing has no (or an unusual) unit."""
    return UNIT_M.get(doc.header.get("$INSUNITS", 0))


def _closed_points(e) -> list | None:
    if e.dxftype() == "POLYLINE" and not e.is_2d_polyline:
        return None
    pts = list(ezpath.make_path(e).flattening(0.01))
    closed = e.closed if e.dxftype() == "LWPOLYLINE" else e.is_closed
    if len(pts) < 3 or not (closed or pts[0].isclose(pts[-1])):
        return None
    return pts


def areas(msp, k: float) -> dict[str, list[dict]]:
    found: dict[str, list[dict]] = {}
    for e in msp.query("LWPOLYLINE POLYLINE"):
        key = area_key(e.dxf.layer)
        pts = _closed_points(e) if key else None
        if not pts:
            continue
        a = round(float(abs(poly_area(pts))) * k * k, 2)
        xs, ys = [p.x for p in pts], [p.y for p in pts]
        found.setdefault(key, []).append({"value": a, "point": [(min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2],
                                          "layer": e.dxf.layer,
                                          "text": f"closed outline on layer {e.dxf.layer}: {a:.2f} m²"})
    return combine(found)


def _length_key(text: str) -> str | None:
    return next((key for key, m in MEASURES.items() if m["unit"] == "m" and re.search(m["pattern"], text, re.I)), None)


def dimensions(msp, k: float) -> dict[str, list[dict]]:
    found: dict[str, list[dict]] = {}
    for e in msp.query("DIMENSION"):
        if e.dimtype not in (0, 1):   # linear / rotated, aligned
            continue
        v = round(abs(e.get_measurement()) * k, 3)
        shown = re.sub(r"<>|\d[\d.,]*\s*(?:mm|m)?", " ", e.dxf.get("text", "") or "")
        for label in (" ".join(shown.split()), words(e.dxf.layer)):
            key = _length_key(f"{label} {v} m") if label else None
            if key:
                pt = e.dxf.get("text_midpoint") or e.dxf.defpoint
                found.setdefault(key, []).append({"value": v, "point": [float(pt[0]), float(pt[1])],
                                                  "text": f"dimension {label} {v} m"})
                break
    return found
