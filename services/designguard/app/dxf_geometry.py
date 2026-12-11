"""Measurements from DXF geometry, not only its text.

- Linear and aligned DIMENSIONs count when their text ("FRONT SETBACK <>") or their layer ("FRONT-SETBACK") names
  what they measure; a bare dimension on a "DIM" layer says nothing about what it measures and is skipped.
- Closed outlines (LWPOLYLINE / 2D POLYLINE) on named layers give areas: lot boundary -> site area, building
  footprint, landscaped, permeable, private open space. Several outlines on one area layer are added up (site area
  keeps each, so two lots show as a conflict).

Values convert from the drawing units ($INSUNITS: mm, cm or m). A drawing without units gives no geometry values.
"""
import re

from ezdxf import path as ezpath
from ezdxf.math import area as poly_area

from .measures import MEASURES

UNIT_M = {4: 0.001, 5: 0.01, 6: 1.0}   # $INSUNITS -> metres
# Checked in this order: a "SITE FOOTPRINT" layer is a footprint, not the site.
AREA_LAYERS = (
    ("building_footprint_m2", r"FOOTPRINT|BUILDING OUTLINE"),
    ("landscaped_area_m2", r"LANDSCAP"),
    ("permeable_area_m2", r"PERMEABLE"),
    ("private_open_space_m2", r"\bP?POS\b|PRIVATE OPEN"),
    # strict: a sheet border on a "SITE PLAN" layer must not become the site area
    ("site_area_m2", r"^(?:LOT|SITE|PROPERTY) (?:BOUNDARY|AREA|OUTLINE)$|^(?:LOT|BOUNDARY)$"),
)
_NOT_AN_AREA = re.compile(r"SETBACK|ENVELOPE|EASEMENT|SEWER|DIM", re.I)


def scale(doc) -> float | None:
    """Metres per drawing unit, or None when the drawing has no (or an unusual) unit."""
    return UNIT_M.get(doc.header.get("$INSUNITS", 0))


def _words(layer: str) -> str:
    return " ".join(re.sub(r"[-_.]+", " ", layer or "").upper().split())


def _area_key(layer: str) -> str | None:
    words = _words(layer)
    if not words or _NOT_AN_AREA.search(words):
        return None
    return next((key for key, pat in AREA_LAYERS if re.search(pat, words)), None)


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
        key = _area_key(e.dxf.layer)
        pts = _closed_points(e) if key else None
        if not pts:
            continue
        a = round(float(abs(poly_area(pts))) * k * k, 2)
        xs, ys = [p.x for p in pts], [p.y for p in pts]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        found.setdefault(key, []).append({"value": a, "point": [cx, cy], "layer": e.dxf.layer,
                                          "text": f"closed outline on layer {e.dxf.layer}: {a:.2f} m²"})
    for key, items in found.items():
        if key != "site_area_m2" and len(items) > 1:
            total = round(sum(i["value"] for i in items), 2)
            layers = ", ".join(sorted({i["layer"] for i in items}))
            found[key] = [{"value": total, "point": items[0]["point"],
                           "text": f"{len(items)} closed outlines on {layers}: {total:.2f} m² in total"}]
    return {key: [{k2: v for k2, v in i.items() if k2 != "layer"} for i in items] for key, items in found.items()}


def _length_key(text: str) -> str | None:
    return next((key for key, m in MEASURES.items() if m["unit"] == "m" and re.search(m["pattern"], text, re.I)), None)


def dimensions(msp, k: float) -> dict[str, list[dict]]:
    found: dict[str, list[dict]] = {}
    for e in msp.query("DIMENSION"):
        if e.dimtype not in (0, 1):   # linear / rotated, aligned
            continue
        v = round(abs(e.get_measurement()) * k, 3)
        shown = re.sub(r"<>|\d[\d.,]*\s*(?:mm|m)?", " ", e.dxf.get("text", "") or "")
        for words in (" ".join(shown.split()), _words(e.dxf.layer)):
            key = _length_key(f"{words} {v} m") if words else None
            if key:
                pt = e.dxf.get("text_midpoint") or e.dxf.defpoint
                found.setdefault(key, []).append({"value": v, "point": [float(pt[0]), float(pt[1])],
                                                  "text": f"dimension {words} {v} m"})
                break
    return found


def merge(found: dict, geometry: dict) -> None:
    """Add geometry values to the text values. One within 1% of a stated figure (but not equal to it) is left out:
    the text governs and the two agree. One further off is kept, so the engine raises the conflict (VERIFY)."""
    for key, items in geometry.items():
        stated = [e["value"] for e in found[key]]
        for it in items:
            close = [s for s in stated if abs(s - it["value"]) <= 0.01 * max(abs(s), 1e-9)]
            if close and all(abs(s - it["value"]) > 0.005 for s in close):
                continue
            found[key].append({**it, "page": 1, "geometry": True})
