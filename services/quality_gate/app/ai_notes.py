"""AI notes for a round: the task plan (intake until drafting ends) and the Team Leader handover (sign-off).

Both are advisory: a note never changes tasks, the client-approved scope, check results, round status or approvals.
They run through the AI run machinery (ai._start, the worker, stop, recover) as one-step runs of kind PLAN or
HANDOVER. A note is saved whole or not at all, one per (round, kind); a new one replaces the old. It goes STALE when
its inputs change (rounds._stale: the plan when the change list changes, the handover when the checks are written
again) and is saved STALE when they changed while the AI was working.

Each note records the reviewed knowledge entries (id, version, title) behind it: for the plan, those sent with it;
for the handover (which gets no knowledge itself), those sent with the AI check opinions it summarises.
"""
import re
from functools import partial

import sqlalchemy as sa

from . import ai, ai_client, db, documents, knowledge, reports, rounds

READY, STALE = "READY", "STALE"
PLAN_STATUSES = ("INTAKE_REVIEW", "AWAITING_CLIENT_APPROVAL", "APPROVED_FOR_DRAFTING", "IN_PROGRESS")
INVALID = "The AI answer was incomplete; try again."
_FORBIDDEN = re.compile(r"\bcompliant\b", re.I)

AN, C = db.ai_notes, db.checks


# ------------------------------------------------------------------ starting (routes) and the round detail

def start_plan(conn, user: dict | None, rid: str) -> None:
    """POST ai/plan: an advisory plan for every change in the register (one gateway call: a one-step run)."""
    rnd = rounds._load(conn, user, rid, lock=True)
    rounds._need(rnd, *PLAN_STATUSES)
    ai._start(conn, user, rnd, ai.PLAN, min(1, len(rounds._tasks(conn, rid))), auto=False)


def start_handover(conn, user: dict | None, rid: str) -> None:
    """POST ai/handover: an advisory Team Leader handover on the round's checks (a one-step run)."""
    rnd = rounds._load(conn, user, rid, lock=True)
    rounds._need(rnd, "READY_FOR_LEAD")
    ai._start(conn, user, rnd, ai.HANDOVER, min(1, len(_checks(conn, rid))), auto=False)


def notes_out(conn, rid: str) -> dict:
    """`ai.notes` of the round detail: {plan: Note | None, handover: Note | None}."""
    rows = {r["kind"]: r for r in conn.execute(sa.select(AN).where(AN.c.round_id == rid)).mappings()}
    return {"plan": _note_out(rows.get(ai.PLAN)), "handover": _note_out(rows.get(ai.HANDOVER))}


def _note_out(row) -> dict | None:
    if row is None:
        return None
    return {"status": row["status"], "payload": row["payload"], "provider": row["provider"], "model": row["model"],
            "prompt_version": row["prompt_version"], "created_at": rounds._iso(row["created_at"]),
            "created_by_name": row["created_by_name"], "knowledge": row["knowledge"] or []}


# ------------------------------------------------------------------ inputs (read when the run starts and again
# when its result is written: a difference means the note is already out of date)

def _context(rnd: dict) -> dict:
    return {"client": rnd["client"][:200], "region": rnd["region"][:200]}


def _plan_tasks(conn, rid: str) -> list[dict]:
    return [{"id": t["id"], "seq": t["seq"], "page": t["page"], "source_file": t["source_file"],
             "description": t["description"][:2000]} for t in rounds._tasks(conn, rid)]


def _checks(conn, rid: str) -> list[dict]:
    rows = conn.execute(sa.select(C).where(C.c.round_id == rid).order_by(C.c.seq)).mappings()
    return reports.ordered_checks([dict(r) for r in rows])


def _explain(c: dict) -> str:
    text = c["explanation"]
    if c["ai_result"]:
        text += f"\nAI opinion (advisory, not a check result): {c['ai_result']}. {c['ai_explanation'] or ''}".rstrip()
    return text[:2000]


def _handover_checks(conn, rid: str) -> list[dict]:
    """C1..Cn in the order the report lists the checks, each with its AI opinion when there is one."""
    return [{"ref": f"C{n}", "description": c["title"][:2000], "result": c["result"], "explanation": _explain(c)}
            for n, c in enumerate(_checks(conn, rid), start=1)]


# ------------------------------------------------------------------ the worker body (one step per run)

def work(conn, run: dict, rnd: dict) -> list:
    if run["kind"] == ai.PLAN:
        pack = documents.approved_pack(rnd["client"], rnd["region"])
        kb = knowledge.for_ai(conn, rnd["client"], rnd["region"], pack)
        return [partial(_plan_step, run["id"], rnd, _plan_tasks(conn, rnd["id"]), pack, kb)]
    return [partial(_handover_step, run["id"], rnd, _handover_checks(conn, rnd["id"]), _opinion_refs(conn, rnd["id"]))]


def _opinion_refs(conn, rid: str) -> list[dict]:
    """The knowledge entries sent with the round's AI check opinions, each (id, version) once."""
    seen, refs = set(), []
    for c in _checks(conn, rid):
        for r in c["ai_knowledge"] or []:
            if (r["id"], r["version"]) not in seen:
                seen.add((r["id"], r["version"]))
                refs.append(r)
    return refs


def _invalid() -> ai_client.GatewayError:
    return ai_client.GatewayError(INVALID, status=502)


def _ask(call, body: dict, actor: dict) -> dict:
    """The gateway call. A 502 (the provider failed or its answer was not valid) ends the run with INVALID."""
    try:
        out = call(body, actor)
    except ai_client.GatewayError as exc:
        if exc.status == 502:
            raise _invalid() from None
        raise
    if not isinstance(out, dict):
        raise _invalid()
    return out


def _clean(ai_text) -> None:
    """The gateway rejects these already; checked again because a note is printed in the round report."""
    if isinstance(ai_text, str):
        if _FORBIDDEN.search(ai_text):
            raise _invalid()
    elif isinstance(ai_text, dict):
        for v in ai_text.values():
            _clean(v)
    elif isinstance(ai_text, (list, tuple)):
        for v in ai_text:
            _clean(v)


def _plan_payload(out: dict, tasks: list[dict]) -> dict:
    """Exactly one plan per change, dependencies on other changes only; each plan gets its change's number and
    wording as they were when the AI read them."""
    by_id = {t["id"]: t for t in tasks}
    try:
        plans = sorted(({**p, "seq": by_id[p["task_id"]]["seq"], "description": by_id[p["task_id"]]["description"]}
                        for p in out["tasks"]), key=lambda p: p["seq"])
        bad_dep = any(d not in by_id or d == p["task_id"] for p in plans for d in p.get("dependencies") or [])
        questions = [str(q) for q in out.get("scope_questions") or []]
    except (KeyError, TypeError, AttributeError):
        raise _invalid() from None
    if len(plans) != len(by_id) or {p["task_id"] for p in plans} != set(by_id) or bad_dep:
        raise _invalid()
    _clean([out["tasks"], questions])
    return {"tasks": plans, "scope_questions": questions}


def _handover_payload(out: dict, checks: list[dict]) -> dict:
    """Every FAIL and REVIEW check has a line, and only real checks do; each line gets its check's title and result."""
    by_ref = {c["ref"]: c for c in checks}
    try:
        risks = [{"check_ref": r["check_ref"], "title": by_ref[r["check_ref"]]["description"],
                  "result": by_ref[r["check_ref"]]["result"], "action": str(r["action"])} for r in out["risks"]]
        summary, lines = str(out["summary"]).strip(), [str(x) for x in out.get("handover") or []]
    except (KeyError, TypeError, AttributeError):
        raise _invalid() from None
    open_refs = {ref for ref, c in by_ref.items() if c["result"] != "PASS"}
    if not summary or not open_refs <= {r["check_ref"] for r in risks}:
        raise _invalid()
    if any(r["check_ref"] in open_refs and not r["action"].strip() for r in risks):
        raise _invalid()
    _clean([summary, [r["action"] for r in risks], lines])
    return {"summary": summary, "risks": risks, "handover": lines}


def _plan_step(run_id: str, rnd: dict, tasks: list[dict], pack: dict, kb: tuple[list, list], gw, actor: dict):
    items, refs = kb
    body = ai._base(rnd) | {"context": _context(rnd), "pack": pack, "tasks": tasks}
    out = _ask(gw.plan_tasks, body | ({"knowledge": items} if items else {}), actor)
    payload, rid = _plan_payload(out, tasks), rnd["id"]

    def write(conn) -> None:
        current = _plan_tasks(conn, rid) == tasks
        _save(conn, rid, ai.PLAN, payload, out, actor, current, refs)
        rounds._event(conn, rid, actor, "ai_plan_ready", run_id=run_id, tasks=len(payload["tasks"]), stale=not current)
    return write


def _handover_step(run_id: str, rnd: dict, checks: list[dict], refs: list[dict], gw, actor: dict):
    out = _ask(gw.handover, ai._base(rnd) | {"context": _context(rnd), "checks": checks}, actor)
    payload, rid = _handover_payload(out, checks), rnd["id"]

    def write(conn) -> None:
        current = _handover_checks(conn, rid) == checks
        _save(conn, rid, ai.HANDOVER, payload, out, actor, current, refs)
        rounds._event(conn, rid, actor, "ai_handover_ready", run_id=run_id, risks=len(payload["risks"]),
                      stale=not current)
    return write


def _text(value) -> str | None:
    return str(value)[:200] if value else None


def _save(conn, rid: str, kind: str, payload: dict, out: dict, actor: dict, current: bool, refs: list[dict]) -> None:
    conn.execute(AN.delete().where(AN.c.round_id == rid, AN.c.kind == kind))
    conn.execute(AN.insert().values(
        id=rounds._new_id(), round_id=rid, kind=kind, status=READY if current else STALE, payload=payload,
        provider=_text(out.get("provider")), model=_text(out.get("model")),
        prompt_version=_text(out.get("prompt_version")), created_by_id=actor.get("id"),
        created_by_name=actor.get("name") or "Local user", created_at=rounds._now(), knowledge=refs))
