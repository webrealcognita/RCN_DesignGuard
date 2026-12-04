"""Accuracy test: score DesignGuard against a human answer key (docs/DesignGuard_answer_key_template.xlsx).

Two independent scores:
  1. Reading   - did extraction find the same value the reviewer measured by hand?
  2. Rules     - did the engine reach the same result the reviewer did (Met / Breached / Can't tell)?
A missed breach (reviewer: Breached, DesignGuard: PASS) is the critical error and is reported first.
"""
import re
from datetime import datetime
from pathlib import Path

from openpyxl import load_workbook

from . import engine, extraction, rules
from .measures import MEASURES

NOT_ON_DRAWING = "not on drawing"
# Reviewer result -> DesignGuard statuses that count as agreement
AGREES = {"met": {"PASS"}, "breached": {"FAIL", "REVIEW"}, "can't tell": {"VERIFY"}}


def _close(got: float, expected: float) -> bool:
    return abs(got - expected) <= max(0.01, 0.005 * abs(expected))


def _table(ws, header_row: int = 1, first_data: int = 2, keys_row: int | None = None) -> list[dict]:
    """Rows as dicts keyed by header (or by the system key row when given). EXAMPLE rows are skipped."""
    names = [c.value for c in ws[keys_row or header_row]]
    out = []
    for row in ws.iter_rows(min_row=first_data, values_only=True):
        rec = {n: v for n, v in zip(names, row) if n}
        jid = str(rec.get("Job ID") or rec.get("job_id") or "").strip()
        if jid and not jid.upper().startswith("EXAMPLE"):
            rec["_job"] = jid
            out.append(rec)
    return out


def _library_id(kind: str, state: str, text) -> str:
    """Match a free-text council/estate/client name to a configured library id ('' if none)."""
    if not text:
        return ""
    cat = rules.catalog()
    libs = cat["clients"] if kind == "clients" else cat[kind].get(state, [])
    t = str(text).strip().lower()
    for lib in libs:
        if t in (lib["id"].lower(), lib["name"].lower()) or t in lib["name"].lower():
            return lib["id"]
    return ""


def _project(job: dict) -> tuple[dict, list[str]]:
    state = str(job.get("State") or "").strip().upper()
    notes, p = [], {"id": job["_job"], "state": state, "zone": str(job.get("Zone") or "").strip(),
                    "overlays": [o.strip().upper() for o in re.split(r"[,;/ ]+", str(job.get("Overlays (e.g. BMO, LSIO)") or "")) if o.strip()],
                    "manual": {}, "files": []}
    for field, kind, col in (("council", "councils", "Council"), ("estate", "estates", "Estate"), ("client", "clients", "Client / builder")):
        p[field] = _library_id(kind, state, job.get(col))
        if job.get(col) and not p[field]:
            notes.append(f"{col} '{job.get(col)}' has no rule library; only other layers applied")
    return p, notes


def score(answer_key: Path, drawings_dir: Path) -> dict:
    wb = load_workbook(answer_key, data_only=True)
    jobs = {j["_job"]: j for j in _table(wb["Jobs"])}
    values = {v["_job"]: v for v in _table(wb["Values"], first_data=3, keys_row=2)}
    expected_rules = _table(wb["Rule results"])
    reading, rule_rows, job_notes = [], [], {}

    for jid, job in jobs.items():
        p, notes = _project(job)
        texts = {}
        for name in [n.strip() for n in re.split(r"[;,\n]+", str(job.get("Drawing file name(s)") or "")) if n.strip()]:
            path = drawings_dir / name
            if not path.exists():
                notes.append(f"drawing not found: {name}")
                continue
            ex = extraction.extract(path)
            p["files"].append({"name": name, "measures": ex["measures"]})
            texts[name] = ex["page_text"]
        job_notes[jid] = notes
        if not p["files"]:
            continue
        M, result = engine.resolve(p), engine.assess(p, texts)

        for key, m in MEASURES.items():
            exp, where = values.get(jid, {}).get(key), str(values.get(jid, {}).get(f"{key}__location") or "")
            got = M[key]["value"]
            if exp in (None, "") and NOT_ON_DRAWING not in where.lower():
                continue  # reviewer left it blank: not scored
            if exp in (None, ""):
                verdict = "correctly absent" if got is None else "found but not on drawing"
            elif got is None:
                verdict = "conflict" if M[key].get("reason") == "conflict" else "missed"
            else:
                verdict = "correct" if _close(float(got), float(exp)) else "wrong value"
            reading.append({"job": jid, "measure": m["label"], "unit": m["unit"], "expected": exp, "designguard": got,
                            "where_reviewer": where, "verdict": verdict})

        found = {f["rule_id"]: f["status"] for f in result["findings"]}
        for r in (e for e in expected_rules if e["_job"] == jid):
            want = str(r.get("Result") or "").strip().lower()
            rid = str(next((v for k, v in r.items() if str(k).startswith("DesignGuard rule ID")), "") or "").strip()
            got = found.get(rid) if rid else None
            if not rid or got is None:
                verdict = "not matched"
            elif got in AGREES.get(want, set()):
                verdict = "agree"
            elif want == "breached" and got == "PASS":
                verdict = "MISSED BREACH"
            elif want == "met" and got in ("FAIL", "REVIEW"):
                verdict = "false alarm"
            elif got == "VERIFY":
                verdict = "needs evidence"
            else:
                verdict = "disagree"
            rule_rows.append({"job": jid, "requirement": r.get("Requirement (plain words)"), "rule_id": rid or "-",
                              "reviewer": r.get("Result"), "designguard": got or "-", "verdict": verdict})
    return {"reading": reading, "rules": rule_rows, "notes": job_notes, "jobs": len(jobs)}


def _pct(n: int, d: int) -> str:
    return f"{n}/{d} ({100 * n / d:.0f}%)" if d else "n/a"


def summary(res: dict) -> str:
    rd, rr = res["reading"], res["rules"]
    count = lambda rows, v: sum(1 for r in rows if r["verdict"] == v)  # noqa: E731
    scored_reading = [r for r in rd if r["verdict"] != "correctly absent"]
    matched = [r for r in rr if r["verdict"] != "not matched"]
    breaches = [r for r in matched if str(r["reviewer"]).strip().lower() == "breached"]
    lines = [
        f"# DesignGuard accuracy report ({datetime.now():%Y-%m-%d %H:%M})", "",
        f"Jobs in answer key: {res['jobs']}", "",
        "## Rules (most important first)",
        f"- **Missed breaches** (reviewer: Breached, DesignGuard: PASS): **{count(rr, 'MISSED BREACH')}**",
        f"- Breaches caught: {_pct(sum(1 for r in breaches if r['verdict'] == 'agree'), len(breaches))}",
        f"- False alarms (reviewer: Met, DesignGuard: FAIL/REVIEW): {count(rr, 'false alarm')}",
        f"- Needs evidence (DesignGuard: VERIFY): {count(rr, 'needs evidence')}",
        f"- Overall agreement: {_pct(count(rr, 'agree'), len(matched))}",
        f"- Rows without a DesignGuard rule ID or finding (not scored): {count(rr, 'not matched')}", "",
        "## Reading the drawings",
        f"- Values read correctly: {_pct(count(rd, 'correct'), len(scored_reading))}",
        f"- Wrong value: {count(rd, 'wrong value')} · Missed: {count(rd, 'missed')} · Conflicting on drawing: {count(rd, 'conflict')}",
        f"- Found but reviewer says not on drawing: {count(rd, 'found but not on drawing')}",
        f"- Correctly reported as absent: {count(rd, 'correctly absent')}", "",
    ]
    notes = [f"- {j}: {n}" for j, ns in res["notes"].items() for n in ns]
    if notes:
        lines += ["## Notes", *notes, ""]
    lines += ["Results are only as reliable as the rule libraries loaded. Fictional/training libraries do not reflect real requirements."]
    return "\n".join(lines)
