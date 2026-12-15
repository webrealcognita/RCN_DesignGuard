"""Guide accuracy: how well DesignGuard read and checked each compliance guide, scored against the reviewer's own work.

No separate answer key: the reviewer's normal steps are the answer key.
  Reading  - DesignGuard's first reading of the guide (`first_read`, kept at upload and at each new edition) against
             the rows the reviewer confirmed. A value the reviewer changed was misread; a row the reviewer removed
             was read as a figure row but was not one. Rows DesignGuard missed altogether cannot be seen here; tables
             it could not read are counted instead.
  Checking - WA only (the only state with a reference): DesignGuard's result for each figure against the reviewer's
             decision. "Matches R-Codes" on a figure the reviewer then corrected is a false match, the critical error.
"""
from datetime import datetime

from . import guides

# Result statuses where DesignGuard made a call (matches / differs); the rest leave the figure to the reviewer.
_DIFFERS = ("mismatch", "source_needed")


def snapshot(rows: list[dict], edition: int = 1) -> dict:
    """What DesignGuard read, before any reviewer edits."""
    keep = ("id", "item", "sub", "key", "values")
    return {"edition": edition, "on": datetime.now().isoformat(timespec="seconds"),
            "rows": [{k: r.get(k) for k in keep} for r in rows]}


def ensure_first_read(g: dict) -> bool:
    """A confirmed first-edition guide uploaded before readings were kept: read its stored PDF again with today's
    reader. Row ids come from reading order, and confirming rows never adds or renumbers them, so they still pair."""
    if g.get("first_read") or not g.get("rows_confirmed_by") or g.get("edition", 1) != 1:
        return False
    pdf = guides.pdf_path(g["id"])
    if not pdf.exists():
        return False
    try:
        g["first_read"] = snapshot(guides.extract(pdf)["rows"]) | {"reread": True}
    except Exception:
        return False
    return True


def _norm(v) -> str:
    return guides._norm(v if isinstance(v, str) else None)


def _reading(g: dict) -> dict | None:
    first = g.get("first_read")
    if not first or not g.get("rows_confirmed_by"):
        return None
    confirmed = {r["id"]: r for r in g["rows"]}
    cells = correct = 0
    misread, removed, relinked = [], [], []
    for fr in first["rows"]:
        row = confirmed.get(fr["id"])
        if row is None:
            removed.append({"row_id": fr["id"], "item": fr.get("item"), "sub": fr.get("sub")})
            continue
        if fr.get("key") != row.get("key"):
            relinked.append({"row_id": fr["id"], "item": row.get("item"), "sub": row.get("sub"),
                             "read": fr.get("key"), "confirmed": row.get("key")})
        for code in sorted(set(fr.get("values") or {}) | set(row.get("values") or {})):
            read, final = (fr.get("values") or {}).get(code), (row.get("values") or {}).get(code)
            if not _norm(read) and not _norm(final):
                continue
            cells += 1
            if _norm(read) == _norm(final):
                correct += 1
            else:
                misread.append({"row_id": fr["id"], "item": row.get("item"), "sub": row.get("sub"), "code": code,
                                "read": read, "confirmed": final})
    return {"cells": cells, "correct": correct, "misread": misread, "rows_read": len(first["rows"]),
            "rows_removed": removed, "figures_relinked": relinked, "tables_not_read": len(g.get("tables_not_read") or []),
            "reread": bool(first.get("reread")), "edition": first.get("edition", 1)}


def _outcome(res: dict, dec: dict) -> str | None:
    """The check's result for one decided figure, judged by the reviewer's decision."""
    decision = dec.get("decision")
    if not decision or decision == "not_applicable":
        return None
    status = res.get("status")
    if status == "match":
        if decision == "accept":
            return "agreed"
        got = guides.parse_value(dec.get("value"))
        return "agreed" if got and res.get("rcodes") is not None and got[0] == res["rcodes"] else "false_match"
    if status in _DIFFERS:
        return "caught" if decision == "correct" else "variation"
    return "no_call"


def _checking(g: dict) -> dict | None:
    if not guides.compares_with_reference(g) or not g.get("rows_confirmed_by"):
        return None
    counts = {"agreed": 0, "false_match": 0, "caught": 0, "variation": 0, "no_call": 0, "undecided": 0}
    false_matches = []
    for row in g["rows"]:
        for code, res in (row.get("results") or {}).items():
            dec = (row.get("review") or {}).get(code) or {}
            if not dec.get("decision"):
                counts["undecided"] += 1
                continue
            out = _outcome(res, dec)
            if out is None:
                continue
            counts[out] += 1
            if out == "false_match":
                false_matches.append({"row_id": row["id"], "item": row.get("item"), "sub": row.get("sub"),
                                      "code": code, "guide": res.get("guide"), "rcodes": res.get("rcodes"),
                                      "unit": res.get("unit"), "corrected": dec.get("value"), "by": dec.get("by")})
    return counts | {"false_matches": false_matches}


def score(g: dict) -> dict:
    head = {k: g.get(k) for k in ("id", "name", "authority", "state", "rows_confirmed_by", "rows_confirmed_on")}
    return head | {"reading": _reading(g), "checking": _checking(g)}


def _brief(s: dict) -> dict:
    """A guide's score without its lists, for the overview."""
    rd, ck = s["reading"], s["checking"]
    return {k: v for k, v in s.items() if k not in ("reading", "checking")} | {
        "reading": rd and {k: (len(v) if isinstance(v, list) else v) for k, v in rd.items()},
        "checking": ck and {k: v for k, v in ck.items() if k != "false_matches"},
        "confirmed": bool(s.get("rows_confirmed_by"))}


def guide(guide_id: str) -> dict:
    g = guides.get(guide_id)
    if ensure_first_read(g):
        guides.save(g)
    return score(g)


def overview() -> dict:
    """Every guide's score plus totals per state and overall."""
    out, states = [], {}
    for s in guides.list_all():
        b = _brief(guide(s["id"]))
        out.append(b)
        t = states.setdefault(b["state"] or "", {"guides": 0, "confirmed": 0, "scored": 0, "cells": 0, "correct": 0,
                                                  "false_match": 0, "caught": 0, "decided": 0})
        t["guides"] += 1
        t["confirmed"] += b["confirmed"]
        if b["reading"]:
            t["scored"] += 1
            t["cells"] += b["reading"]["cells"]
            t["correct"] += b["reading"]["correct"]
        if b["checking"]:
            ck = b["checking"]
            t["false_match"] += ck["false_match"]
            t["caught"] += ck["caught"]
            t["decided"] += sum(ck[k] for k in ("agreed", "false_match", "caught", "variation"))
    total = {k: sum(t[k] for t in states.values()) for k in
             ("guides", "confirmed", "scored", "cells", "correct", "false_match", "caught", "decided")}
    return {"guides": out, "states": states, "total": total}
