"""Gate 2 accuracy runs: the fictional test set and the demo drawings, scored against the current effective rules.

A false pass (expected FAIL/REVIEW/VERIFY, engine said PASS) or a missed rule or an unreadable drawing means the gate
is NOT MET. A run never changes rules or projects; it only stores its result.
"""
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import sqlalchemy as sa

from . import engine, extraction, rules
from .config import SAMPLES_DIR
from .db import accuracy_runs as t, get_engine

CASES_PATH = SAMPLES_DIR / "test_cases.json"
DEMO_PATH = SAMPLES_DIR / "demo" / "expected.json"
SEVERITY = {"FAIL": 0, "VERIFY": 1, "REVIEW": 2, "PASS": 3}
VERDICTS = ("match", "false_pass", "missed", "false_alarm", "downgraded")


def classify(expected: str, actual: str | None) -> str:
    """Other differences between two flagged statuses (e.g. REVIEW expected, FAIL got) still read as a match: the issue was flagged."""
    if actual is None:
        return "missed"
    if actual == expected:
        return "match"
    if expected != "PASS" and actual == "PASS":
        return "false_pass"
    if expected == "PASS":
        return "false_alarm"
    if expected == "FAIL" and actual in ("REVIEW", "VERIFY"):
        return "downgraded"
    return "match"


def fingerprint() -> str:
    # A stale rule is evaluated as a draft, so it changes the fingerprint (unchanged when nothing is stale).
    key = sorted((r["library_id"], r["id"], r.get("rule_version"), *(("stale",) if r.get("stale") else ()))
                 for r in rules.load_all())
    return hashlib.sha256(json.dumps(key, default=str).encode()).hexdigest()


def _statuses(results: dict) -> dict:
    """One status per rule id; a repeated id (SYS-CONFLICT per measure) keeps the most severe, so nothing flagged is masked."""
    out: dict = {}
    for f in results["findings"]:
        cur = out.get(f["rule_id"])
        if cur is None or SEVERITY.get(f["status"], 9) < SEVERITY.get(cur, 9):
            out[f["rule_id"]] = f["status"]
    return out


def _checks(case: dict, results: dict) -> list[dict]:
    got = _statuses(results)
    out = [{"rule_id": rid, "expected": exp, "actual": got.get(rid), "verdict": classify(exp, got.get(rid))}
           for rid, exp in case["expect"].items()]
    if case.get("expect_no_fail"):
        out += [{"rule_id": rid, "expected": "not FAIL", "actual": "FAIL", "verdict": "false_alarm"}
                for rid, st in got.items() if st == "FAIL" and rid not in case["expect"]]
    return out


def _project(case: dict, files: list, manual: dict) -> dict:
    return {"id": "gate", "files": files, "manual": manual, **case["project"]}


def _run_case(case: dict, kind: str, demo_dir: Path) -> dict:
    row = {"name": case["name"], "kind": kind, "checks": [], "error": None}
    try:
        if kind == "manual":
            results = engine.assess(_project(case, [], case.get("manual", {})), {})
        else:
            name = case["pdf"]
            ex = extraction.extract(demo_dir / name)
            results = engine.assess(_project(case, [{"name": name, "measures": ex["measures"]}], {}),
                                    {name: ex["page_text"]})
        row["checks"] = _checks(case, results)
    except Exception as e:  # one unreadable drawing must not stop the run
        row["error"] = f"{type(e).__name__}: {e}"[:300]
    return row


def _summary(cases: list[dict]) -> dict:
    checks = [c for case in cases for c in case["checks"]]
    n = lambda v: sum(1 for c in checks if c["verdict"] == v)
    errors = sum(1 for c in cases if c["error"])
    flagged = [c for c in checks if c["expected"] in ("FAIL", "REVIEW", "VERIFY")]
    caught = sum(1 for c in flagged if c["actual"] not in (None, "PASS"))
    s = {"cases": len(cases), "checks": len(checks), "matches": n("match"), "false_passes": n("false_pass"),
         "missed": n("missed"), "false_alarms": n("false_alarm"), "downgraded": n("downgraded"), "errors": errors,
         "catch_rate": round(caught / len(flagged), 4) if flagged else None}
    s["gate_met"] = s["false_passes"] == 0 and s["missed"] == 0 and errors == 0
    return s


def run(by: str, cases_path: Path | None = None, demo_path: Path | None = None) -> dict:
    cases_path, demo_path = cases_path or CASES_PATH, demo_path or DEMO_PATH
    manual = json.loads(cases_path.read_text(encoding="utf-8"))
    demo = json.loads(demo_path.read_text(encoding="utf-8"))
    cases = [_run_case(c, "manual", demo_path.parent) for c in manual]
    cases += [_run_case(c, "drawing", demo_path.parent) for c in demo]
    rec = {"run_at": datetime.now(timezone.utc), "run_by": by, "rules_fingerprint": fingerprint(),
           "summary": _summary(cases), "cases": cases}
    with get_engine().begin() as conn:
        rec["id"] = conn.execute(sa.insert(t).values(**rec).returning(t.c.id)).scalar_one()
    return _public(rec)


def _public(row: dict) -> dict:
    return {"id": row["id"], "run_at": row["run_at"].isoformat(), "run_by": row["run_by"],
            "rules_fingerprint": row["rules_fingerprint"], "summary": row["summary"], "cases": row["cases"]}


def list_runs(limit: int = 20) -> list[dict]:
    with get_engine().connect() as conn:
        rows = conn.execute(sa.select(t).order_by(t.c.id.desc()).limit(limit)).all()
    return [{k: v for k, v in _public(dict(r._mapping)).items() if k != "cases"} for r in rows]


def get_run(run_id: int) -> dict | None:
    with get_engine().connect() as conn:
        row = conn.execute(sa.select(t).where(t.c.id == run_id)).first()
    return _public(dict(row._mapping)) if row else None
