"""Intelligence knowledge base: Realcognita knowledge (client standards, regional requirements, internal procedures,
historical errors) that the AI may read as reference only, once a person has reviewed it.

- An entry is DRAFT until someone with qg.kb.review who is not its last editor marks it REVIEWED.
- Every saved edit is a new version (so `expected_version` catches stale pages), and an edit of a REVIEWED entry sends
  it back to DRAFT. Each change writes a kb_history row.
- Past its review date a reviewed entry is "Review overdue" (state OVERDUE) and treated as a draft. RETIRED entries
  never change again.
- `for_ai`: only REVIEWED, in-date entries for the round's exact client (or every client) and exact region (or every
  region) reach the AI. At most 30, newest review first, each body cut to 1000 characters, and only as many as fit the
  gateway's 20 000-character context together with the rule pack. Drafts, overdue and retired entries never do.
- `from_check`: a DRAFT historical error from a FAIL/REVIEW check or a Team Leader / QA return of a round. Its text
  records the job and the cause, never a person's name (names of the round's people and email addresses are removed).
"""
import json
import re
from datetime import date, datetime, timedelta, timezone

import sqlalchemy as sa

from . import db, rounds
from .rounds import Conflict, Invalid, NotFound

KINDS = ("CLIENT_STANDARD", "REGIONAL_REQUIREMENT", "INTERNAL_PROCEDURE", "HISTORICAL_ERROR")
DRAFT, REVIEWED, OVERDUE, RETIRED = "DRAFT", "REVIEWED", "OVERDUE", "RETIRED"
STATES = (DRAFT, REVIEWED, OVERDUE, RETIRED)   # OVERDUE is REVIEWED past its review date
FIELDS = ("kind", "client", "region", "title", "body", "source", "owner", "review_due")
MAX_ENTRIES, BODY_CAP, CONTEXT_CAP, REVIEW_DAYS = 30, 1000, 20000, 365
RETURNS = {"lead_returned": "Team Leader", "qa_returned": "QA/QC"}

NOT_FOUND = "Knowledge entry not found."
STALE = "This entry changed after you opened it. Reload to see the latest."
IS_RETIRED = "This entry is retired; it can no longer change."
SAME_PERSON = "The reviewer must be someone other than the entry's last editor."
ALREADY = "This version is already reviewed."
DUE_PASSED = "The review date has passed: edit the entry to set a new review date, then review it."
DUE_PAST = "Review date: choose today or a later date."
NOT_OPEN = "Only a FAIL or REVIEW check can be added to the knowledge base."
NOT_RETURN = "Return not found: only a Team Leader or QA/QC return of this round can be added."
FIX_TODO = "To add: what fixed it, and how to stop it happening again."

KB, H = db.kb_entries, db.kb_history


def today() -> date:
    return datetime.now(timezone.utc).date()


def state(row: dict) -> str:
    return OVERDUE if row["status"] == REVIEWED and row["review_due"] < today() else row["status"]


# ------------------------------------------------------------------ reading

def _out(row: dict) -> dict:
    return {"id": row["id"], "kind": row["kind"], "client": row["client"], "region": row["region"],
            "title": row["title"], "body": row["body"], "source": row["source"], "owner": row["owner"],
            "version": row["version"], "review_due": rounds._day(row["review_due"]), "status": row["status"],
            "state": state(row), "created_by": row["created_by"], "created_at": rounds._iso(row["created_at"]),
            "last_edited_by": row["last_edited_by"], "last_edited_by_id": row["last_edited_by_id"],
            "updated_at": rounds._iso(row["updated_at"]), "reviewed_by": row["reviewed_by"],
            "reviewed_on": rounds._iso(row["reviewed_on"]), "retired_by": row["retired_by"],
            "retired_at": rounds._iso(row["retired_at"])}


def list_entries(conn, kind: str | None = None, client: str | None = None, status: str | None = None) -> list[dict]:
    """Newest change first. `client` is an exact client name; `status` one of STATES."""
    q = sa.select(KB).order_by(KB.c.updated_at.desc(), KB.c.id)
    if kind:
        q = q.where(KB.c.kind == kind)
    if client:
        q = q.where(KB.c.client == client)
    out = [_out(dict(r)) for r in conn.execute(q).mappings()]
    return [e for e in out if not status or e["state"] == status]


def _row(conn, eid: str, lock: bool = False) -> dict:
    q = sa.select(KB).where(KB.c.id == eid)
    row = conn.execute(q.with_for_update() if lock else q).mappings().first()
    if row is None:
        raise NotFound(NOT_FOUND)
    return dict(row)


def get(conn, eid: str) -> dict:
    return _out(_row(conn, eid))


def history(conn, eid: str) -> list[dict]:
    _row(conn, eid)
    rows = conn.execute(sa.select(H).where(H.c.entry_id == eid).order_by(H.c.id.desc())).mappings()
    return [{"version": r["version"], "action": r["action"], "status": r["status"], "changed": r["changed"],
             "snapshot": r["snapshot"], "by": r["by_name"], "at": rounds._iso(r["at"])} for r in rows]


# ------------------------------------------------------------------ changes

def _snapshot(f: dict) -> dict:
    return {k: (rounds._day(f[k]) if k == "review_due" else f[k]) for k in FIELDS}


def _log(conn, eid: str, version: int, action: str, status: str, fields: dict, user: dict | None,
         changed: list[str] = ()) -> None:
    uid, name = rounds._who(user)
    conn.execute(H.insert().values(entry_id=eid, version=version, action=action, status=status, changed=list(changed),
                                   snapshot=_snapshot(fields), by_name=name, by_id=uid, at=rounds._now()))


def _fields(body: dict) -> dict:
    """The editable fields as stored: blank client/region/owner mean none; no review date means a year from today."""
    f = {k: body.get(k) for k in FIELDS}
    for k in ("client", "region", "owner"):
        f[k] = (f[k] or "").strip() or None
    for k in ("title", "body", "source"):
        f[k] = (f[k] or "").strip()
    if f["kind"] not in KINDS:
        raise Invalid(f"Kind: choose one of {', '.join(KINDS)}.")
    f["review_due"] = f["review_due"] or today() + timedelta(days=REVIEW_DAYS)
    if f["review_due"] < today():
        raise Invalid(DUE_PAST)
    return f


def create(conn, user: dict | None, body: dict) -> str:
    f = _fields(body)
    uid, name = rounds._who(user)
    eid, now = rounds._new_id(), rounds._now()
    conn.execute(KB.insert().values(id=eid, **f, version=1, status=DRAFT, created_by=name, created_by_id=uid,
                                    created_at=now, last_edited_by=name, last_edited_by_id=uid, updated_at=now))
    _log(conn, eid, 1, "created", DRAFT, f, user)
    return eid


def _open(conn, eid: str, expected_version: int) -> dict:
    """The entry locked for a change, as the person saw it: not retired and still at `expected_version`."""
    row = _row(conn, eid, lock=True)
    if row["status"] == RETIRED:
        raise Conflict(IS_RETIRED)
    if row["version"] != expected_version:
        raise Conflict(STALE)
    return row


def update(conn, user: dict | None, eid: str, body: dict, expected_version: int) -> None:
    """Save an edit as a new version, back to DRAFT. Saving with nothing changed changes nothing."""
    row = _open(conn, eid, expected_version)
    f = {k: body.get(k) for k in FIELDS}
    f = _fields(f | {"review_due": f["review_due"] or row["review_due"]})
    changed = [k for k in FIELDS if f[k] != row[k]]
    if not changed:
        return
    uid, name = rounds._who(user)
    version = row["version"] + 1
    conn.execute(KB.update().where(KB.c.id == eid).values(
        **f, version=version, status=DRAFT, last_edited_by=name, last_edited_by_id=uid, updated_at=rounds._now(),
        reviewed_by=None, reviewed_by_id=None, reviewed_on=None))
    _log(conn, eid, version, "edited", DRAFT, f, user, changed)


def _same_person(uid: str | None, name: str, other_id: str | None, other_name: str | None) -> bool:
    if uid and other_id:
        return uid == other_id
    return name.strip().casefold() == (other_name or "").strip().casefold()


def review(conn, user: dict | None, eid: str, expected_version: int) -> None:
    """Mark the current version REVIEWED: never by its last editor, and only before its review date has passed."""
    row = _open(conn, eid, expected_version)
    if row["review_due"] < today():
        raise Conflict(DUE_PASSED)
    if row["status"] == REVIEWED:
        raise Conflict(ALREADY)
    uid, name = rounds._who(user)
    if _same_person(uid, name, row["last_edited_by_id"], row["last_edited_by"]):
        raise Conflict(SAME_PERSON)
    conn.execute(KB.update().where(KB.c.id == eid).values(status=REVIEWED, reviewed_by=name, reviewed_by_id=uid,
                                                          reviewed_on=rounds._now()))
    _log(conn, eid, row["version"], "reviewed", REVIEWED, row, user)


def retire(conn, user: dict | None, eid: str, expected_version: int) -> None:
    """Retire the entry: kept for the record, never sent to the AI and never changed again."""
    row = _open(conn, eid, expected_version)
    _, name = rounds._who(user)
    conn.execute(KB.update().where(KB.c.id == eid).values(status=RETIRED, retired_by=name, retired_at=rounds._now()))
    _log(conn, eid, row["version"], "retired", RETIRED, row, user)


# ------------------------------------------------------------------ AI context

def for_ai(conn, client: str, region: str, pack: dict | None = None) -> tuple[list[dict], list[dict]]:
    """(the gateway's `knowledge` [{kind, title, body, source, version}], the refs [{id, version, title}] the note or
    opinion records). Reviewed, in-date entries for this exact client and region or for all, newest review first,
    while they fit CONTEXT_CAP with the pack (the gateway measures both as JSON the same way and refuses beyond it)."""
    q = (sa.select(KB).where(KB.c.status == REVIEWED, KB.c.review_due >= today(),
                             sa.or_(KB.c.client.is_(None), KB.c.client == client),
                             sa.or_(KB.c.region.is_(None), KB.c.region == region))
         .order_by(KB.c.reviewed_on.desc(), KB.c.id).limit(MAX_ENTRIES))
    budget = CONTEXT_CAP - (len(json.dumps(pack)) if pack is not None else 0)
    items, refs = [], []
    for r in conn.execute(q).mappings():
        item = {"kind": r["kind"], "title": r["title"][:200], "body": r["body"][:BODY_CAP],
                "source": r["source"][:500], "version": r["version"]}
        if len(json.dumps(items + [item])) > budget:
            break
        items.append(item)
        refs.append({"id": r["id"], "version": r["version"], "title": r["title"]})
    return items, refs


# ------------------------------------------------------------------ historical errors from a round

_EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
_NOT_PEOPLE = {"Local user", "Client (approval link)"}


def _people(conn, rnd: dict, user: dict | None) -> set[str]:
    """Every person's name recorded on the round (and the acting user's)."""
    names = {rnd["created_by"], rnd["lead_by"], rnd["qa_by"], rounds._who(user)[1]}
    for table, col in ((db.events, "actor_name"), (db.tasks, "done_by"), (db.documents, "uploaded_by"),
                       (db.checks, "qa_by"), (db.time_entries, "user_name"), (db.ai_runs, "started_by"),
                       (db.ai_suggestions, "decided_by"), (db.notifications, "sent_by")):
        names |= set(conn.execute(sa.select(table.c[col]).where(table.c.round_id == rnd["id"]).distinct()).scalars())
    return {n.strip() for n in names if n and n.strip() and n.strip() not in _NOT_PEOPLE}


def _scrub(text: str, names: set[str]) -> str:
    """Best effort: full names (with or without a "(...)" suffix), first names and email addresses are removed."""
    text = _EMAIL.sub("[email removed]", text)
    full = {n for name in names for n in (name, re.sub(r"\s*\(.*\)\s*$", "", name)) if n}
    for n in sorted(full, key=len, reverse=True):
        text = re.sub(re.escape(n), "[name removed]", text, flags=re.I)
    for first in {n.split()[0] for n in full}:
        if len(first) >= 3 and first.isalpha():
            text = re.sub(rf"\b{re.escape(first)}\b", "[name removed]", text)
    return text


def _check_lines(conn, rid: str, check_id: str, job: str) -> tuple[str, list[str]]:
    c = conn.execute(sa.select(db.checks).where(db.checks.c.id == check_id, db.checks.c.round_id == rid)
                     ).mappings().first()
    if c is None:
        raise NotFound("Check not found.")
    if c["result"] not in ("FAIL", "REVIEW"):
        raise Conflict(NOT_OPEN)
    task = next((t for t in rounds._tasks(conn, rid) if t["id"] == c["task_id"]), None)
    lines = [f"Job: {job}", f"Check: {c['title']} ({c['result']})"]
    if task:
        lines.append(f"Change: {task['description']}")
    lines += [f"Cause: {c['explanation']}", f"Fix: {c['qa_evidence'] or FIX_TODO}"]
    return f"{job}: {c['title']}", lines


def _return_lines(conn, rid: str, event_id: int, job: str) -> tuple[str, list[str]]:
    ev = conn.execute(sa.select(db.events).where(db.events.c.id == event_id, db.events.c.round_id == rid)
                      ).mappings().first()
    if ev is None or ev["kind"] not in RETURNS:
        raise NotFound(NOT_RETURN)
    who, note = RETURNS[ev["kind"]], str((ev["detail"] or {}).get("note") or "").strip()
    return f"{job}: {who} return", [f"Job: {job}", f"Returned by: {who}",
                                    f"Cause: {note or 'No note was given.'}", f"Fix: {FIX_TODO}"]


def from_check(conn, user: dict | None, rid: str, check_id: str | None = None, event_id: int | None = None) -> str:
    """A DRAFT HISTORICAL_ERROR for this round's client and region, from one FAIL/REVIEW check or one return."""
    rnd = rounds._load(conn, user, rid)
    job = f"{rnd['job_ref']} R{rnd['round_no']}"
    title, lines = (_check_lines(conn, rid, check_id, job) if check_id else _return_lines(conn, rid, event_id, job))
    names = _people(conn, rnd, user)
    eid = create(conn, user, {"kind": "HISTORICAL_ERROR", "client": rnd["client"], "region": rnd["region"],
                              "title": _scrub(title, names)[:200], "body": _scrub("\n".join(lines), names)[:4000],
                              "source": f"Quality Gate round {job}", "owner": None, "review_due": None})
    rounds._event(conn, rid, user, "kb_draft_added", entry_id=eid, check_id=check_id, event_id=event_id)
    return eid
