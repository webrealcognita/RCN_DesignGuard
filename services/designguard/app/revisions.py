"""Drawing revisions: closing the current drawing set into history, and comparing two revisions.

The label of the current revision is `doc["revision"]` (A, B, ... Z, AA, ...). Manual measurements carry over to a new
revision because they are job measurements; files and results do not.
"""
import re
from datetime import datetime, timezone

from fastapi import HTTPException

from . import engine

TOL = 0.005
_LABEL = re.compile(r"^[A-Z]{1,3}$")


def next_label(label: str) -> str:
    chars = list(label)
    i = len(chars) - 1
    while i >= 0:
        if chars[i] != "Z":
            chars[i] = chr(ord(chars[i]) + 1)
            return "".join(chars)
        chars[i] = "A"
        i -= 1
    return "A" + "".join(chars)


def current_label(doc: dict) -> str:
    """The stored label; older free-text revision names ("Rev C", "") are not labels, so the history decides."""
    label = doc.get("revision") or ""
    if _LABEL.match(label):
        return label
    history = doc.get("revisions") or []
    return next_label(history[-1]["label"]) if history else "A"


def start(doc: dict, by: str, note: str | None) -> str:
    """Mutator for storage.update: close the current revision and open the next. Returns the new label."""
    if not doc.get("files"):
        raise HTTPException(409, "Add a drawing before starting a new revision.")
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    label = current_label(doc)
    doc.setdefault("revisions", []).append({
        "label": label, "started_at": doc.get("revision_started_at") or doc.get("created"), "closed_at": now,
        "closed_by": by, "note": note or None, "files": doc["files"], "manual": dict(doc.get("manual") or {}),
        "results": doc.get("results"), "issued": doc.pop("issued", None)})
    doc["revision"] = next_label(label)
    doc["revision_started_at"] = now
    doc["files"] = []
    doc["results"] = None
    return doc["revision"]


def _side(p: dict, label: str) -> dict:
    cur = current_label(p)
    if label in ("current", cur):
        return {"label": cur, "files": p.get("files", []), "manual": p.get("manual", {}), "results": p.get("results")}
    rev = next((r for r in p.get("revisions", []) if r["label"] == label), None)
    if rev is None:
        raise HTTPException(404, f"Revision {label} not found")
    return rev


def _measure_rows(a: dict, b: dict) -> list[dict]:
    ra, rb = engine.resolve(a), engine.resolve(b)
    rows = []
    for key, x in ra.items():
        y = rb[key]
        va, vb = x.get("value"), y.get("value")
        if va is None and vb is None:
            continue
        changed = (va is None) != (vb is None) or (va is not None and abs(va - vb) > TOL)
        rows.append({"key": key, "label": x["label"], "unit": x["unit"], "from": va, "to": vb, "changed": changed})
    return rows


def _statuses(results: dict | None) -> dict:
    return {(f["rule_id"], f.get("measure")): f for f in (results or {}).get("findings", [])}


def _finding_rows(a: dict | None, b: dict | None) -> dict:
    fa, fb = _statuses(a), _statuses(b)
    out = {"new": [], "resolved": [], "changed": [], "unchanged": []}
    for rid, measure in sorted(set(fa) | set(fb), key=lambda k: (k[0], k[1] or "")):
        sa_, sb_ = (fa.get((rid, measure)) or {}).get("status"), (fb.get((rid, measure)) or {}).get("status")
        flagged_a, flagged_b = sa_ not in (None, "PASS"), sb_ not in (None, "PASS")
        row = {"rule_id": rid, "measure": measure, "title": (fb.get((rid, measure)) or fa.get((rid, measure)))["title"],
               "from_status": sa_, "to_status": sb_}
        if flagged_b and not flagged_a:
            out["new"].append(row)
        elif flagged_a and not flagged_b:
            out["resolved"].append(row)
        elif flagged_a and flagged_b:
            out["changed" if sa_ != sb_ else "unchanged"].append(row)
    return out


def compare(p: dict, frm: str, to: str) -> dict:
    a, b = _side(p, frm), _side(p, to)
    missing = [s["label"] for s in (a, b) if not s.get("results")]
    findings = ({"new": [], "resolved": [], "changed": [], "unchanged": []} if missing
                else _finding_rows(a["results"], b["results"]))
    return {"from": frm, "to": to, "missing_results": missing, "measures": _measure_rows(a, b), "findings": findings}
