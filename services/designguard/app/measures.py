"""Measurement catalogue: what DesignGuard looks for in drawing text and how values are parsed.

aggregate: "conflict" (default) - all occurrences must agree, otherwise a conflict is raised
           "min" / "max"         - several legitimate values (e.g. left/right setbacks); use the governing one
"""
NUM = r"(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)"
SEP = r"\s*[:=\-]?\s*"


# A second figure on the same line ("FRONT SETBACK 2.0m MIN 3.54m"): in a REQ / ACHIEVED table it is the design value
# (extraction.py decides; without that header both figures are kept).
_SECOND = rf"(?:[ \t]*\(?[ \t]*(?:MIN|MAX|ACHIEVED|ACH|PROVIDED|PROPOSED|ACTUAL)?\.?[ \t]*{NUM}[ \t]*(mm|m)(?![²2a-z]))?"


def _length(labels: str) -> str:
    return rf"(?:{labels}){SEP}{NUM}\s*(mm|m)(?![²2a-z]){_SECOND}"


def _area(labels: str) -> str:
    return rf"(?:{labels}){SEP}{NUM}\s*(?:m²|m2|sq\.?\s?m|sqm)"


MEASURES = {
    "site_area_m2": {"label": "Site area", "unit": "m²", "pattern": _area(r"SITE\s+AREA|LOT\s+AREA")},
    "building_footprint_m2": {"label": "Building footprint", "unit": "m²",
                              "pattern": _area(r"BUILDING\s+FOOTPRINT|SITE\s+COVERAGE\s+AREA")},
    "permeable_area_m2": {"label": "Permeable area", "unit": "m²", "pattern": _area(r"PERMEABLE\s+AREA")},
    "gross_floor_area_m2": {"label": "Gross floor area", "unit": "m²", "pattern": _area(r"GROSS\s+FLOOR\s+AREA|GFA")},
    "landscaped_area_m2": {"label": "Landscaped area", "unit": "m²", "pattern": _area(r"LANDSCAPED?\s+AREA")},
    "private_open_space_m2": {"label": "Principal private open space", "unit": "m²",
                              "pattern": _area(r"PRINCIPAL\s+PRIVATE\s+OPEN\s+SPACE|PPOS")},
    "frontage_m": {"label": "Lot frontage", "unit": "m", "pattern": _length(r"FRONTAGE|LOT\s+WIDTH")},
    "front_setback_m": {"label": "Front setback", "unit": "m",
                        "pattern": _length(r"FRONT\s+SETBACK|STREET\s+SETBACK")},
    "side_setback_m": {"label": "Side setback (minimum)", "unit": "m", "aggregate": "min",
                       "pattern": _length(r"SIDE\s+SETBACK")},
    "rear_setback_m": {"label": "Rear setback", "unit": "m", "pattern": _length(r"REAR\s+SETBACK")},
    "building_height_m": {"label": "Building height", "unit": "m",
                          "pattern": _length(r"BUILDING\s+HEIGHT|OVERALL\s+HEIGHT|MAX(?:IMUM)?\.?\s+HEIGHT")},
    "wall_height_m": {"label": "Wall height (maximum)", "unit": "m", "aggregate": "max",
                      "pattern": _length(r"WALL\s+HEIGHT")},
    "ceiling_height_m": {"label": "Ceiling height (minimum)", "unit": "m", "aggregate": "min",
                         "pattern": _length(r"CEILING\s+HEIGHT")},
    "garage_width_m": {"label": "Garage width", "unit": "m",
                       "pattern": _length(r"GARAGE\s+(?:WIDTH|OPENING)")},
    "storeys": {"label": "Storeys", "unit": "",
                "pattern": r"(?:NO\.?\s+OF\s+STOREYS|STOREYS)\s*[:=\-]?\s*(\d+)"},
    "energy_rating_stars": {"label": "Energy rating", "unit": "stars",
                            "pattern": rf"(?:NatHERS|ENERGY\s+RATING)[^0-9\n]{{0,24}}{NUM}\s*STARS?"},
}


def _pct(a, b):
    return a / b * 100.0


DERIVED = {
    "site_coverage_pct": {"label": "Site coverage", "unit": "%",
                          "inputs": ("building_footprint_m2", "site_area_m2"), "fn": _pct},
    "permeable_pct": {"label": "Permeable area ratio", "unit": "%",
                      "inputs": ("permeable_area_m2", "site_area_m2"), "fn": _pct},
    "garage_frontage_pct": {"label": "Garage width as % of frontage", "unit": "%",
                            "inputs": ("garage_width_m", "frontage_m"), "fn": _pct},
}


def label(key: str) -> str:
    return (MEASURES.get(key) or DERIVED.get(key) or {"label": key})["label"]


def unit(key: str) -> str:
    return (MEASURES.get(key) or DERIVED.get(key) or {"unit": ""})["unit"]
