"""Shared rules for measuring drawing geometry (DXF and PDF): which named layer is which area, adding up outlines,
and merging measured values with the figures the drawing states."""
import re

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


def words(layer: str) -> str:
    return " ".join(re.sub(r"[-_.]+", " ", layer or "").upper().split())


def area_key(layer: str) -> str | None:
    w = words(layer)
    if not w or _NOT_AN_AREA.search(w):
        return None
    return next((key for key, pat in AREA_LAYERS if re.search(pat, w)), None)


def combine(found: dict[str, list[dict]]) -> dict[str, list[dict]]:
    """Several outlines on one area layer are added up (site area keeps each, so two lots show as a conflict).
    Items carry `layer`; the result does not."""
    out = {}
    for key, items in found.items():
        if key != "site_area_m2" and len(items) > 1:
            total = round(sum(i["value"] for i in items), 2)
            layers = ", ".join(sorted({i["layer"] for i in items}))
            first = {k: v for k, v in items[0].items() if k not in ("layer", "value", "text")}
            items = [first | {"value": total, "text": f"{len(items)} closed outlines on {layers}: {total:.2f} m² in total"}]
        out[key] = [{k: v for k, v in i.items() if k != "layer"} for i in items]
    return out


def merge(found: dict, measured: dict, **extra) -> None:
    """Add measured values to the stated ones (`extra` goes on each, e.g. its page). One within 1% of a stated figure
    (but not equal to it) is left out: the text governs and the two agree. One further off is kept, so the engine
    raises the conflict (VERIFY)."""
    for key, items in measured.items():
        stated = [e["value"] for e in found[key]]
        for it in items:
            close = [s for s in stated if abs(s - it["value"]) <= 0.01 * max(abs(s), 1e-9)]
            if close and all(abs(s - it["value"]) > 0.005 for s in close):
                continue
            found[key].append(it | extra)
