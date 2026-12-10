"""Compliance guides: council / estate reference guides checked against the R-Codes reference library.

Flow: upload -> extract rows -> reviewer confirms rows -> compare -> reviewer decides each cell -> publish.
DesignGuard reports evidence only; it never calls a guide or row accurate, correct or compliant.
"""
import json
import re
from datetime import date, datetime
from pathlib import Path

import pdfplumber

from .config import GUIDES_DIR

CODE_RE = re.compile(r"R-?MD\s?\d+|R\d+(?:\.\d)?", re.I)

# (item regex, sub regex, key) - first match wins; matched case-insensitively against the item and sub text.
KEY_MAP: list[tuple[str, str, str]] = [
    (r"site area|lot area|lot size", r"average", "site_area_avg_m2"),
    (r"site area|lot area|lot size", r"battle", "battleaxe_min_lot_m2"),
    (r"site area|lot area|lot size", r"", "site_area_min_m2"),
    (r"frontage", r"", "min_frontage_m"),
    (r"garage", r"setback|primary", "garage_setback_m"),
    (r"garage", r"width|door|frontage", "garage_width_max_pct"),
    (r"street setback", r"secondary", "secondary_street_setback_m"),
    (r"street setback", r"primary|front", "primary_street_setback_m"),
    (r"boundary wall", r"", "boundary_wall_height_max_m"),
    (r"boundary setback|lot boundary|side setback", r"with major", "boundary_setback_with_major_openings_m"),
    (r"boundary setback|lot boundary|side setback", r"no major|without", "boundary_setback_no_major_openings_m"),
    (r"height", r"wall", "wall_height_max_m"),
    (r"height", r"pitched|hipped", "building_height_pitched_m"),
    (r"height", r"skillion|concealed|gable", "building_height_skillion_concealed_m"),
    (r"height", r"storey", "storeys_max"),
    (r"open space", r"outdoor living", "outdoor_living_min_m2"),
    (r"open space", r"total|% of site|min", "open_space_min_pct"),
    (r"outdoor living", r"", "outdoor_living_min_m2"),
    (r"site cover", r"", "site_cover_max_pct"),
    (r"primary garden", r"", "primary_garden_area_min_m2"),
    (r"landscap", r"soft|%|min", "soft_landscaping_min_pct"),
    (r"fenc", r"solid|height|front", "front_fence_solid_max_m"),
    (r"privacy", r"bed|study", "visual_privacy_bedroom_m"),
    (r"privacy", r"outdoor|balcon|active", "visual_privacy_outdoor_m"),
    (r"privacy", r"habitable|living", "visual_privacy_habitable_m"),
    (r"overshadow|solar access", r"", "overshadow_max_pct"),
]


def norm_code(code: str) -> str:
    c = re.sub(r"\s+", "", str(code or "")).upper()
    return re.sub(r"^R-?MD", "R-MD", c)


def key_for(item: str, sub: str) -> str | None:
    item, sub = (item or "").lower(), (sub or "").lower()
    for ir, sr, key in KEY_MAP:
        if re.search(ir, item) and (not sr or re.search(sr, sub)):
            return key
    return None


def _clean(cell) -> str:
    return re.sub(r"\s+", " ", str(cell or "")).strip()


def _readable(text: str) -> bool:
    cid = sum(len(m) for m in re.findall(r"\(cid:\d+\)", text))
    return bool(text.strip()) and cid <= 0.3 * len(text)


def extract(pdf_path: Path) -> dict:
    """Rows from the guide's tables. Item, principle and reference carry down across merged (blank) cells."""
    with pdfplumber.open(str(pdf_path)) as pdf:
        text = "".join(pg.extract_text() or "" for pg in pdf.pages)
        if not _readable(text):
            return {"readable": False, "codes": [], "rows": []}
        codes, rows, cols = [], [], None
        for pno, page in enumerate(pdf.pages, start=1):
            for table in page.extract_tables():
                carry = {"item": "", "principle": "", "reference": ""}
                for raw in table:
                    cells = [_clean(c) for c in raw]
                    found = {i: norm_code(CODE_RE.search(c).group(0)) for i, c in enumerate(cells)
                             if i >= 2 and CODE_RE.match(c)}
                    if found and not any(re.search(r"\d+(\.\d+)?\s*(m|mm|m²|m2|%)\b", c) for c in cells):
                        cols = found
                        codes = codes + [c for c in found.values() if c not in codes]
                        continue
                    if not cols or len(cells) <= max(cols) or not any(cells[i] for i in cols):
                        continue
                    last = max(cols)
                    tail = cells[last + 1:] + ["", "", ""]
                    item = cells[0] or carry["item"]
                    principle = tail[0] or (carry["principle"] if not cells[0] else "")
                    reference = tail[1] or (carry["reference"] if not cells[0] else "")
                    carry = {"item": item, "principle": principle or carry["principle"],
                             "reference": reference or carry["reference"]}
                    sub = cells[1] if min(cols) > 1 else ""
                    rows.append({"id": f"r{len(rows) + 1}", "item": item, "sub": sub, "key": key_for(item, sub),
                                 "values": {code: (cells[i] or None) for i, code in cols.items()},
                                 "principle": principle, "reference": reference, "guide_status": tail[2],
                                 "page": pno, "results": {}, "review": {}})
    return {"readable": True, "codes": codes, "rows": rows}


# ---------------------------------------------------------------- storage
def _path(guide_id: str) -> Path:
    if not re.fullmatch(r"[a-z0-9-]+", guide_id or ""):
        raise KeyError(guide_id)
    return GUIDES_DIR / f"{guide_id}.json"


def get(guide_id: str) -> dict:
    p = _path(guide_id)
    if not p.exists():
        raise KeyError(guide_id)
    return json.loads(p.read_text(encoding="utf-8"))


def save(guide: dict) -> None:
    GUIDES_DIR.mkdir(parents=True, exist_ok=True)
    _path(guide["id"]).write_text(json.dumps(guide, indent=1, ensure_ascii=False), encoding="utf-8")


def pdf_path(guide_id: str) -> Path:
    return _path(guide_id).with_suffix(".pdf")


def create(name: str, authority: str, authority_slug: str, state: str, pdf_bytes: bytes, links: list[dict]) -> dict:
    GUIDES_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d%H%M%S%f")
    gid = f"{authority_slug}-{stamp}"
    pdf_path(gid).write_bytes(pdf_bytes)
    g = {"id": gid, "name": name, "authority": authority, "authority_slug": authority_slug, "state": state,
         "uploaded_on": datetime.now().isoformat(timespec="seconds"), "links": links,
         "rows_confirmed_by": None, "rows_confirmed_on": None, "published_on": None, "changed_cells": []}
    try:
        g.update(extract(pdf_path(gid)))
    except Exception:
        pdf_path(gid).unlink(missing_ok=True)
        raise ValueError("The PDF could not be opened. Re-export it from its source file and upload again.")
    save(g)
    return g


def _summary(g: dict) -> dict:
    counts = {s: 0 for s in ("match", "mismatch", "source_needed", "needs_judgement", "not_in_reference")}
    cells = decided = 0
    for r in g["rows"]:
        for code, res in r.get("results", {}).items():
            counts[res["status"]] += 1
            cells += 1
            decided += bool((r.get("review", {}).get(code) or {}).get("decision"))
    return {k: g.get(k) for k in ("id", "name", "authority", "authority_slug", "state", "uploaded_on", "readable",
                                  "rows_confirmed_by", "published_on")} | {
        "rows": len(g["rows"]), "cells": cells, "decided": decided, "counts": counts}


def list_all() -> list[dict]:
    if not GUIDES_DIR.exists():
        return []
    return [_summary(json.loads(p.read_text(encoding="utf-8"))) for p in sorted(GUIDES_DIR.glob("*.json"))]


def _published_file(g: dict) -> Path:
    from .config import PUBLISHED_RULES_DIR

    kind = "estates" if g.get("authority") == "estate" else "councils"
    return PUBLISHED_RULES_DIR / kind / g["state"] / f"{g['authority_slug']}.json"


def update_meta(guide_id: str, by: str, name: str | None = None, links: list[dict] | None = None,
                authority: str | None = None, authority_slug: str | None = None, state: str | None = None) -> dict:
    """Edit a guide's details. Authority, short name and state locate its published rules, so they are locked
    once the guide has been published (delete the guide and upload again to move it)."""
    by = (by or "").strip()
    if not by:
        raise ValueError("Name the person editing the guide.")
    g = get(guide_id)
    if name is not None:
        if not name.strip():
            raise ValueError("The guide needs a name.")
        g["name"] = name.strip()[:200]
    if links is not None:
        g["links"] = links
    moves = {k: v for k, v in (("authority", authority), ("authority_slug", authority_slug), ("state", state))
             if v is not None and v != g[k]}
    if moves and g.get("published_on"):
        raise ValueError("Authority, short name and state can't change after the guide is published.")
    g.update(moves, edited_by=by, edited_on=datetime.now().isoformat(timespec="seconds"))
    save(g)
    return g


def delete(guide_id: str, by: str) -> dict:
    """Remove a guide and its PDF. If its rules are the published ones, they stop applying
    (the file is kept as <slug>.json.deleted)."""
    if not (by or "").strip():
        raise ValueError("Name the person deleting the guide.")
    g = get(guide_id)
    pub = _published_file(g)
    if pub.exists() and json.loads(pub.read_text(encoding="utf-8"))["library"].get("version") == guide_id:
        pub.replace(pub.with_suffix(".json.deleted"))
        g["rules_withdrawn"] = True
    pdf_path(guide_id).unlink(missing_ok=True)
    _path(guide_id).unlink()
    return g


def confirm_rows(guide_id: str, rows: list[dict], by: str) -> dict:
    by = (by or "").strip()
    if not by:
        raise ValueError("Name the reviewer confirming the rows.")
    g = get(guide_id)
    stored = {r["id"]: r for r in g["rows"]}
    keys = {k for _, _, k in KEY_MAP}
    out = []
    for r in rows:
        old = stored.get(r.get("id")) if isinstance(r, dict) else None
        vals = r.get("values") if isinstance(r, dict) else None
        if old is None or not isinstance(vals, dict) or set(vals) != set(old["values"]) \
                or any(v is not None and not isinstance(v, str) for v in vals.values()):
            raise ValueError("Each row must be an existing row with a value (text or blank) for every density code.")
        if r.get("key") not in keys | {None}:
            raise ValueError(f"Unknown R-Codes figure: {r.get('key')}")
        edited = {f: str(r.get(f) or "")[:300] for f in ("item", "sub", "reference")}
        out.append({**old, **edited, "key": r.get("key"), "values": {c: (v or None) for c, v in vals.items()}})
    g.update(rows=out, rows_confirmed_by=by, rows_confirmed_on=date.today().isoformat())
    save(g)
    return g


# ---------------------------------------------------------------- comparison
_NUM = r"\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?"
_SOURCE_RE = re.compile(r"\bLPP\b|\bLDP\b|Local Development Plan|Design Guideline|Design Essential|R-?MD|Structure Plan", re.I)
_TRANSITIONAL_RE = re.compile(r"section 4|transitional", re.I)
TOLERANCE = 0.001


def parse_value(text: str | None) -> tuple[float, str] | None:
    """A single figure with its unit, normalised to m / m2 / %. Ranges, several figures or text -> None."""
    if not text:
        return None
    text = re.sub(r"(?<=[\d\s])m2\b", "m²", text, flags=re.I)  # the "2" of a typed "m2" is not a second figure
    nums = re.findall(_NUM, text)
    if len(nums) != 1:
        return None
    m = re.search(rf"({_NUM})\s*(mm|m²|m2|sqm|sq\.?\s?m|m|%)?", text)
    v, unit = float(m.group(1).replace(",", "")), (m.group(2) or "").lower()
    if unit == "mm":
        return v / 1000, "m"
    if unit in ("m²", "m2", "sqm") or unit.startswith("sq"):
        return v, "m2"
    return v, unit


def _conditions(row: dict) -> dict:
    text = f"{row.get('item', '')} {row.get('sub', '')}"
    out = {}
    for name, word in (("wall_height", "height"), ("wall_length", "length")):
        m = re.search(rf"{word}\s*(?:≤|<=|<|up to|max\.?)?\s*({_NUM})\s*m\b", text, re.I)
        if m:
            out[name] = float(m.group(1))
    return out


def _check(row: dict, code: str, ref_data: dict) -> dict:
    from . import rcodes_ref

    res = {"status": "needs_judgement", "guide": None, "rcodes": None, "unit": "", "table": "", "clause": "",
           "page": None, "note": ""}
    key, reference = row.get("key"), row.get("reference") or ""
    parsed = parse_value(row["values"].get(code))
    if parsed:
        res["guide"], res["unit"] = parsed
    if not key:
        res["note"] = "No R-Codes figure mapped to this row; assess against the design principle."
        return res
    if _TRANSITIONAL_RE.search(reference):
        res["note"] = ("Cites Part C section 4 transitional provisions, which are not in R-Codes Volume 1 "
                       "Version 3 (10 April 2026).")
        return res
    if key == "building_height_skillion_concealed_m" and "gable" in row.get("sub", "").lower() \
            and "C" in rcodes_ref.parts_for(code):
        res["note"] = "Part C groups gable roofs with pitched roofs (Table 3.2a); check which height applies."
        return res
    ref = rcodes_ref.lookup(key, code, data=ref_data, **_conditions(row))
    if ref is None and rcodes_ref.dwelling_dependent(key, code, data=ref_data, **_conditions(row)):
        res["note"] = ("Depends on the dwelling type: at R30-R40 single houses follow Part B and grouped dwellings "
                       "Part C, which differ here. Check the row against the part for its dwelling type.")
        return res
    if ref is None:
        if key == "primary_garden_area_min_m2":
            res["note"] = "Depends on site area band (Table 1.1a), not density code."
            return res
        if key.startswith("boundary_setback"):
            res["note"] = "Depends on wall height and length (Tables 2a/2b, 3.4a); not stated in the row."
            return res
        res["status"] = "not_in_reference"
        res["note"] = f"No R-Codes reference value for {code}."
        return res
    res.update(rcodes=ref["value"], table=ref["table"], clause=ref["clause"], page=ref["page"])
    if not parsed:
        res["note"] = "Guide value is not a single figure (range, text or blank)."
        return res
    if ref["unit"] != res["unit"]:
        res["note"] = f"Units differ (guide {res['unit'] or 'none'}, R-Codes {ref['unit'] or 'none'})."
        return res
    same = abs(res["guide"] - ref["value"]) <= TOLERANCE
    if not same and key in _SITE_AREA_PAIR:
        same = _site_area_other(res, key, code, ref, ref_data, _conditions(row))
    if re.match(r"R-?MD", code, re.I):
        res["status"], res["note"] = "source_needed", "R-MD codes are set by council policy; check the cited instrument."
    elif same:
        res["status"] = "match"
    elif _SOURCE_RE.search(reference):
        res["status"], res["note"] = "source_needed", "Differs from R-Codes; the row cites a council/estate instrument."
    else:
        res["status"] = "mismatch"
    return res


# Table D gives a minimum and an average site area per code; guides often quote one under the other's label.
_SITE_AREA_PAIR = {"site_area_min_m2": ("site_area_avg_m2", "average"), "site_area_avg_m2": ("site_area_min_m2", "minimum")}


def _site_area_other(res: dict, key: str, code: str, ref: dict, ref_data: dict, conditions: dict) -> bool:
    """Guide value differs from the mapped site-area figure: compare it with the other one (min <-> average).
    Matches -> report that figure with a note naming both; otherwise keep the mapped figure and name the other."""
    from . import rcodes_ref

    other_key, other_name = _SITE_AREA_PAIR[key]
    other = rcodes_ref.lookup(other_key, code, data=ref_data, **conditions)
    if other is None:
        return False
    this_name = _SITE_AREA_PAIR[other_key][1]
    if abs(res["guide"] - other["value"]) <= TOLERANCE:
        res.update(rcodes=other["value"], table=other["table"], clause=other["clause"], page=other["page"])
        res["note"] = (f"Guide value is the {other_name} site area (Table D); the row is labelled {this_name}, "
                       f"whose {this_name} is {ref['value']:g} m².")
        return True
    res["note"] = f"Table D {this_name} is {ref['value']:g} m²; the {other_name} is {other['value']:g} m²."
    return False


def _key_unit(key: str | None) -> str | None:
    """Unit the R-Codes reference uses for a key (None when the key has no reference value)."""
    from . import rcodes_ref

    return next((i["unit"] for i in rcodes_ref.load()["items"] if i["key"] == key), None) if key else None


def _downgrade_published(guide: dict) -> None:
    """Rules published from cells whose result has since changed become draft at once (assessments -> REVIEW)."""
    from .config import PUBLISHED_RULES_DIR

    if not guide.get("published_on") or not guide.get("changed_cells"):
        return
    kind = "estates" if guide.get("authority") == "estate" else "councils"
    path = PUBLISHED_RULES_DIR / kind / guide["state"] / f"{guide['authority_slug']}.json"
    if not path.exists():
        return
    lib = json.loads(path.read_text(encoding="utf-8"))
    if lib["library"].get("version") != guide["id"]:
        return
    changed = {tuple(c) for c in guide["changed_cells"]}
    for r in lib["rules"]:
        if tuple(r.get("source_cell", [])) in changed and r.get("validated"):
            r.update(validated=False, validated_by=None, validated_on=None,
                     explanation="Guide result changed since publishing; re-decide.")
    path.write_text(json.dumps(lib, indent=1, ensure_ascii=False), encoding="utf-8")


def compare(guide: dict) -> dict:
    """Fill row["results"][code]. A cell whose result changed since the last run loses its review decision."""
    from . import rcodes_ref

    ref_data = rcodes_ref.load()
    changed = [c for c in guide.get("changed_cells", [])]
    for row in guide["rows"]:
        for code in row["values"]:
            new = _check(row, code, ref_data)
            old = row.get("results", {}).get(code)
            if old and (old["status"], old["guide"], old["rcodes"]) != (new["status"], new["guide"], new["rcodes"]):
                row.setdefault("review", {}).pop(code, None)
                if [row["id"], code] not in changed:
                    changed.append([row["id"], code])
            row.setdefault("results", {})[code] = new
    guide["changed_cells"] = changed
    guide["compared_on"] = datetime.now().isoformat(timespec="seconds")
    _downgrade_published(guide)
    return guide


# ---------------------------------------------------------------- review
DECISIONS = ("accept", "correct", "not_applicable")


def decide(guide_id: str, row_id: str, code: str, decision: str, by: str, value: str | None = None,
           citation: str | None = None, note: str | None = None) -> dict:
    """Record a named reviewer's decision on one cell. Accepting a figure that differs from the R-Codes needs a
    citation of the instrument that varies them."""
    from . import rcodes_ref

    by = (by or "").strip()
    if not by:
        raise ValueError("A named reviewer is required.")
    if decision not in DECISIONS:
        raise ValueError(f"Decision must be one of {', '.join(DECISIONS)}.")
    if not rcodes_ref.is_verified():
        raise ValueError("Verify the R-Codes reference library before deciding guide rows.")
    g = get(guide_id)
    row = next((r for r in g["rows"] if r["id"] == row_id), None)
    if row is None or code not in row["values"]:
        raise KeyError(f"{row_id}/{code}")
    status = row.get("results", {}).get(code, {}).get("status")
    citation = (citation or "").strip() or None
    want = _key_unit(row.get("key"))
    if decision == "accept":
        if status in ("mismatch", "source_needed") and not citation:
            raise ValueError("Accepting a figure that differs from the R-Codes needs a citation of the instrument "
                             "that varies them; otherwise correct it or mark it not applicable.")
        value = row["values"][code]
    elif decision == "correct":
        if not parse_value(value):
            raise ValueError("Give the corrected value as a single figure with its unit, e.g. 3m.")
    if decision in ("accept", "correct") and want is not None:
        got = parse_value(value)
        if not got:
            raise ValueError("The guide's figure is not a single value; correct it to one figure or mark it not applicable.")
        if got[1] != want:
            raise ValueError(f"The value's unit ({got[1] or 'none'}) does not match the R-Codes unit "
                             f"({want or 'none'}); correct it with the right unit.")
    else:
        value = None
    row.setdefault("review", {})[code] = {"decision": decision, "value": value, "citation": citation,
                                         "note": (note or "").strip() or None, "by": by,
                                         "on": date.today().isoformat()}
    g["changed_cells"] = [c for c in g.get("changed_cells", []) if c != [row_id, code]]
    save(g)
    return g


# ---------------------------------------------------------------- publish
# guide key -> (drawing measure, rule type, transform). Anything else stays a verified checklist, not a rule.
PUBLISH_MAP = {
    "primary_street_setback_m": ("front_setback_m", "min", lambda v: v),
    "boundary_setback_no_major_openings_m": ("side_setback_m", "min", lambda v: v),
    "wall_height_max_m": ("wall_height_m", "max", lambda v: v),
    "building_height_pitched_m": ("building_height_m", "max", lambda v: v),
    "building_height_skillion_concealed_m": ("building_height_m", "max", lambda v: v),
    "site_area_min_m2": ("site_area_m2", "min", lambda v: v),
    "min_frontage_m": ("frontage_m", "min", lambda v: v),
    "site_cover_max_pct": ("site_coverage_pct", "max", lambda v: v),
    "open_space_min_pct": ("site_coverage_pct", "max", lambda v: 100 - v),
    "garage_width_max_pct": ("garage_frontage_pct", "max", lambda v: v),
}
_HEIGHT_KEYS = ("building_height_pitched_m", "building_height_skillion_concealed_m")


def _rule(g: dict, row: dict, code: str, key: str, value: float, d: dict, validated: bool) -> dict:
    from .measures import label, unit

    measure, typ, _ = PUBLISH_MAP[key]
    res = row["results"].get(code, {})
    src = f"; R-Codes {res['table']} p.{res['page']}" if res.get("table") else ""
    rid = f"{g['authority_slug'].upper()}-{'building_height_max_m' if key in _HEIGHT_KEYS else key}-{code}"
    word = "at least" if typ == "min" else "no more than"
    return {"id": rid, "title": f"{row['item']} - {row['sub']} ({code})".replace(" - ()", ""), "type": typ,
            "measure": measure, "value": value, "severity": "high",
            "clause": f"{row.get('reference') or g['name']}{src}" + (f"; {d['citation']}" if d.get("citation") else ""),
            "corrective_action": f"Bring the {label(measure).lower()} to {word} {value:g}{unit(measure)}.",
            "applies_when": {"density_code": [code]}, "validated": validated,
            "validated_by": d["by"] if validated else None, "validated_on": d["on"] if validated else None,
            "source_cell": [row["id"], code], "guide": g["id"]}


def publish(guide_id: str, by: str) -> Path:
    """Write decided, mappable cells as rules. Cells whose result changed since they were published stay in the
    library as draft (validated False -> REVIEW) until decided again."""
    from . import rcodes_ref
    from .config import PUBLISHED_RULES_DIR

    by = (by or "").strip()
    if not by:
        raise ValueError("Name the reviewer publishing the rules.")
    if not rcodes_ref.is_verified():
        raise ValueError("Verify the R-Codes reference library before publishing.")
    g = get(guide_id)
    if not g.get("rows_confirmed_by"):
        raise ValueError("Confirm the guide's rows against the PDF before publishing.")
    kind = "estates" if g["authority"] == "estate" else "councils"
    path = PUBLISHED_RULES_DIR / kind / g["state"] / f"{g['authority_slug']}.json"
    previous = {}
    if path.exists():
        previous = {tuple(r.get("source_cell", [])): r for r in json.loads(path.read_text(encoding="utf-8"))["rules"]}
    changed = {tuple(c) for c in g.get("changed_cells", [])}
    out, heights = [], {}
    for row in g["rows"]:
        key = row.get("key")
        for code in row["values"]:
            d = row.get("review", {}).get(code) or {}
            parsed = parse_value(d.get("value"))
            if key in PUBLISH_MAP and d.get("decision") in ("accept", "correct") and parsed and parsed[1] == _key_unit(key):
                value = PUBLISH_MAP[key][2](parse_value(d["value"])[0])
                rule = _rule(g, row, code, key, value, d, True)
                if key in _HEIGHT_KEYS:
                    if code in heights and heights[code]["value"] <= value:
                        continue
                    heights[code] = rule
                    continue
                out.append(rule)
            elif (row["id"], code) in changed and (row["id"], code) in previous:
                out.append({**previous[(row["id"], code)], "validated": False, "validated_by": None,
                            "validated_on": None, "explanation": "Guide result changed since publishing; re-decide."})
    for rule in heights.values():
        rule["explanation"] = "Roof type is not on the drawings; the lower of the guide's two building heights applies."
        out.append(rule)
    lib = {"library": {"id": g["authority_slug"], "name": g["name"], "layer": kind[:-1], "status": "validated",
                       "version": g["id"], "published_by": by, "published_on": date.today().isoformat(),
                       "source": f"{g['name']} checked against R-Codes Volume 1; cells decided by named reviewers."},
           "rules": out}
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.replace(path.with_name(path.name + ".bak"))
    path.write_text(json.dumps(lib, indent=1, ensure_ascii=False), encoding="utf-8")
    g.update(published_on=lib["library"]["published_on"], published_by=by)
    save(g)
    return path
