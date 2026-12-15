"""Compliance guides: council / estate reference guides checked against the R-Codes reference library.

Flow: upload -> extract rows -> reviewer confirms rows -> compare -> reviewer decides each cell -> publish.
A corrected guide is uploaded as a new edition of the same guide: unchanged cells keep their decisions.
DesignGuard reports evidence only; it never calls a guide or row accurate, correct or compliant.
"""
import json
import re
from datetime import date, datetime
from pathlib import Path

import pdfplumber

from . import guide_grid, ocr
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


_HEADER_ITEM = re.compile(r"^(compliance\s+|review\s+)?(item|topic|element|requirement|criteria|control)s?$", re.I)
_HEADER_SUB = re.compile(r"^sub[- ]?(item|requirement|topic|element|criteria)s?$", re.I)


def is_header(row: dict) -> bool:
    """A table header read as a data row ("Compliance Item | Sub-Requirement")."""
    return not row.get("key") and bool(_HEADER_ITEM.match((row.get("item") or "").strip())
                                       or _HEADER_SUB.match((row.get("sub") or "").strip()))


def _clean(cell) -> str:
    return re.sub(r"\s+", " ", str(cell or "")).strip()


def _readable(text: str) -> bool:
    cid = sum(len(m) for m in re.findall(r"\(cid:\d+\)", text))
    return bool(text.strip()) and cid <= 0.3 * len(text)


_RANGE_HEAD_RE = re.compile(r"\bR(\d+(?:\.\d+)?)\s*[–—-]\s*R(\d+(?:\.\d+)?)\b", re.I)


def _range_columns(cells: list[str]) -> dict[int, tuple[str, str]]:
    """Header of a lot-type table ("Cottage / Rear-Load Lots (7.5m–10.0m Frontage / R40–R60)"):
    {column: (code range, label)}. Needs a "Compliance Item" first cell and at least two such columns."""
    if not _HEADER_ITEM.match(cells[0] if cells else ""):
        return {}
    out = {}
    for i, c in enumerate(cells):
        m = _RANGE_HEAD_RE.search(c) if i >= 2 else None
        if m:
            label = re.sub(r"\s*/?\s*\)", ")", (c[:m.start()] + c[m.end():]).replace("( /", "("))
            out[i] = (f"R{m.group(1)}-R{m.group(2)}", re.sub(r"\(\s*\)", "", label).strip(" /"))
    return out if len(out) >= 2 else {}


TEXT_COL = "ALL"   # the rule column of a text table (no density-code columns), e.g. a council's local-policy overrides
_TABLE_TITLE_RE = re.compile(r"^Table\s*\d+\b", re.I)   # OCR may drop the space: "Table2"


_HEADER_START = re.compile(r"^(compliance\s+)?(item|topic|element|requirement|criteria|control)s?\b", re.I)
_NOTE_RE = re.compile(r"Drafting Note:\s*(.+)", re.S | re.I)
_PAGE_FOOT_RE = re.compile(r"^Page \d+ of \d+\b.*$", re.M | re.I)


def _page_note(text: str) -> str | None:
    """The "Drafting Note: ..." under a page's table (page footer left out)."""
    m = _NOTE_RE.search(text or "")
    return re.sub(r"\s+", " ", _PAGE_FOOT_RE.sub("", m.group(1))).strip()[:800] or None if m else None


_FIGURE_RE = re.compile(r"\d+(\.\d+)?\s*(m|mm|m²|m2|%)\b")
_CONTEXT_HEAD_RE = re.compile(r"suburb|context|council|\bLGA\b|location|zone", re.I)
_STATUS_HEAD_RE = re.compile(r"review\s+status", re.I)


_ZONE_RE = re.compile(r"\b(NRZ|GRZ|RGZ|MUZ|LDRZ|TZ|ACZ|CDZ|UGZ|CCZ|RLZ|SUZ|IN\dZ)\d*\b")
_PRINCIPLE_HEAD_RE = re.compile(r"principle", re.I)


def column_id(label: str) -> str:
    """Short key for a column named by a zone or planning instrument rather than a density code:
    "General Residential GRZ (Clause 32.08)" -> "GRZ", "ResCode – VPP Clause 54" -> "Clause 54", "SLHC (Type A)" -> "SLHC"."""
    zone = _ZONE_RE.search(label)
    if zone:
        return zone.group(1)
    clause = re.search(r"\bClause\s+(\d+(?:\.\d+)*)", label, re.I)
    if clause:
        return f"Clause {clause.group(1)}"
    acronym = next((a for a in re.findall(r"\b[A-Z]{3,6}\b", label) if a not in ("VPP", "NCC", "BCA")), None)
    return acronym or " ".join(re.findall(r"[A-Za-z0-9]+", label)[:3])[:30] or "Column"


def zones_in(label: str) -> list[str]:
    return list(dict.fromkeys(m.group(1) for m in _ZONE_RE.finditer(label or "")))


def _named_columns(cells: list[str]) -> dict[int, str]:
    """Header whose deemed-to-comply columns are zones or instruments ("Compliance Item | Sub-Requirement | SLHC |
    ResCode Clause 54 | Building Regs 2018 | Design Principles | ..."): {column: key}. Needs two or more such
    columns, each with a heading, between the sub-item and the Design Principles."""
    if not cells or not _HEADER_ITEM.match(cells[0]):
        return {}
    p = next((i for i, c in enumerate(cells) if i >= 2 and _PRINCIPLE_HEAD_RE.search(c)), None)
    mid = cells[2:p] if p else []
    if len(mid) < 2 or not all(mid) or any(CODE_RE.match(c) or _RANGE_HEAD_RE.search(c) for c in mid):
        return {}
    out: dict[int, str] = {}
    for i in range(2, p):
        key = column_id(cells[i])
        out[i] = key if key not in out.values() else f"{key} {i}"
    return out


def _inside(a: tuple, b: tuple) -> bool:
    return a[0] >= b[0] - 1 and a[1] >= b[1] - 1 and a[2] <= b[2] + 1 and a[3] <= b[3] + 1


def _is_matrix_header(cells: list[str]) -> bool:
    """Header of a side-by-side table: one row per estate or place, one column per topic
    ("Stockland WA Estate | Suburb | Min. Primary Setback | Fencing Colour | Review Status")."""
    filled = [c for c in cells if c]
    return (len(filled) >= 3 and len(filled) == len(cells) and not _HEADER_ITEM.match(cells[0])
            and not any(_FIGURE_RE.search(c) or CODE_RE.match(c) for c in cells))


def _matrix_columns(cells: list[str]) -> dict:
    context = 1 if len(cells) > 3 and _CONTEXT_HEAD_RE.search(cells[1]) else None
    status = len(cells) - 1 if _STATUS_HEAD_RE.search(cells[-1]) else None
    first = 2 if context else 1
    return {"context": context, "status": status,
            "topics": {i: cells[i] for i in range(first, len(cells)) if i != status}}


def _matrix_rows(cells: list[str], m: dict, title: str | None, pno: int, n: int) -> list[dict]:
    """One row per (place, topic) cell: item = the place, sub = the topic, the cell's text in TEXT_COL."""
    if len(cells) <= max(m["topics"]) or not cells[0]:
        return []
    out = []
    for i, topic in m["topics"].items():
        if cells[i]:
            out.append({"id": f"r{n + len(out) + 1}", "item": cells[0], "sub": topic, "key": None,
                        "values": {TEXT_COL: cells[i]}, "principle": "", "reference": "",
                        "context": cells[m["context"]] if m["context"] else "",
                        "guide_status": cells[m["status"]] if m["status"] is not None else "",
                        "page": pno, "table": title, "matrix": True, "results": {}, "review": {}})
    return out


_RULE_HDR = re.compile(r"rule|requirement|standard|check", re.I)
_REF_HDR = re.compile(r"reference|clause|source", re.I)
_STATUS_HDR = re.compile(r"status", re.I)


def _text_columns(cells: list[str]) -> tuple[int, dict[str, int]]:
    """Rule column and (principle, reference, status) columns of a text table, by header name.
    "Compliance Topic | Context | Key Rule | Action | Reference | Status" -> 2, {principle 3, reference 4, status 5}."""
    rule = next((i for i, c in enumerate(cells) if i > 0 and _RULE_HDR.search(c) and not _HEADER_SUB.match(c)), 2)
    after = list(range(rule + 1, len(cells)))
    ref = next((i for i in after if _REF_HDR.search(cells[i])), None)
    status = next((i for i in after if _STATUS_HDR.search(cells[i])), None)
    principle = next((i for i in after if i not in (ref, status)), None)
    return rule, {"principle": principle, "reference": ref, "status": status}


def _compact(table: list[list]) -> list[list]:
    """A Word table exported with each column spread over several grid columns ("", "Compliance item", "", "",
    "Standard / verification", ...): every cell goes to the column of its nearest heading, and a row that only
    continues the text of the row above (no item, reference or status) is joined to it."""
    rows = [[_clean(c) for c in r] for r in table]
    h = next((n for n, r in enumerate(rows) if len(r) >= 6 and not r[0]
              and any(c and _HEADER_ITEM.match(c) for c in r[1:3])), None)
    if h is None:
        return table
    heads = [i for i, c in enumerate(rows[h]) if c and (i == 0 or c != rows[h][i - 1])]
    out = rows[:h] + [[rows[h][i] for i in heads]]
    for r in rows[h + 1:]:
        cols: list[list[str]] = [[] for _ in heads]
        for i, c in enumerate(r):
            if c:
                k = min(range(len(heads)), key=lambda j: (abs(heads[j] - i), heads[j]))
                if c not in cols[k]:
                    cols[k].append(c)
        merged = [" ".join(c) for c in cols]
        if not any(merged):
            continue
        prev = out[-1] if len(out) > h + 1 else None
        if prev and not merged[0] and not any(merged[-2:]):
            out[-1] = [f"{a} {b}".strip() for a, b in zip(prev, merged)]
            continue
        out.append(merged)
    return out


def _page_tables(page, ocr_lines: list[dict] | None) -> list[tuple[list[list], str | None]]:
    """(rows, group heading) per table on the page: filled from OCR lines when the page has no text layer;
    a table with a broken grid re-read by position (the text boxes laid over it are part of it)."""
    found = page.find_tables()
    if ocr_lines is not None:
        return [(ocr.table_rows(t, ocr_lines), None) for t in found]
    broken = [t.bbox for t in found if guide_grid.is_broken(t, _HEADER_ITEM.match)]
    return [guide_grid.read(t, _HEADER_ITEM.match) if t.bbox in broken else (_compact(t.extract()), None)
            for t in found if t.bbox in broken or not any(_inside(t.bbox, b) for b in broken)]


def extract(pdf_path: Path) -> dict:
    """Rows from the guide's tables. Item, principle and reference carry down across merged (blank) cells.
    Columns are density codes, or lot types each covering a code range (kept as e.g. "R40-R60", with its label).
    A text table ("Compliance Topic | Context | Key Rule | Action | Reference | Status") is read with its rule in one
    column, TEXT_COL. A titled table whose header is neither is not read; its title is listed in `tables_not_read`.
    `layout` keeps each table's title, header row, column headings and drafting note, so the guide can be printed
    back in its own format (guide_pdf.py).
    A PDF whose fonts carry no text (cid fonts) is read by OCR when it is installed (`ocr: True`): its rows must be
    checked against the PDF before they are confirmed."""
    unreadable = {"readable": False, "codes": [], "rows": [], "column_labels": {}, "tables_not_read": [],
                  "layout": [], "doc_title": None, "ocr": False}
    with pdfplumber.open(str(pdf_path)) as pdf:
        texts = [pg.extract_text() or "" for pg in pdf.pages]
        ocr_lines = None
        if not _readable("".join(texts)):
            if not ocr.available():
                return unreadable
            ocr_lines = [ocr.lines(pg) for pg in pdf.pages]
            texts = [ocr.page_text(lines) for lines in ocr_lines]
            if not _readable("".join(texts)):
                return unreadable
        rows, cols, labels, skipped, title, layout, matrix = [], None, {}, [], None, {}, None

        def lay() -> dict:
            return layout.setdefault(title or "", {"title": title, "header": None, "columns": {}, "col_index": {},
                                                   "note": None})

        for pno, page in enumerate(pdf.pages, start=1):
            for table, group in _page_tables(page, ocr_lines[pno - 1] if ocr_lines else None):
                carry = {"item": "", "principle": "", "reference": ""}
                tail_at = None   # a text table's principle / reference / status columns, by header name
                for raw in table:
                    cells = [_clean(c) for c in raw]
                    if cells and _TABLE_TITLE_RE.match(cells[0]) and not any(cells[1:]):
                        if title and title not in skipped and not any(r.get("table") == title for r in rows):
                            skipped.append(title)
                        title, cols, matrix = cells[0], None, None   # a new table: its own header sets the columns
                        continue
                    if matrix:
                        rows += _matrix_rows(cells, matrix, title, pno, len(rows))
                        continue
                    if title and cols is None and _is_matrix_header(cells):
                        matrix = _matrix_columns(cells)
                        lay().update(header=cells, kind="matrix", topics=list(matrix["topics"].values()))
                        labels.setdefault(TEXT_COL, "Requirement")
                        continue
                    if cells and _HEADER_ITEM.match(cells[0]) and not lay()["header"]:
                        lay()["header"] = cells
                    ranged = _range_columns(cells)
                    if ranged:
                        cols = {i: code for i, (code, _) in ranged.items()}
                        labels.update({code: label for code, label in ranged.values() if label})
                        lay()["columns"].update({code: cells[i] for i, code in cols.items()})
                        lay()["col_index"].update({code: i for i, code in cols.items()})
                        continue
                    found = {i: norm_code(CODE_RE.search(c).group(0)) for i, c in enumerate(cells)
                             if i >= 2 and CODE_RE.match(c)}
                    if found and not any(re.search(r"\d+(\.\d+)?\s*(m|mm|m²|m2|%)\b", c) for c in cells):
                        cols = found
                        lay()["columns"].update({code: cells[i] for i, code in cols.items()})
                        lay()["col_index"].update({code: i for i, code in cols.items()})
                        continue
                    named = _named_columns(cells) if cols is None else {}
                    if named:
                        cols = named
                        labels.update({code: cells[i] for i, code in cols.items()})
                        lay()["columns"].update({code: cells[i] for i, code in cols.items()})
                        lay()["col_index"].update({code: i for i, code in cols.items()})
                        continue
                    if len(cells) >= 4 and _HEADER_ITEM.match(cells[0]) and cols is None:
                        rule, tail_at = _text_columns(cells)
                        cols = {rule: TEXT_COL}
                        labels[TEXT_COL] = cells[rule] or "Rule"
                        continue
                    if not cols or len(cells) <= max(cols) or not any(cells[i] for i in cols):
                        continue
                    last = max(cols)
                    tail = cells[last + 1:] + ["", "", ""]
                    if tail_at and TEXT_COL in cols.values():
                        tail = [cells[i] if i is not None and i < len(cells) else ""
                                for i in (tail_at["principle"], tail_at["reference"], tail_at["status"])]
                    if is_header({"item": cells[0], "sub": cells[1] if min(cols) > 1 else ""}):
                        continue
                    item = cells[0] or carry["item"]
                    principle = tail[0] or (carry["principle"] if not cells[0] else "")
                    reference = tail[1] or (carry["reference"] if not cells[0] else "")
                    carry = {"item": item, "principle": principle or carry["principle"],
                             "reference": reference or carry["reference"]}
                    sub = cells[1] if min(cols) > 1 else ""
                    text_row = TEXT_COL in cols.values()
                    rows.append({"id": f"r{len(rows) + 1}", "item": item, "sub": sub,
                                 "key": None if text_row else key_for(item, sub),
                                 "values": {code: (cells[i] or None) for i, code in cols.items()},
                                 "principle": principle, "reference": reference, "guide_status": tail[2],
                                 "page": pno, "table": title, "results": {}, "review": {}})
                if group:
                    lay()["group"] = group
            note = _page_note(texts[pno - 1])
            if note:
                lay()["note"] = note
        if title and title not in skipped and not any(r.get("table") == title for r in rows):
            skipped.append(title)
        first = texts[0].strip().splitlines()
    doc_title = first[0].strip()[:150] if first and not (_TABLE_TITLE_RE.match(first[0])
                                                          or _HEADER_START.match(first[0])) else None
    codes = list(dict.fromkeys(c for r in rows for c in r["values"]))
    used = {r.get("table") or "" for r in rows}
    return {"readable": True, "codes": codes, "rows": rows, "column_labels": {c: labels[c] for c in codes if c in labels},
            "tables_not_read": skipped, "layout": [v for k, v in layout.items() if k in used], "doc_title": doc_title,
            "ocr": ocr_lines is not None}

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
    from .guide_accuracy import snapshot
    g["first_read"] = snapshot(g["rows"])   # what DesignGuard read, scored later against the confirmed rows
    save(g)
    return g


def with_layout(g: dict) -> dict:
    """The guide with its table layout; a guide uploaded before layouts were kept reads it from its stored PDF."""
    if "layout" not in g and pdf_path(g["id"]).exists():
        ex = extract(pdf_path(g["id"]))
        g = g | {"layout": ex["layout"], "doc_title": ex["doc_title"]}
    return g


def _summary(g: dict) -> dict:
    counts = {s: 0 for s in ("match", "mismatch", "source_needed", "needs_judgement", "not_in_reference", "checklist")}
    cells = decided = 0
    for r in g["rows"]:
        for code, res in r.get("results", {}).items():
            counts[res["status"]] += 1
            cells += 1
            decided += bool((r.get("review", {}).get(code) or {}).get("decision"))
    return {k: g.get(k) for k in ("id", "name", "authority", "authority_slug", "state", "uploaded_on", "readable",
                                  "rows_confirmed_by", "published_on")} | {"edition": g.get("edition", 1),
        "updated_on": ((g.get("editions") or [{}])[-1].get("uploaded_on") or g.get("uploaded_on")),
        "rows": len(g["rows"]), "cells": cells, "decided": decided, "counts": counts}


def list_all() -> list[dict]:
    if not GUIDES_DIR.exists():
        return []
    return [_summary(json.loads(p.read_text(encoding="utf-8"))) for p in sorted(GUIDES_DIR.glob("*.json"))]


def _published_file(g: dict) -> Path:
    from .config import PUBLISHED_RULES_DIR

    kind = "estates" if g.get("authority") == "estate" else "councils"
    return PUBLISHED_RULES_DIR / kind / g["state"] / f"{g['authority_slug']}.json"


DWELLINGS = ("single house", "grouped dwelling")


def update_meta(guide_id: str, by: str, name: str | None = None, links: list[dict] | None = None,
                authority: str | None = None, authority_slug: str | None = None, state: str | None = None,
                dwelling: str | None = None) -> dict:
    """Edit a guide's details. Authority, short name and state locate its published rules, so they are locked
    once the guide has been published (delete the guide and upload again to move it). Setting the dwelling type
    the guide covers ("" = not stated) re-runs the comparison, since R30-R40 figures depend on it."""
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
    if dwelling is not None:
        if dwelling not in DWELLINGS + ("",):
            raise ValueError(f"Dwelling type must be one of: {', '.join(DWELLINGS)} (or blank).")
        if (dwelling or None) != g.get("dwelling"):
            g["dwelling"] = dwelling or None
            if g.get("compared_on"):
                compare(g)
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
    for old in GUIDES_DIR.glob(f"{guide_id}.e*.pdf"):
        old.unlink()
    _path(guide_id).unlink()
    return g


def _norm(text: str | None) -> str:
    return re.sub(r"\s+", " ", (text or "")).strip().lower()


def _row_keys(rows: list[dict]) -> list[tuple]:
    """(item, sub, n): the n-th row with this item and sub-item, so repeated rows pair up in order."""
    seen: dict = {}
    out = []
    for r in rows:
        k = (_norm(r["item"]), _norm(r["sub"]))
        seen[k] = seen.get(k, 0) + 1
        out.append((*k, seen[k]))
    return out


def new_edition(guide_id: str, pdf_bytes: bytes, by: str) -> dict:
    """Replace the guide's PDF with a corrected edition. Rows pair up by item and sub-item; a cell whose text is
    unchanged keeps its result and decision, any other cell is checked again and needs a new decision. The rows
    must be confirmed against the new PDF again, and cells that changed make their published rules draft."""
    by = (by or "").strip()
    if not by:
        raise ValueError("Name the person uploading the new edition.")
    g = get(guide_id)
    edition = g.get("edition", 1)
    tmp = pdf_path(guide_id).with_suffix(".next.pdf")
    tmp.write_bytes(pdf_bytes)
    try:
        new = extract(tmp)
    except Exception:
        tmp.unlink(missing_ok=True)
        raise ValueError("The PDF could not be opened. Re-export it from its source file and upload again.")
    if not new["readable"] or not new["rows"]:
        tmp.unlink(missing_ok=True)
        raise ValueError("No guide table could be read from the new edition; the current edition is kept.")

    old_by_key = dict(zip(_row_keys(g["rows"]), g["rows"]))
    next_id = max((int(r["id"][1:]) for r in g["rows"]), default=0)
    changed = [c for c in g.get("changed_cells", [])]
    changes, kept = [], 0
    for key, row in zip(_row_keys(new["rows"]), new["rows"]):
        old = old_by_key.pop(key, None)
        if old is None:
            next_id += 1
            row["id"] = f"r{next_id}"
            changes += [{"kind": "added", "row_id": row["id"], "item": row["item"], "sub": row["sub"], "code": c,
                         "before": None, "after": v} for c, v in row["values"].items() if v]
            continue
        row.update(id=old["id"], key=old.get("key"), item=old["item"], sub=old["sub"])
        for code, value in row["values"].items():
            before = old["values"].get(code)
            if _norm(before) == _norm(value):
                if code in old.get("results", {}):
                    row["results"][code] = old["results"][code]
                if code in old.get("review", {}):
                    row["review"][code] = old["review"][code]
                    kept += 1
                continue
            changes.append({"kind": "changed", "row_id": row["id"], "item": row["item"], "sub": row["sub"],
                            "code": code, "before": before, "after": value})
            if [row["id"], code] not in changed:
                changed.append([row["id"], code])
    for old in old_by_key.values():
        for code, before in old["values"].items():
            if before:
                changes.append({"kind": "removed", "row_id": old["id"], "item": old["item"], "sub": old["sub"],
                                "code": code, "before": before, "after": None})
            if [old["id"], code] not in changed:
                changed.append([old["id"], code])

    pdf_path(guide_id).replace(GUIDES_DIR / f"{guide_id}.e{edition}.pdf")
    tmp.replace(pdf_path(guide_id))
    now = datetime.now().isoformat(timespec="seconds")
    history = g.get("editions") or [{"edition": 1, "uploaded_on": g.get("uploaded_on"), "uploaded_by": None}]
    g.update(rows=new["rows"], codes=new["codes"], column_labels=new["column_labels"], tables_not_read=new["tables_not_read"], layout=new["layout"],
             doc_title=new["doc_title"], readable=True, edition=edition + 1,
             editions=history + [{"edition": edition + 1, "uploaded_on": now, "uploaded_by": by,
                                  "changes": len(changes), "decisions_kept": kept}],
             edition_changes=changes, changed_cells=changed, rows_confirmed_by=None, rows_confirmed_on=None)
    from .guide_accuracy import snapshot
    g["first_read"] = snapshot(new["rows"], edition + 1)
    _downgrade_published(g)   # before compare: a cell now blank leaves changed_cells there, but its rule must go draft
    compare(g)
    save(g)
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
# Citations of a council or estate instrument (scheme, local policy, estate plan, covenant): a figure that differs
# from the R-Codes under one of these needs that document checked, not a correction.
_SOURCE_RE = re.compile(r"\bLPP\b|\bLDP\b|Local Development Plan|Design Guideline|Design Essential|R-?MD|Structure Plan|"
                        r"\bTPS\b|\bDPS\b|\bLPS\b|Planning Scheme|Local Planning Policy|\bPLN\s?\d|Crossover Spec|Covenant",
                        re.I)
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


_CODE_TOKEN = r"R-?MD\s?\d+|R\d+(?:\.\d)?"
_PER_CODE_RE = re.compile(rf"\b({_CODE_TOKEN})\s*:\s*", re.I)
_CODE_LIST_RE = re.compile(rf"\(\s*(?:{_CODE_TOKEN})(?:\s*(?:&|and|,|/)\s*(?:{_CODE_TOKEN}))*\s*\)", re.I)
_MIN_AVG_RE = re.compile(rf"({_NUM})\s*(?:m²|sqm)?\s*(min(?:imum)?|av(?:g|erage)?)\b\.?", re.I)
_LEAD_RE = re.compile(rf"^\s*({_NUM}\s*(?:mm|m²|sqm|m|%)?)\s*\((.+?)\)?\s*$", re.S | re.I)


def guide_figure(text: str | None, code: str, key: str | None = None) -> tuple[float, str, str] | None:
    """The guide's single figure for one density code, as (value, unit, what else the cell adds).
    Reads "R15: 580m² R25: 300m²" per code, ignores "(R15 & R25)", takes the labelled figure of
    "350m² min (450m² avg)" and the leading figure of "4.0m (2.0m under LPP 3.3.22)"."""
    if not text:
        return None
    text = re.sub(r"(?<=[\d\s])m2\b", "m²", text, flags=re.I)
    parts = _PER_CODE_RE.split(text)
    if len(parts) > 1:
        segments = {norm_code(parts[i]): parts[i + 1].strip() for i in range(1, len(parts), 2)}
        if norm_code(code) not in segments:
            return None
        text = segments[norm_code(code)]
    text = _CODE_LIST_RE.sub("", text).strip()
    if key in _SITE_AREA_PAIR:
        want = "min" if key == "site_area_min_m2" else "av"
        for m in _MIN_AVG_RE.finditer(text):
            if m.group(2).lower().startswith(want):
                return float(m.group(1).replace(",", "")), "m2", (text[:m.start()] + text[m.end():]).strip()
    m = _LEAD_RE.match(text)
    lead = parse_value(m.group(1)) if m else None
    if lead:
        return lead[0], lead[1], f"({m.group(2).strip()})"
    single = parse_value(text)
    return (single[0], single[1], "") if single else None


def _is_checklist(row: dict) -> bool:
    """Text guidance: no R-Codes figure mapped and no cell gives a single figure."""
    return not row.get("key") and not any(guide_figure(v, c) for c, v in row["values"].items())


RCODE_COL_RE = re.compile(r"R(-?MD)?\d+(\.\d)?(-R\d+(\.\d)?)?", re.I)


def _check(row: dict, code: str, ref_data: dict, dwelling: str | None = None, state: str = "WA") -> dict | None:
    """One cell's result; None for a header row or a blank cell of a text row (nothing to check)."""
    from . import rcodes_ref

    if is_header(row):
        return None
    res = {"status": "needs_judgement", "guide": None, "rcodes": None, "unit": "", "table": "", "clause": "",
           "page": None, "note": "", "extra": ""}
    key, reference = row.get("key"), row.get("reference") or ""
    if _is_checklist(row):
        if not (row["values"].get(code) or "").strip():
            return None
        res.update(status="checklist", note="Text guidance with no single figure; check it against the drawings.")
        return res
    parsed = guide_figure(row["values"].get(code), code, key)
    if parsed:
        res["guide"], res["unit"], res["extra"] = parsed
    if state != "WA" or not (code == TEXT_COL or RCODE_COL_RE.fullmatch(code)):
        res["note"] = ("No reference figures are loaded for this state or column (only WA R-Codes Volume 1 so far); "
                       "check it against the clause the row cites.")
    else:
        _compare_figure(row, code, key, reference, parsed, res, ref_data, dwelling)
    if res["extra"]:
        res["note"] = f"{res['note']} Guide adds: {res['extra']}".strip()
    return res


def _compare_figure(row: dict, code: str, key: str | None, reference: str, parsed, res: dict, ref_data: dict,
                    dwelling: str | None) -> dict:
    """Fill res (in place) with the R-Codes figure, status and note for a cell that has a guide figure or none."""
    from . import rcodes_ref

    if not key:
        res["note"] = "No R-Codes figure mapped to this row; assess against the design principle."
        return res
    if _TRANSITIONAL_RE.search(reference):
        res["note"] = ("Cites Part C section 4 transitional provisions, which are not in R-Codes Volume 1 "
                       "Version 3 (10 April 2026).")
        return res
    if key == "building_height_skillion_concealed_m" and "gable" in row.get("sub", "").lower() \
            and "C" in rcodes_ref.parts_for(code, dwelling):
        res["note"] = "Part C groups gable roofs with pitched roofs (Table 3.2a); check which height applies."
        return res
    ref = rcodes_ref.lookup(key, code, data=ref_data, dwelling=dwelling, **_conditions(row))
    if ref is None and not dwelling and rcodes_ref.dwelling_dependent(key, code, data=ref_data, **_conditions(row)):
        res["note"] = ("Depends on the dwelling type: at R30-R40 single houses follow Part B and grouped dwellings "
                       "Part C, which differ here. Set the guide's dwelling type in Edit details, or check the row "
                       "against the part for its dwelling type.")
        return res
    if ref is None and "-R" in code:
        known = [(c, i["value"]) for c, i in rcodes_ref.spread(key, code, data=ref_data, dwelling=dwelling,
                                                               **_conditions(row)) if i]
        if len({v for _, v in known}) > 1:
            res["note"] = ("The column covers several codes whose R-Codes figures differ ("
                           + ", ".join(f"{c} {v:g}" for c, v in known) + "); check it per lot code.")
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


_RELABEL = {"needs_judgement", "checklist"}


def _differs(old: dict, new: dict) -> bool:
    """A changed result loses its decision, except a text row moving between Needs judgement and Checklist."""
    if (old.get("guide"), old.get("rcodes")) != (new["guide"], new["rcodes"]):
        return True
    return old["status"] != new["status"] and not {old["status"], new["status"]} <= _RELABEL


def compare(guide: dict) -> dict:
    """Fill row["results"][code]. A cell whose result changed since the last run loses its review decision."""
    from . import rcodes_ref

    ref_data = rcodes_ref.load()
    changed = [c for c in guide.get("changed_cells", [])]
    for row in guide["rows"]:
        for code in row["values"]:
            new = _check(row, code, ref_data, guide.get("dwelling"), guide.get("state") or "WA")
            old = row.get("results", {}).get(code)
            if new is None:   # header row or blank cell of a text row: nothing to check or decide
                row.setdefault("results", {}).pop(code, None)
                row.setdefault("review", {}).pop(code, None)
                changed = [c for c in changed if c != [row["id"], code]]
                continue
            if old and _differs(old, new):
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
    by = _reviewer(by)
    if decision not in DECISIONS:
        raise ValueError(f"Decision must be one of {', '.join(DECISIONS)}.")
    g = get(guide_id)
    if compares_with_reference(g):
        _require_verified_reference()
    row = next((r for r in g["rows"] if r["id"] == row_id), None)
    if row is None or code not in row["values"]:
        raise KeyError(f"{row_id}/{code}")
    _record(g, row, code, decision, by, value, citation, note)
    save(g)
    return g


def accept_matches(guide_id: str, by: str) -> tuple[dict, int]:
    """Accept, as one named reviewer, every undecided cell whose figure matches the R-Codes and adds nothing
    (cells whose guide text adds a variation are left for a one-by-one decision)."""
    by = _reviewer(by)
    _require_verified_reference()
    g = get(guide_id)
    n = 0
    for row in g["rows"]:
        for code, res in list(row.get("results", {}).items()):
            if res["status"] == "match" and not res.get("extra") \
                    and not (row.get("review", {}).get(code) or {}).get("decision"):
                _record(g, row, code, "accept", by)
                n += 1
    save(g)
    return g, n


def _reviewer(by: str | None) -> str:
    by = (by or "").strip()
    if not by:
        raise ValueError("A named reviewer is required.")
    return by


def compares_with_reference(g: dict) -> bool:
    """Only WA guides are checked against a reference (R-Codes Volume 1), so only they wait for it to be verified."""
    return (g.get("state") or "WA") == "WA"


def _require_verified_reference() -> None:
    from . import rcodes_ref

    if not rcodes_ref.is_verified():
        raise ValueError("Verify the R-Codes reference library before deciding guide rows.")


def _figure_text(raw: str | None, code: str, key: str | None) -> str | None:
    """The accepted guide value: the cell as written when it is one figure, else its figure for this code."""
    if parse_value(raw):
        return raw
    fig = guide_figure(raw, code, key)
    return f"{fig[0]:g}{'m²' if fig[1] == 'm2' else fig[1]}" if fig else raw


def _record(g: dict, row: dict, code: str, decision: str, by: str, value: str | None = None,
            citation: str | None = None, note: str | None = None) -> None:
    status = row.get("results", {}).get(code, {}).get("status")
    citation = (citation or "").strip() or None
    want = _key_unit(row.get("key"))
    if decision == "accept":
        if status in ("mismatch", "source_needed") and not citation:
            raise ValueError("Accepting a figure that differs from the R-Codes needs a citation of the instrument "
                             "that varies them; otherwise correct it or mark it not applicable.")
        value = _figure_text(row["values"][code], code, row.get("key"))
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
    g["changed_cells"] = [c for c in g.get("changed_cells", []) if c != [row["id"], code]]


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
            "applies_when": _applies(g, code), "validated": validated,
            "validated_by": d["by"] if validated else None, "validated_on": d["on"] if validated else None,
            "source_cell": [row["id"], code], "guide": g["id"]}


def _applies(g: dict, code: str) -> dict | None:
    """Which jobs a published figure applies to: its density code(s), or the zones its column names. None for a
    column named by an instrument (e.g. SLHC, Building Regs), which no job field selects: kept in the guide only."""
    from . import rcodes_ref

    if RCODE_COL_RE.fullmatch(code):
        return {"density_code": rcodes_ref.codes_in(code) if "-R" in code else [code]}
    zones = zones_in((g.get("column_labels") or {}).get(code, "")) or zones_in(code)
    return {"zone": [f"{z}*" for z in zones]} if zones else None


def publish(guide_id: str, by: str) -> Path:
    """Write decided, mappable cells as rules. Cells whose result changed since they were published stay in the
    library as draft (validated False -> REVIEW) until decided again."""
    from . import rcodes_ref
    from .config import PUBLISHED_RULES_DIR

    by = (by or "").strip()
    if not by:
        raise ValueError("Name the reviewer publishing the rules.")
    g = get(guide_id)
    if compares_with_reference(g) and not rcodes_ref.is_verified():
        raise ValueError("Verify the R-Codes reference library before publishing.")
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
            if key in PUBLISH_MAP and d.get("decision") in ("accept", "correct") and parsed \
                    and parsed[1] == _key_unit(key) and _applies(g, code):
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
                       "version": g["id"], "edition": g.get("edition", 1), "published_by": by, "published_on": date.today().isoformat(),
                       "source": f"{g['name']} checked against R-Codes Volume 1; cells decided by named reviewers."},
           "rules": out}
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.replace(path.with_name(path.name + ".bak"))
    path.write_text(json.dumps(lib, indent=1, ensure_ascii=False), encoding="utf-8")
    g.update(published_on=lib["library"]["published_on"], published_by=by)
    save(g)
    return path
