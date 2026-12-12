"""AI accuracy check on the synthetic test set (fictional).

The set (`accuracy/`, made by scripts/make_accuracy_set.py) is a few fictional client markups with red redlines and
the drafter's revised sheets; `accuracy/expected.json` is the answer key. A run sends every markup page to the
gateway's read-redlines job and every expected change to check-change (original page vs revised page), then scores:

- A redline is *captured* when one AI item on its page has every keyword in its description (case, spaces, "mm" and
  punctuation ignored). Otherwise it is *flagged* when an item on the page asks a person to look: confidence below
  0.6 while capturing nothing else, or text calling a mark unclear, illegible or conflicting. Otherwise it is a
  *silent miss*. Flagged counts as handled only for the unclear, conflict and illegible kinds.
- A change check is a *false pass* when the AI says PASS on a missed or wrong change and *caught* when it says
  anything else on one; FAIL on a done change is a *false alarm*, REVIEW on a done change *unsure*.
- The gate is met when a finished run has no silent miss, no false pass and no failed step.

Gateway calls use module "quality_gate.accuracy", job_ref "ACCURACY" and consent scope EXTERNAL: the files are
synthetic, never client data (the gateway's spend cap still applies). A run is a background job on the single AI
worker (ai_worker): one gateway call per step outside any transaction, each result written with the run row locked
and dropped when the run was stopped meanwhile. Between steps it gives way to waiting round AI work and resumes where
it was. The measures are about the AI only: a run never touches a round.
"""
import json
import logging
import re
import time
from collections import Counter

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert

from . import ai, ai_client, config, db, rounds
from .rounds import Conflict, NotFound

LABEL = "Synthetic test set (fictional)"
SET_DIR = config.BASE_DIR / "accuracy"
MODULE, JOB_REF, SCOPE = "quality_gate.accuracy", "ACCURACY", "EXTERNAL"
KEY_PREFIX = "qg-accuracy/"
LOW_CONFIDENCE = 0.6
AMBIGUOUS = ("unclear", "conflict", "illegible")
RESULTS = ("PASS", "FAIL", "REVIEW")
STEP_ERRORS = (400, 502)   # this page could not be read, or the model failed or answered badly: only this step fails
RUNNING, DONE, FAILED, STOPPED = "RUNNING", "DONE", "FAILED", "STOPPED"
HISTORY = 10
_START_LOCK = 0x51474143   # advisory lock id: one start at a time

ALREADY = "An accuracy check is already running."
NOT_RUNNING = "This accuracy run is not running."
NOT_FOUND = "Accuracy run not found."
NO_SET = "The synthetic test set is missing. Run scripts/make_accuracy_set.py."

RU, RE = db.accuracy_runs, db.accuracy_results
log = logging.getLogger(__name__)


# ------------------------------------------------------------------ scoring (pure)

_THOUSANDS = re.compile(r"(?<=\d),(?=\d{3}(?!\d))")
_ID_DASH = re.compile(r"(?<=[a-z])-(?=\d)")
_MM = re.compile(r"(?<=\d)\s*mm\b|\bmm\b")
_NON_WORD = re.compile(r"[^a-z0-9]+")
_FLAG_WORDS = re.compile(r"\b(unclear|illegible|unreadable|ambiguous|conflict\w*|contradict\w*|clarif\w*)\b")


def normalise(text) -> str:
    """Lower case, '1,500' -> '1500', 'W-01' -> 'w01', no 'mm', punctuation as spaces, single spaces."""
    t = _MM.sub(" ", _ID_DASH.sub("", _THOUSANDS.sub("", str(text or "").lower())))
    return " ".join(_NON_WORD.sub(" ", t).split())


def _captures(description, keywords: list[str]) -> bool:
    words = [normalise(k) for k in keywords]
    text = f" {normalise(description)} "
    return bool(words) and all(w and f" {w} " in text for w in words)


def _low(item: dict) -> bool:
    conf = item.get("confidence")
    return isinstance(conf, (int, float)) and not isinstance(conf, bool) and conf < LOW_CONFIDENCE


def _names_a_problem(item: dict) -> bool:
    return bool(_FLAG_WORDS.search(normalise(f"{item.get('description')} {item.get('evidence')}")))


def _names_keyword(item: dict, keywords: list[str]) -> bool:
    text = " " + normalise(" ".join(str(item.get(k) or "") for k in ("description", "evidence"))) + " "
    return any(w and f" {w} " in text for w in map(normalise, keywords))


def _covers(item: dict, redline: dict) -> bool:
    """A flag item covers a redline when it names one of its keywords (its element id, say). Marks the answer key
    calls unclear or illegible may have unreadable keywords, so any flag on the page covers those."""
    return redline["kind"] in ("unclear", "illegible") or _names_keyword(item, redline["keywords"])


def score_page(redlines: list[dict], items: list[dict]) -> dict:
    """One markup page: each expected redline's `outcome` (captured | flagged | silent_miss) and `found_as` (the item
    that captured or flagged it), and each AI item's `role` (captured | flag | other)."""
    caught: dict[int, int] = {}
    for n, r in enumerate(redlines):
        hit = next((i for i, it in enumerate(items) if _captures(it.get("description"), r["keywords"])), None)
        if hit is not None:
            caught[n] = hit
    used = set(caught.values())
    flags = [i for i, it in enumerate(items) if _names_a_problem(it) or (i not in used and _low(it))]
    lines = []
    for n, r in enumerate(redlines):
        if n in caught:
            outcome, found = "captured", items[caught[n]]["description"]
        elif (cover := next((i for i in flags if _covers(items[i], r)), None)) is not None:
            outcome, found = "flagged", items[cover]["description"]
        else:
            outcome, found = "silent_miss", None
        lines.append({**r, "outcome": outcome, "found_as": found})
    roles = ["captured" if i in used else "flag" if i in flags else "other" for i in range(len(items))]
    return {"redlines": lines, "items": [{**it, "role": role} for it, role in zip(items, roles)]}


def change_verdict(revised: str, result: str | None) -> str:
    """confirmed | false_alarm | unsure for a done change; false_pass | caught for a missed or wrong one."""
    if revised == "done":
        return {"PASS": "confirmed", "FAIL": "false_alarm"}.get(result or "", "unsure")
    return "false_pass" if result == "PASS" else "caught"


def _rate(n: int, d: int) -> float | None:
    return round(n / d, 4) if d > 0 else None


def _avg(xs: list[float]) -> float | None:
    return round(sum(xs) / len(xs), 1) if xs else None


def summarise(details: list[dict], status: str) -> dict:
    """The run's measures from its step results. Rates are None when there is nothing to divide by."""
    lines = [r for d in details if d["kind"] == "read" for r in d["redlines"]]
    checks = [d for d in details if d["kind"] == "check"]
    seen = Counter(r["outcome"] for r in lines)
    verdicts = Counter(d["verdict"] for d in checks)
    handled = seen["captured"] + sum(1 for r in lines if r["outcome"] == "flagged" and r["kind"] in AMBIGUOUS)
    to_catch = verdicts["caught"] + verdicts["false_pass"]
    errors = sum(1 for d in details if d.get("error"))
    secs = {k: [d["seconds"] for d in details if d["kind"] == k and d.get("seconds") is not None]
            for k in ("read", "check")}
    complete = status == DONE
    return {
        "redlines": len(lines), "captured": seen["captured"], "flagged": seen["flagged"],
        "silent_misses": seen["silent_miss"], "handled": handled,
        "capture_rate": _rate(handled, len(lines) - seen["error"]),
        "changes": len(checks), "to_catch": to_catch, "caught": verdicts["caught"],
        "false_passes": verdicts["false_pass"], "false_alarms": verdicts["false_alarm"], "unsure": verdicts["unsure"],
        "confirmed": verdicts["confirmed"], "catch_rate": _rate(verdicts["caught"], to_catch),
        "errors": errors, "steps": len(details),
        "read_seconds": _avg(secs["read"]), "check_seconds": _avg(secs["check"]),
        "wall_seconds": round(sum(secs["read"] + secs["check"]), 1),
        "complete": complete,
        "gate_met": complete and errors == 0 and seen["silent_miss"] == 0 and verdicts["false_pass"] == 0,
    }


# ------------------------------------------------------------------ the answer key and the steps

def answer_key() -> dict:
    try:
        key = json.loads((SET_DIR / "expected.json").read_text(encoding="utf-8"))
        if not isinstance(key["cases"], list):
            raise TypeError
    except (OSError, ValueError, KeyError, TypeError):
        raise Conflict(NO_SET) from None
    return key


def _steps(key: dict) -> list[dict]:
    """Every step of a run in order: case by case, each markup page read, then each expected change checked."""
    steps = []
    for case in key["cases"]:
        steps += [{"case": case, "step": f"read:{p}", "page": p} for p in range(1, case["pages"] + 1)]
        lines = {r["id"]: r for r in case["redlines"]}
        steps += [{"case": case, "step": f"check:{ch['redline_id']}", "change": ch, "redline": lines[ch["redline_id"]]}
                  for ch in case["changes"]]
    return [s | {"seq": n} for n, s in enumerate(steps, start=1)]


def _base() -> dict:
    return {"module": MODULE, "job_ref": JOB_REF, "consent_scope": SCOPE}


def _filename(case: dict, which: str) -> str:
    """'markup_C05.pdf': the case's folder name says what it tests, so it never reaches the model."""
    return f"{which}_{case['id'].split('-')[0].upper()}.pdf"


def _ref(case: dict, which: str, page: int) -> dict:
    return {"file_key": KEY_PREFIX + case[which], "filename": _filename(case, which), "page": page}


# ------------------------------------------------------------------ starting, stopping, restart

def start(conn, user: dict | None) -> str:
    """POST accuracy/runs: a RUNNING run, handed to the worker after commit (main._tx). 409 while one is running or
    when AI is not ready."""
    total = len(_steps(answer_key()))
    conn.execute(sa.select(sa.func.pg_advisory_xact_lock(_START_LOCK)))
    if conn.execute(sa.select(RU.c.id).where(RU.c.status == RUNNING).limit(1)).first():
        raise Conflict(ALREADY)
    status = ai_client.status()
    if not status.get("ready"):
        raise Conflict(status.get("reason") or ai.NOT_READY)
    uid, name = rounds._who(user)
    run_id = rounds._new_id()
    conn.execute(RU.insert().values(id=run_id, status=RUNNING, total=total, done=0, provider=status.get("provider"),
                                    model=status.get("model"), started_by=name, started_by_id=uid,
                                    started_at=rounds._now()))
    conn.info.setdefault("accuracy_submit", []).append(run_id)
    return run_id


def _lock(conn, run_id: str) -> dict | None:
    row = conn.execute(sa.select(RU).where(RU.c.id == run_id).with_for_update()).mappings().first()
    return dict(row) if row else None


def _finish(conn, run_id: str, status: str, error: str | None) -> None:
    totals = summarise([d for _, d in _rows(conn, run_id)], status)
    conn.execute(RU.update().where(RU.c.id == run_id).values(status=status, error=error, totals=totals,
                                                             ended_at=rounds._now()))


def stop(conn, user: dict | None, run_id: str) -> None:
    """Stop a running run. The worker drops a result that arrives after this."""
    run = _lock(conn, run_id)
    if run is None:
        raise NotFound(NOT_FOUND)
    if run["status"] != RUNNING:
        raise Conflict(NOT_RUNNING)
    _finish(conn, run_id, STOPPED, f"Stopped by {rounds._who(user)[1]}.")


def recover(conn) -> int:
    """Engine start-up: runs left RUNNING by a stopped engine end FAILED with the usual restart message."""
    ids = conn.execute(sa.select(RU.c.id).where(RU.c.status == RUNNING).with_for_update()).scalars().all()
    for run_id in ids:
        _finish(conn, run_id, FAILED, ai.RESTARTED)
    return len(ids)


# ------------------------------------------------------------------ the worker body

def execute(run_id: str, should_yield=None) -> bool:
    """Run the run's remaining steps. Returns True when it stopped early because `should_yield()` said other AI work
    is waiting (the worker queues it again); never raises: a refusal or any other error ends the run FAILED."""
    try:
        return _execute(run_id, should_yield)
    except (ai_client.GatewayError, rounds.Problem) as exc:
        error = str(exc) or "The AI gateway refused the request."
    except Exception:
        log.exception("Accuracy run %s failed unexpectedly", run_id)
        error = ai.UNEXPECTED
    try:
        _end(run_id, FAILED, error)
    except Exception:
        log.exception("Accuracy run %s: the failure could not be recorded", run_id)
    return False


def _execute(run_id: str, should_yield) -> bool:
    with db.get_engine().begin() as conn:
        run = conn.execute(sa.select(RU).where(RU.c.id == run_id)).mappings().first()
        if run is None or run["status"] != RUNNING:
            return False
        done = {(case_id, step) for case_id, step in
                conn.execute(sa.select(RE.c.case_id, RE.c.step).where(RE.c.run_id == run_id))}
    steps = [s for s in _steps(answer_key()) if (s["case"]["id"], s["step"]) not in done]
    gw = ai_client.gateway()
    if gw is None:
        raise ai_client.GatewayError(ai_client.NOT_CONNECTED)
    actor = {"id": run["started_by_id"], "name": run["started_by"]}
    for n, step in enumerate(steps):
        if n and should_yield and should_yield():
            return True
        if not _is_running(run_id):
            return False
        detail = _run_step(step, gw, actor)   # the gateway call, outside any transaction
        with db.get_engine().begin() as conn:
            run = _lock(conn, run_id)
            if run is None or run["status"] != RUNNING:
                return False   # stopped meanwhile: the late result is dropped
            added = conn.execute(insert(RE).values(
                run_id=run_id, case_id=step["case"]["id"], step=step["step"], seq=step["seq"], detail=detail,
                created_at=rounds._now()).on_conflict_do_nothing()).rowcount
            if added:
                conn.execute(RU.update().where(RU.c.id == run_id).values(done=RU.c.done + 1))
    _end(run_id, DONE)
    return False


def _is_running(run_id: str) -> bool:
    with db.get_engine().begin() as conn:
        return conn.execute(sa.select(RU.c.status).where(RU.c.id == run_id)).scalar() == RUNNING


def _end(run_id: str, status: str, error: str | None = None) -> None:
    with db.get_engine().begin() as conn:
        run = _lock(conn, run_id)
        if run is not None and run["status"] == RUNNING:
            _finish(conn, run_id, status, error)


def _run_step(step: dict, gw, actor: dict) -> dict:
    started = time.monotonic()
    try:
        detail = _read(step, gw, actor) if "page" in step else _check(step, gw, actor)
    except ai_client.GatewayError as exc:
        if exc.status not in STEP_ERRORS:
            raise   # off, not ready, no consent, spend cap, unreachable: every later step would fail the same way
        detail = _failed(step, str(exc) or "The AI gateway refused the request.")
    return {"title": step["case"]["title"], **detail, "seconds": round(time.monotonic() - started, 1)}


def _page_lines(case: dict, page: int) -> list[dict]:
    return [{k: r[k] for k in ("id", "page", "kind", "description", "keywords")}
            for r in case["redlines"] if r["page"] == page]


def _item(i: dict) -> dict:
    conf = i.get("confidence")
    return {"description": str(i["description"]).strip()[:500], "evidence": str(i.get("evidence") or "")[:500],
            "location": str(i.get("location") or "")[:200],
            "confidence": float(conf) if isinstance(conf, (int, float)) and not isinstance(conf, bool) else None}


def _read(step: dict, gw, actor: dict) -> dict:
    case, page = step["case"], step["page"]
    out = gw.read_redlines(_base() | _ref(case, "markup", page), actor)
    items = [_item(i) for i in out.get("items") or []
             if isinstance(i, dict) and str(i.get("description") or "").strip()]
    scored = score_page(_page_lines(case, page), items)
    return {"kind": "read", "page": page, "redlines": scored["redlines"], "items": scored["items"],
            "model": out.get("model"), "error": None}


def _check(step: dict, gw, actor: dict) -> dict:
    case, change, line = step["case"], step["change"], step["redline"]
    page = line["page"]
    out = gw.check_change(_base() | {
        "change": {"description": line["description"], "page": page, "source_file": _filename(case, "markup")},
        "original": _ref(case, "markup", page), "revised": [_ref(case, "revised", page)]}, actor)
    result = out.get("result") if out.get("result") in RESULTS else "REVIEW"
    return {"kind": "check", "redline_id": line["id"], "description": line["description"], "page": page,
            "revised": change["revised"], "ai_result": result, "verdict": change_verdict(change["revised"], result),
            "explanation": str(out.get("explanation") or "")[:1000], "model": out.get("model"), "error": None}


def _failed(step: dict, error: str) -> dict:
    case = step["case"]
    if "page" in step:
        return {"kind": "read", "page": step["page"], "items": [], "error": error,
                "redlines": [r | {"outcome": "error", "found_as": None} for r in _page_lines(case, step["page"])]}
    line = step["redline"]
    return {"kind": "check", "redline_id": line["id"], "description": line["description"], "page": line["page"],
            "revised": step["change"]["revised"], "ai_result": None, "verdict": "error", "explanation": "",
            "error": error}


# ------------------------------------------------------------------ reading runs

def _rows(conn, run_id: str) -> list[tuple[str, dict]]:
    q = sa.select(RE.c.case_id, RE.c.detail).where(RE.c.run_id == run_id).order_by(RE.c.seq)
    return [(case_id, detail) for case_id, detail in conn.execute(q)]


def _out(row: dict, totals: dict) -> dict:
    return {"id": row["id"], "label": LABEL, "status": row["status"], "total": row["total"], "done": row["done"],
            "provider": row["provider"], "model": row["model"], "error": row["error"],
            "started_by": row["started_by"], "started_at": rounds._iso(row["started_at"]),
            "ended_at": rounds._iso(row["ended_at"]), "totals": totals}


def _totals(conn, row: dict) -> dict:
    """Stored when the run ended; worked out from the results so far while it runs."""
    if row["totals"] is not None:
        return row["totals"]
    return summarise([d for _, d in _rows(conn, row["id"])], row["status"])


def list_runs(conn) -> list[dict]:
    """The latest runs, newest first, without their cases."""
    rows = conn.execute(sa.select(RU).order_by(RU.c.started_at.desc()).limit(HISTORY)).mappings().all()
    return [_out(r, _totals(conn, r)) for r in rows]


def detail(conn, run_id: str) -> dict:
    row = conn.execute(sa.select(RU).where(RU.c.id == run_id)).mappings().first()
    if row is None:
        raise NotFound(NOT_FOUND)
    return _out(row, _totals(conn, row)) | {"cases": _cases(_rows(conn, run_id))}


def _cases(rows: list[tuple[str, dict]]) -> list[dict]:
    """Expected vs found per case, in run order."""
    cases: dict[str, dict] = {}
    for case_id, d in rows:
        c = cases.setdefault(case_id, {"id": case_id, "title": d.get("title") or case_id, "redlines": [],
                                       "found": [], "changes": [], "errors": [], "seconds": 0.0})
        if d["kind"] == "read":
            c["redlines"] += d["redlines"]
            c["found"] += [i | {"page": d["page"]} for i in d["items"]]
        else:
            c["changes"].append({k: d.get(k) for k in ("redline_id", "description", "page", "revised", "ai_result",
                                                       "verdict", "explanation")})
        if d.get("error"):
            c["errors"].append(d["error"])
        c["seconds"] = round(c["seconds"] + (d.get("seconds") or 0), 1)
    return list(cases.values())
