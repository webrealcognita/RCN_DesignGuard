"""What a compliance guide asks for beyond the R-Codes: the cells the R-Codes reference can't settle, grouped by the
local document (council scheme or policy, estate guideline, lot plan) each row cites, with that document's entry in
the source register. Evidence for the reviewer only; nothing here decides a cell."""
import json
import re

from .config import SOURCE_CITATIONS_FILE as CITATIONS_FILE

SETTLED = {"match"}   # a figure the R-Codes reference agrees with needs no local document
_RCODES_RE = re.compile(r"R-?\s?Codes|^(Part\s+[A-C]|Sec(tion)?|Table|Vol(ume)?)\b", re.I)
_LOT_SPECIFIC_RE = re.compile(r"\bLDPs?\b|Local Development Plans?|Structure Plans?|Contract of Sale|Annexure", re.I)
_SPLIT_RE = re.compile(r"\s*[/;]\s*")
_CLAUSE_ONLY_RE = re.compile(r"^[\d.\s&,]+$")   # "5.3.5": the tail of an R-Codes section list
_SOURCE_FIELDS = ("id", "title", "issuer", "edition", "status", "checked_on", "checked_by", "url")


def citations(reference: str | None) -> list[str]:
    """The parts of a row's reference that name local documents: "WA R-Codes Vol 1 / TPS 4 Clause 4.2 & PLN 3.1" ->
    ["TPS 4 Clause 4.2 & PLN 3.1"] (R-Codes parts and bare clause numbers are left out)."""
    parts = [p.strip(" .,") for p in _SPLIT_RE.split(re.sub(r"\s+", " ", reference or ""))]
    return [p for p in parts if p and not _RCODES_RE.search(p) and not _CLAUSE_ONLY_RE.match(p)]


def _catalogue() -> list[dict]:
    return json.loads(CITATIONS_FILE.read_text(encoding="utf-8")) if CITATIONS_FILE.exists() else []


def sources_for(cited: str, guide: dict, catalogue: list[dict]) -> list[str]:
    """Register ids the citation names, as far as the catalogue knows them for this guide's council or estate."""
    scope = f"{guide.get('name', '')} {guide.get('authority_slug', '')}".lower()
    return list(dict.fromkeys(c["source_id"] for c in catalogue
                              if c["guide"].lower() in scope and re.search(c["match"], cited, re.I)))


def local_documents(guide: dict, register: dict[str, dict]) -> dict:
    """{documents: [{cited_as, source_id, source, lot_specific, cells}], uncited: [cells], tables_not_read}.
    A cell is every row/code result other than a match; it is listed under each document its row cites, or under
    `uncited` when the row cites none (only the R-Codes, or nothing)."""
    catalogue, docs, uncited = _catalogue(), {}, []
    for row in guide.get("rows", []):
        cells = [{"row_id": row["id"], "item": row.get("item", ""), "sub": row.get("sub", ""), "code": code,
                  "status": res["status"], "value": row["values"].get(code)}
                 for code, res in row.get("results", {}).items() if res["status"] not in SETTLED]
        if not cells:
            continue
        cited = citations(row.get("reference"))
        if not cited:
            uncited += cells
            continue
        for c in cited:
            for sid in sources_for(c, guide, catalogue) or [None]:
                doc = docs.setdefault(sid or c.lower(), {"cited_as": [], "source_id": sid,
                                                         "source": _public(register.get(sid)) if sid else None,
                                                         "lot_specific": not sid and bool(_LOT_SPECIFIC_RE.search(c)),
                                                         "cells": []})
                if c not in doc["cited_as"]:
                    doc["cited_as"].append(c)
                doc["cells"] += [x for x in cells if x not in doc["cells"]]
    ordered = sorted(docs.values(), key=lambda d: (d["source_id"] is None, d["lot_specific"], -len(d["cells"])))
    return {"documents": ordered, "uncited": uncited, "tables_not_read": guide.get("tables_not_read", [])}


def _public(source: dict | None) -> dict | None:
    return {k: source.get(k) for k in _SOURCE_FIELDS} if source else None
