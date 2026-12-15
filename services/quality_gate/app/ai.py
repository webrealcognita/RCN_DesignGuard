"""AI assist for a round: read redlines (suggestions for the change register), check changes (AI opinions), and
the advisory task plan and Team Leader handover notes (ai_notes).

AI never decides. A suggestion joins the register only when a person clicks Add, and an opinion sits beside a
change check without touching its result. Every call goes through the AI gateway (`ai_client`), only when the
round's consent scope covers where the gateway's provider runs.

A run is started inside the request's transaction (row RUNNING, id queued in `conn.info["ai_submit"]`) and handed
to the worker thread after commit (main._tx). The worker (`execute`) makes one gateway call per page or change,
outside any transaction, then writes the result with the round and run rows locked (the order every round
action uses), dropping it if the run was stopped or replaced meanwhile.
"""
import logging
from functools import partial
from pathlib import Path

import sqlalchemy as sa

from . import ai_client, config, db, filestore, identity, knowledge, rounds, sheets
from .rounds import Conflict, Forbidden, NotFound

READ, CHECK, PLAN, HANDOVER = "READ_REDLINES", "CHECK_CHANGES", "PLAN", "HANDOVER"
KINDS = {"read": READ, "check": CHECK, "plan": PLAN, "handover": HANDOVER}   # run kinds by their detail key
RUNNING, DONE, FAILED, STOPPED = "RUNNING", "DONE", "FAILED", "STOPPED"
MODULE = "quality_gate"
IMAGES = (".png", ".jpg", ".jpeg")
RESULTS = ("PASS", "FAIL", "REVIEW")
STOP_PERMS = {READ: ("qg.intake",), CHECK: ("qg.draft", "qg.lead"), PLAN: ("qg.intake", "qg.lead"),
              HANDOVER: ("qg.lead",)}

NO_CONSENT = "AI not allowed for this round: the client did not approve AI."
LOCAL_ONLY = "AI not allowed for this round: the client approved AI on our own machines only."
NOT_READY = "AI is not ready."
NOTHING_TO_READ = "There are no PDF or image pages in the markups for AI to read."
NOTHING_TO_CHECK = "There are no change checks for AI to compare."
NOTHING = {READ: NOTHING_TO_READ, CHECK: NOTHING_TO_CHECK, PLAN: "There are no changes to plan.",
           HANDOVER: "There are no checks to hand over."}
NOT_SCANNED = "Scan the markups before reading them with AI."
NO_RUN = "No AI run is going on for this round."
DECIDED = "This suggestion was already decided."
RESTARTED = "The engine restarted; run AI again."
UNEXPECTED = "AI run failed: unexpected error."
NO_MARKUP = "Not checked: no markup page for this change."
NO_MATCH = "Unsure: no matching revised sheet found."

R, D, C = db.rounds, db.documents, db.checks
RU, SU = db.ai_runs, db.ai_suggestions
log = logging.getLogger(__name__)

_RANK = {"NONE": 0, "LOCAL": 1, "EXTERNAL": 2}


def covers(scope: str | None, location: str | None) -> bool:
    """True when the round's consent scope allows processing at `location` (copy of the gateway's rule)."""
    need = _RANK.get(location)
    have = _RANK.get(scope or "NONE", 0)
    return need is not None and need >= 1 and have >= need


# ------------------------------------------------------------------ availability and round detail

def _blocked(rnd: dict, status: dict) -> str | None:
    """Why AI may not run for this round now (None: it may). The client's consent is reported first."""
    scope, location = rnd["ai_consent_scope"], status.get("location")
    if not covers(scope, "LOCAL"):
        return NO_CONSENT
    if location and not covers(scope, location):
        return LOCAL_ONLY
    if not status.get("ready") or not covers(scope, location):
        return status.get("reason") or NOT_READY
    return None


def round_ai(conn, rnd: dict) -> dict:
    """The `ai` block of the round detail: availability, the latest run of each kind, every suggestion and the
    plan and handover notes."""
    from . import ai_notes  # ai_notes imports this module
    status = ai_client.status()
    reason = _blocked(rnd, status)
    rows = conn.execute(sa.select(SU).where(SU.c.round_id == rnd["id"])
                        .order_by(SU.c.source_file, SU.c.page, SU.c.created_at, SU.c.id)).mappings()
    return {"available": reason is None, "provider": status.get("provider"), "model": status.get("model"),
            "location": status.get("location"), "reason": reason,
            "runs": {key: _latest(conn, rnd["id"], kind) for key, kind in KINDS.items()},
            "suggestions": [_suggestion_out(s) for s in rows], "notes": ai_notes.notes_out(conn, rnd["id"])}


def _latest(conn, rid: str, kind: str) -> dict | None:
    row = conn.execute(sa.select(RU).where(RU.c.round_id == rid, RU.c.kind == kind)
                       .order_by(RU.c.started_at.desc()).limit(1)).mappings().first()
    if row is None:
        return None
    out = {"id": row["id"], "kind": row["kind"], "status": row["status"], "total": row["total"],
           "done": row["done"], "provider": row["provider"], "model": row["model"], "error": row["error"],
           "started_by": row["started_by"], "started_at": rounds._iso(row["started_at"]),
           "finished_at": rounds._iso(row["finished_at"])}
    if kind == READ:
        out["not_read"] = _not_read(_read_steps(conn, rid)[row["total"]:])
    return out


def _not_read(steps: list[tuple[dict, int]]) -> list[dict]:
    """Pages past the run's page limit, one range per file: [{file, first, last}]."""
    out: list[dict] = []
    for doc, page in steps:
        if out and out[-1]["file"] == doc["filename"] and out[-1]["last"] == page - 1:
            out[-1]["last"] = page
        else:
            out.append({"file": doc["filename"], "first": page, "last": page})
    return out


def _confidence(value: str | None) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _suggestion_out(s: dict) -> dict:
    return {"id": s["id"], "source_file": s["source_file"], "page": s["page"], "description": s["description"],
            "evidence": s["evidence"], "location": s["location"], "confidence": _confidence(s["confidence"]),
            "status": s["status"], "decided_by": s["decided_by"], "decided_at": rounds._iso(s["decided_at"]),
            "task_id": s["task_id"]}


# ------------------------------------------------------------------ starting and stopping runs

def _pages(doc: dict) -> int:
    """Pages AI can look at: a PDF's stored page count, 1 for an image, 0 for spreadsheets and CSV."""
    ext = Path(doc["filename"]).suffix.lower()
    if ext == ".pdf":
        return doc["pages"] or 0
    return 1 if ext in IMAGES else 0


def _read_steps(conn, rid: str) -> list[tuple[dict, int]]:
    """Every (original doc, page) AI could read: upload order, then page order. A run takes the first `total`."""
    return [(d, p) for d in rounds._docs(conn, rid, "ORIGINAL") for p in range(1, _pages(d) + 1)]


def _change_checks(conn, rid: str) -> list[dict]:
    q = sa.select(C).where(C.c.round_id == rid, C.c.kind == "redline_verification").order_by(C.c.seq)
    return [dict(r) for r in conn.execute(q).mappings()]


def start_read(conn, user: dict | None, rnd: dict, auto: bool) -> str | None:
    """Read the original pages with AI, replacing the undecided suggestions. Returns the run id."""
    limit = config.ai_max_pages(ai_client.status().get("location"))
    return _start(conn, user, rnd, READ, min(len(_read_steps(conn, rnd["id"])), limit), auto)


def start_check(conn, user: dict | None, rnd: dict, auto: bool) -> str | None:
    """Give an AI opinion on every change check. Returns the run id."""
    return _start(conn, user, rnd, CHECK, len(_change_checks(conn, rnd["id"])), auto)


def _start(conn, user: dict | None, rnd: dict, kind: str, total: int, auto: bool) -> str | None:
    """Auto mode (after a scan or quality check) quietly does nothing when AI can't run; manual mode says why."""
    status = ai_client.status()
    reason = _blocked(rnd, status)
    if reason is None and not total:
        reason = NOTHING[kind]
    if reason and kind == CHECK:
        _stop_running(conn, user, rnd["id"], kind)  # the old check is superseded even when AI can't run now
    if reason:
        if auto:
            return None
        raise Conflict(reason)
    rid = rnd["id"]
    _stop_running(conn, user, rid, kind)
    if kind == READ:
        conn.execute(SU.delete().where(SU.c.round_id == rid, SU.c.status == "PENDING"))
    uid, name = rounds._who(user)
    run_id = rounds._new_id()
    conn.execute(RU.insert().values(id=run_id, round_id=rid, kind=kind, status=RUNNING, total=total, done=0,
                                    provider=status.get("provider"), model=status.get("model"), started_by=name,
                                    started_by_id=uid, started_at=rounds._now()))
    rounds._event(conn, rid, user, "ai_started", run_id=run_id, kind=kind, total=total)
    conn.info.setdefault("ai_submit", []).append(run_id)
    return run_id


def read_again(conn, user: dict | None, rid: str) -> None:
    """POST ai/read: a person asks for a (new) AI read of a scanned round at intake."""
    rnd = rounds._load(conn, user, rid, lock=True)
    rounds._need(rnd, "INTAKE_REVIEW")
    if not rnd["scanned_at"]:
        raise Conflict(NOT_SCANNED)
    start_read(conn, user, rnd, auto=False)


def check_again(conn, user: dict | None, rid: str) -> None:
    """POST ai/check: a person asks for (new) AI opinions while the round is at sign-off."""
    rnd = rounds._load(conn, user, rid, lock=True)
    rounds._need(rnd, "READY_FOR_LEAD", "READY_FOR_QA")
    start_check(conn, user, rnd, auto=False)


def _stop_running(conn, user: dict | None, rid: str, kind: str) -> None:
    ids = conn.execute(RU.update().where(RU.c.round_id == rid, RU.c.kind == kind, RU.c.status == RUNNING)
                       .values(status=STOPPED, finished_at=rounds._now()).returning(RU.c.id)).scalars().all()
    for run_id in ids:
        rounds._event(conn, rid, user, "ai_stopped", run_id=run_id, kind=kind)


def stop(conn, user: dict | None, rid: str, kind: str | None = None) -> None:
    """Stop the round's running AI run (of `kind`, else the latest). The worker drops a result arriving after this."""
    rounds._load(conn, user, rid, lock=True)
    q = sa.select(RU).where(RU.c.round_id == rid, RU.c.status == RUNNING)
    if kind:
        q = q.where(RU.c.kind == kind)
    run = conn.execute(q.order_by(RU.c.started_at.desc()).limit(1).with_for_update()).mappings().first()
    if run is None:
        raise Conflict(NO_RUN)
    allowed = STOP_PERMS[run["kind"]]
    if not identity.has_any(user, allowed):
        raise Forbidden(f"Missing permission: {' or '.join(allowed)}")
    _stop_running(conn, user, rid, run["kind"])


def close_pending(conn, user: dict | None, rid: str) -> int:
    """Request approval: stop a read still going and close the undecided suggestions. Returns how many."""
    _stop_running(conn, user, rid, READ)
    count = conn.execute(SU.update().where(SU.c.round_id == rid, SU.c.status == "PENDING")
                         .values(status="CLOSED")).rowcount
    if count:
        rounds._event(conn, rid, user, "suggestions_closed", count=count)
    return count


def recover(conn) -> int:
    """Engine start-up: runs left RUNNING by a stopped engine become FAILED."""
    rows = conn.execute(RU.update().where(RU.c.status == RUNNING)
                        .values(status=FAILED, error=RESTARTED, finished_at=rounds._now())
                        .returning(RU.c.id, RU.c.round_id, RU.c.kind, RU.c.started_by, RU.c.started_by_id)
                        ).mappings().all()
    for r in rows:
        rounds._event(conn, r["round_id"], _starter(r), "ai_failed", run_id=r["id"], kind=r["kind"], error=RESTARTED)
    return len(rows)


# ------------------------------------------------------------------ suggestions

def _pending(conn, user: dict | None, rid: str, sid: str) -> dict:
    rnd = rounds._load(conn, user, rid, lock=True)
    rounds._need(rnd, "INTAKE_REVIEW")
    row = conn.execute(sa.select(SU).where(SU.c.id == sid, SU.c.round_id == rid).with_for_update()).mappings().first()
    if row is None:
        raise NotFound("Suggestion not found.")
    if row["status"] != "PENDING":
        raise Conflict(DECIDED)
    return dict(row)


def _decide(conn, user: dict | None, sug: dict, status: str, task_id: str | None = None) -> None:
    uid, name = rounds._who(user)
    conn.execute(SU.update().where(SU.c.id == sug["id"]).values(status=status, decided_by=name, decided_by_id=uid,
                                                                decided_at=rounds._now(), task_id=task_id))
    rounds._update(conn, sug["round_id"])


def add_suggestion(conn, user: dict | None, rid: str, sid: str) -> None:
    """A person adds an AI suggestion to the change register (source "ai", shown as From AI)."""
    sug = _pending(conn, user, rid, sid)
    tid = rounds._insert_task(conn, rid, "ai", sug["source_file"][:250], sug["page"], sug["description"],
                              sug["evidence"] or "", _confidence(sug["confidence"]))
    rounds._renumber(conn, rid)
    rounds._stale(conn, rid, PLAN)
    _decide(conn, user, sug, "ADDED", tid)
    rounds._event(conn, rid, user, "suggestion_added", suggestion_id=sid, task_id=tid, description=sug["description"])


def dismiss_suggestion(conn, user: dict | None, rid: str, sid: str) -> None:
    sug = _pending(conn, user, rid, sid)
    _decide(conn, user, sug, "DISMISSED")
    rounds._event(conn, rid, user, "suggestion_dismissed", suggestion_id=sid, description=sug["description"])


# ------------------------------------------------------------------ the worker body

def _starter(run: dict) -> dict:
    """The person who started a run: the gateway's acting user and the actor of the worker's events."""
    return {"id": run["started_by_id"], "name": run["started_by"]}


def execute(run_id: str) -> None:
    """Run every step of an AI run. Never raises: a gateway refusal or any other error ends the run FAILED."""
    try:
        _execute(run_id)
        return
    except ai_client.GatewayError as exc:
        error = str(exc) or "The AI gateway refused the request."
    except Exception:
        log.exception("AI run %s failed unexpectedly", run_id)
        error = UNEXPECTED
    try:
        _end(run_id, FAILED, error)
    except Exception:
        log.exception("AI run %s: the failure could not be recorded", run_id)


def _execute(run_id: str) -> None:
    with db.get_engine().begin() as conn:
        run = conn.execute(sa.select(RU).where(RU.c.id == run_id)).mappings().first()
        if run is None or run["status"] != RUNNING:
            return
        rnd = dict(conn.execute(sa.select(R).where(R.c.id == run["round_id"])).mappings().one())
        steps = _work(conn, dict(run), rnd)
    gw = ai_client.gateway()
    if gw is None:
        raise ai_client.GatewayError(ai_client.NOT_CONNECTED)
    actor = _starter(run)
    for step in steps:
        if not _is_running(run_id):
            return
        write = step(gw, actor)  # the gateway call, outside any transaction
        with db.get_engine().begin() as conn:
            if _lock_running(conn, run_id) is None:
                return  # stopped or replaced meanwhile: the late result is dropped
            write(conn)
            conn.execute(RU.update().where(RU.c.id == run_id).values(done=RU.c.done + 1))
    _end(run_id, DONE)


def _work(conn, run: dict, rnd: dict) -> list:
    """The run's steps; each is called with (gateway, actor) and returns its write(conn)."""
    if run["kind"] == READ:
        return _read_work(conn, run, rnd)
    if run["kind"] == CHECK:
        return _check_work(conn, rnd)
    from . import ai_notes
    return ai_notes.work(conn, run, rnd)


def _is_running(run_id: str) -> bool:
    with db.get_engine().begin() as conn:
        return conn.execute(sa.select(RU.c.status).where(RU.c.id == run_id)).scalar() == RUNNING


def _lock_running(conn, run_id: str) -> dict | None:
    """Lock the run's round, then the run (the order round actions use). The run only while it is RUNNING."""
    rid = conn.execute(sa.select(RU.c.round_id).where(RU.c.id == run_id)).scalar()
    if rid is None:
        return None
    conn.execute(sa.select(R.c.id).where(R.c.id == rid).with_for_update())
    run = conn.execute(sa.select(RU).where(RU.c.id == run_id).with_for_update()).mappings().first()
    return dict(run) if run and run["status"] == RUNNING else None


def _end(run_id: str, status: str, error: str | None = None) -> None:
    with db.get_engine().begin() as conn:
        run = _lock_running(conn, run_id)
        if run is None:
            return
        conn.execute(RU.update().where(RU.c.id == run_id).values(status=status, error=error,
                                                                 finished_at=rounds._now()))
        if status == DONE and run["kind"] == READ:
            rounds._update(conn, run["round_id"], scan_mode="RULES_AND_AI")
        detail = {"run_id": run_id, "kind": run["kind"], "done": run["done"], "total": run["total"]}
        rounds._event(conn, run["round_id"], _starter(run), "ai_finished" if status == DONE else "ai_failed",
                      **detail, **({"error": error} if error else {}))


def _base(rnd: dict) -> dict:
    return {"module": MODULE, "job_ref": rnd["job_ref"], "round_id": rnd["id"],
            "consent_scope": rnd["ai_consent_scope"]}


def _ref(doc: dict, page: int) -> dict:
    return {"file_key": doc["file_key"], "filename": doc["filename"], "page": page}


def _bytes(doc: dict) -> bytes:
    try:
        return filestore.path_for(doc["file_key"]).read_bytes()
    except (OSError, ValueError):
        return b""


# Read steps: one original page each, written as PENDING suggestions.

def _read_work(conn, run: dict, rnd: dict) -> list:
    steps = _read_steps(conn, rnd["id"])[:run["total"]]
    return [partial(_read_page, run["id"], rnd, doc, page) for doc, page in steps]


def _read_page(run_id: str, rnd: dict, doc: dict, page: int, gw, actor: dict):
    out = gw.read_redlines(_base(rnd) | _ref(doc, page), actor)
    items = [i for i in out.get("items") or [] if isinstance(i, dict) and str(i.get("description") or "").strip()]

    def write(conn) -> None:
        for item in items:
            conf = item.get("confidence")
            conn.execute(SU.insert().values(
                id=rounds._new_id(), round_id=rnd["id"], run_id=run_id, source_file=doc["filename"], page=page,
                description=str(item["description"]).strip(), evidence=item.get("evidence") or None,
                location=item.get("location") or None,
                confidence=str(float(conf)) if isinstance(conf, (int, float)) else None,
                status="PENDING", created_at=rounds._now()))
    return write


# Check steps: one change check each; the opinion goes into the check's ai_* columns, never its result.

def _check_work(conn, rnd: dict) -> list:
    rid = rnd["id"]
    tasks = {t["id"]: t for t in rounds._tasks(conn, rid)}
    originals = {d["filename"].casefold(): d for d in rounds._docs(conn, rid, "ORIGINAL")}
    revised = _revised_pages(rounds._docs(conn, rid, "REVISED", current=True))
    kb = knowledge.for_ai(conn, rnd["client"], rnd["region"])
    return [partial(_check_change, rnd, c["id"], tasks.get(c["task_id"]), originals, revised, kb)
            for c in _change_checks(conn, rid)]


def _revised_pages(docs: list[dict]) -> list[dict]:
    """{doc, page, text} for every page AI could compare in the current revised set (an image is page 1)."""
    pages = []
    for d in docs:
        data = _bytes(d) if Path(d["filename"]).suffix.lower() == ".pdf" else b""
        pages += [{"doc": d, "page": p, "text": sheets.page_text(data, d["filename"], p)}
                  for p in range(1, _pages(d) + 1)]
    return pages


def _check_change(rnd: dict, check_id: str, task: dict | None, originals: dict, revised: list[dict],
                  kb: tuple[list, list], gw, actor: dict):
    values = _opinion(rnd, task, originals, revised, kb, gw, actor) | {"ai_at": rounds._now()}

    def write(conn) -> None:
        conn.execute(C.update().where(C.c.id == check_id).values(**values))
        rounds._stale(conn, rnd["id"], HANDOVER)  # the handover read these opinions
    return write


def _opinion(rnd: dict, task: dict | None, originals: dict, revised: list[dict], kb: tuple[list, list], gw,
             actor: dict) -> dict:
    """The AI opinion's check columns. `kb` = (knowledge sent, its refs): reviewed knowledge goes with the call only
    when there is some, and the refs are recorded only when a call was made."""
    none = {"ai_evidence": None, "ai_model": None, "ai_compared": None, "ai_knowledge": None}
    doc = originals.get(task["source_file"].casefold()) if task else None
    if doc is None or not 1 <= task["page"] <= _pages(doc):
        return none | {"ai_result": "SKIPPED", "ai_explanation": NO_MARKUP}
    text = sheets.page_text(_bytes(doc), doc["filename"], task["page"])
    matches = sheets.match_revised(text, task["page"], revised)
    if not matches:
        return none | {"ai_result": "REVIEW", "ai_explanation": NO_MATCH}
    items, refs = kb
    out = gw.check_change(_base(rnd) | {
        "change": {"description": task["description"], "page": task["page"], "source_file": task["source_file"]},
        "original": _ref(doc, task["page"]),
        "revised": [_ref(m["doc"], m["page"]) for m in matches]} | ({"knowledge": items} if items else {}), actor)
    result = out.get("result")
    return {"ai_result": result if result in RESULTS else "REVIEW",
            "ai_explanation": str(out.get("explanation") or ""),
            "ai_evidence": "\n".join(str(e) for e in out.get("evidence") or []) or None,
            "ai_model": out.get("model"),
            "ai_compared": "; ".join(f"{m['doc']['filename']} p.{m['page']}" for m in matches),
            "ai_knowledge": refs or None}
