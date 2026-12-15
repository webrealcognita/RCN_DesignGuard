"""Markup round state machine: every Quality Gate workflow rule (ported from v0.4). No web framework code here.

Functions take an open SQLAlchemy connection (one transaction per request) and the acting user (None in
standalone mode). Problems are raised as `Problem` subclasses; main.py turns them into HTTP errors.
"""
import hashlib
import math
import re
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import sqlalchemy as sa

from . import db, documents, filestore, identity
from .config import public_base_url

STATUS_LABEL = {
    "INTAKE_REVIEW": "Intake review",
    "AWAITING_CLIENT_APPROVAL": "Awaiting client",
    "APPROVED_FOR_DRAFTING": "Approved for drafting",
    "IN_PROGRESS": "Drafting",
    "READY_FOR_LEAD": "Team Leader review",
    "READY_FOR_QA": "QA/QC review",
    "READY_TO_NOTIFY": "Ready to notify client",
    "CLOSED": "Closed",
}
STATUSES = tuple(STATUS_LABEL)
HIDDEN = ("INTAKE_REVIEW", "AWAITING_CLIENT_APPROVAL")      # before the client approves the change list
PRE_APPROVAL_PERMS = ("qg.intake", "qg.lead", "qg.signoff")  # who may see a round before client approval
TOKEN_DAYS = 14
MAX_FILES = 12
SCAN_NOTE = ("Rules-only scan: PDF annotations and typed change lines (REDLINE:, CHANGE REQUEST:, REVISION REQUEST:, "
             "MARKUP:) were read. Handwritten or image-only markups are not detected, so reconcile every sheet by hand.")

R, D, T, C = db.rounds, db.documents, db.tasks, db.checks
TE, EV, N, RS = db.time_entries, db.events, db.notifications, db.rdms_sync


class Problem(Exception):
    status = 400

    def __init__(self, msg: str):
        super().__init__(msg)
        self.msg = msg


class Invalid(Problem):
    status = 422


class Forbidden(Problem):
    status = 403


class NotFound(Problem):
    status = 404

    def __init__(self, msg: str = "Round not found."):
        super().__init__(msg)


class Conflict(Problem):
    status = 409


class Gone(Problem):
    status = 410


# ------------------------------------------------------------------ small helpers

def _now() -> datetime:
    return datetime.now(timezone.utc)


def _new_id() -> str:
    return uuid.uuid4().hex


def _iso(value: datetime | None) -> str | None:
    return value.astimezone(timezone.utc).isoformat() if value else None


def _day(value: date | None) -> str | None:
    return value.isoformat() if value else None


def _who(user: dict | None) -> tuple[str | None, str]:
    a = identity.actor(user)
    return (a["id"], a["name"]) if a else (None, "Local user")


def _event(conn, rid: str | None, user: dict | None, kind: str, /, actor_name: str | None = None, **detail) -> None:
    uid, name = _who(user)
    conn.execute(EV.insert().values(round_id=rid, ts=_now(), actor_id=uid, actor_name=actor_name or name,
                                    kind=kind, detail=detail))


def _require(user: dict | None, perm: str) -> None:
    if not identity.has_any(user, [perm]):
        raise Forbidden(f"Missing permission: {perm}")


def visible(user: dict | None, status: str) -> bool:
    return status not in HIDDEN or identity.has_any(user, PRE_APPROVAL_PERMS)


def _load(conn, user: dict | None, rid: str, lock: bool = False) -> dict:
    q = sa.select(R).where(R.c.id == rid)
    row = conn.execute(q.with_for_update() if lock else q).mappings().first()
    if row is None or not visible(user, row["status"]):
        raise NotFound()
    return dict(row)


def _need(rnd: dict, *statuses: str) -> None:
    if rnd["status"] not in statuses:
        wanted = " or ".join(STATUS_LABEL[s] for s in statuses)
        raise Conflict(f"This round is at {STATUS_LABEL[rnd['status']]}; this step needs {wanted}.")


def _update(conn, rid: str, **values) -> None:
    conn.execute(R.update().where(R.c.id == rid).values(updated_at=_now(), **values))


def _stale(conn, rid: str, kind: str) -> None:
    """The round's AI note of this kind is out of date: PLAN when the change list changes, HANDOVER when the
    checks are written again (ai_notes)."""
    conn.execute(db.ai_notes.update().where(db.ai_notes.c.round_id == rid, db.ai_notes.c.kind == kind,
                                            db.ai_notes.c.status == "READY").values(status="STALE"))


def _tasks(conn, rid: str) -> list[dict]:
    return [dict(r) for r in conn.execute(sa.select(T).where(T.c.round_id == rid).order_by(T.c.seq)).mappings()]


def _task(conn, rid: str, tid: str) -> dict:
    row = conn.execute(sa.select(T).where(T.c.round_id == rid, T.c.id == tid)).mappings().first()
    if row is None:
        raise NotFound("Change not found.")
    return dict(row)


def _docs(conn, rid: str, kind: str | None = None, current: bool = False) -> list[dict]:
    q = sa.select(D).where(D.c.round_id == rid).order_by(D.c.uploaded_at, D.c.seq)
    if kind:
        q = q.where(D.c.kind == kind)
    if current:
        q = q.where(D.c.superseded.is_(False))
    return [dict(r) for r in conn.execute(q).mappings()]


def _read(doc: dict) -> bytes:
    try:
        return filestore.path_for(doc["file_key"]).read_bytes()
    except (OSError, ValueError) as exc:
        raise Conflict(f"{doc['filename']} is missing from the file store.") from exc


def _insert_task(conn, rid: str, source: str, source_file: str, page: int, description: str, evidence: str,
                 confidence: float | None = None) -> str:
    """A new change at the end of the register (manual or added from an AI suggestion). Returns its id."""
    last = conn.execute(sa.select(sa.func.max(T.c.seq)).where(T.c.round_id == rid)).scalar() or 0
    tid = _new_id()
    conn.execute(T.insert().values(id=tid, round_id=rid, seq=last + 1, source=source, source_file=source_file,
                                   page=page, description=description, evidence=evidence, confidence=confidence,
                                   done=False, created_at=_now()))
    return tid


def _renumber(conn, rid: str) -> None:
    """Scanned changes first (scan order), then manual and AI changes in the order they were added: 1..n."""
    rows = conn.execute(sa.select(T.c.id, T.c.seq, T.c.source, T.c.created_at)
                        .where(T.c.round_id == rid)).mappings().all()
    scanned = sorted((r for r in rows if r["source"] == "scan"), key=lambda r: r["seq"])
    manual = sorted((r for r in rows if r["source"] != "scan"), key=lambda r: (r["created_at"], r["seq"]))
    for n, r in enumerate([*scanned, *manual], start=1):
        if r["seq"] != n:
            conn.execute(T.update().where(T.c.id == r["id"]).values(seq=n))


# ------------------------------------------------------------------ files

def prepare_files(job_ref: str, files: list[dict], what: str = "files") -> list[dict]:
    """Validate uploaded file references for a round: all or nothing. Returns rows ready to insert."""
    if not 1 <= len(files) <= MAX_FILES:
        raise Invalid(f"Upload 1 to {MAX_FILES} {what}.")
    names = [Path(f["filename"]).name.strip()[:200] for f in files]
    if any(not n for n in names):
        raise Invalid("Every file needs a name.")
    seen: set[str] = set()
    for n in names:
        if n.casefold() in seen:
            raise Invalid(f"File names must be unique (case-insensitive): {n} appears twice.")
        seen.add(n.casefold())
    prepared = []
    for f, name in zip(files, names):
        try:
            path = filestore.path_for(f["key"])
        except ValueError as exc:
            raise Invalid(f"{name}: the file reference is not valid.") from exc
        if filestore.job_of(f["key"]) != job_ref:
            raise Invalid(f"{name}: the file belongs to another job.")
        try:
            data = path.read_bytes()
        except OSError as exc:
            raise Invalid(f"{name}: the uploaded file was not found.") from exc
        try:
            meta = documents.validate(data, name)
        except ValueError as exc:
            raise Invalid(f"{name}: {exc}") from exc
        prepared.append({"filename": name, "file_key": f["key"], **meta})
    return prepared


def _insert_docs(conn, rid: str, kind: str, prepared: list[dict], user: dict | None) -> None:
    _, name = _who(user)
    now = _now()
    for n, p in enumerate(prepared, start=1):
        conn.execute(D.insert().values(id=_new_id(), round_id=rid, seq=n, kind=kind, filename=p["filename"],
                                       file_key=p["file_key"], sha256=p["sha256"], size=p["size"],
                                       pages=p["pages"], superseded=False, uploaded_by=name, uploaded_at=now))


# ------------------------------------------------------------------ intake

def create(conn, user: dict | None, body: dict) -> str:
    """New round R{n} for the job (n = highest + 1). Every file is validated before anything is saved."""
    job_ref = body["job_ref"]
    prepared = prepare_files(job_ref, body["files"])
    conn.execute(sa.text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"quality_gate:{job_ref}"})
    last = conn.execute(sa.select(sa.func.max(R.c.round_no)).where(R.c.job_ref == job_ref)).scalar()
    rid, now = _new_id(), _now()
    uid, name = _who(user)
    scope = body.get("ai_consent_scope") or ("LOCAL" if body.get("ai_consent") else "NONE")
    follows = bool(body.get("follows_missed"))
    conn.execute(R.insert().values(
        id=rid, job_ref=job_ref, round_no=(last or 0) + 1, client=body["client"], job_name=body["job_name"],
        region=body["region"], client_email=body["client_email"], rdms_job_id=body.get("rdms_job_id") or None,
        due_date=body.get("due_date"), status="INTAKE_REVIEW", ai_consent_scope=scope, follows_missed=follows,
        reconciled=False, scan_mode="RULES_ONLY", created_by=name, created_by_id=uid, created_at=now, updated_at=now))
    _insert_docs(conn, rid, "ORIGINAL", prepared, user)
    _event(conn, rid, user, "round_created", files=[p["filename"] for p in prepared],
           ai_consent_scope=scope, follows_missed=follows)
    return rid


def scan(conn, user: dict | None, rid: str) -> None:
    """Rules-only scan of the original PDFs. Replaces scanned changes; manual changes are kept."""
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "INTAKE_REVIEW")
    items, pages = [], 0
    for doc in _docs(conn, rid, "ORIGINAL"):
        if Path(doc["filename"]).suffix.lower() != ".pdf":
            continue
        pages += doc["pages"] or 0
        items += [{**i, "source_file": doc["filename"]} for i in documents.scan_pdf(_read(doc), doc["filename"])]
    conn.execute(T.delete().where(T.c.round_id == rid, T.c.source == "scan"))
    seen, now, count = set(), _now(), 0
    for item in items:
        key = (item["source_file"].casefold(), item["page"], re.sub(r"\W+", "", item["description"].casefold())[:100])
        if key in seen:
            continue
        seen.add(key)
        count += 1
        conn.execute(T.insert().values(
            id=_new_id(), round_id=rid, seq=count, source="scan", source_file=item["source_file"][:250],
            page=item["page"], description=item["description"], evidence=item["evidence"][:1500],
            confidence=item["confidence"], done=False, created_at=now))
    _renumber(conn, rid)
    _stale(conn, rid, "PLAN")
    _update(conn, rid, scanned_at=now, scan_mode="RULES_ONLY")
    _event(conn, rid, user, "scanned", extracted=count, mode="RULES_ONLY", pdf_pages=pages)
    from . import ai  # ai imports this module
    ai.start_read(conn, user, rnd, auto=True)


def add_task(conn, user: dict | None, rid: str, body: dict) -> None:
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "INTAKE_REVIEW")
    tid = _insert_task(conn, rid, "manual", (body.get("source_file") or "").strip() or "Client instruction",
                       body["page"], body["description"].strip(),
                       (body.get("evidence") or "").strip() or "Manually entered by intake reviewer")
    _stale(conn, rid, "PLAN")
    _update(conn, rid)
    _event(conn, rid, user, "task_added", task_id=tid, description=body["description"].strip())


def update_task(conn, user: dict | None, rid: str, tid: str, body: dict) -> None:
    """Intake edits wording/sheet before approval; drafting ticks a change off (or reopens it)."""
    rnd = _load(conn, user, rid, lock=True)
    task = _task(conn, rid, tid)
    if rnd["status"] == "INTAKE_REVIEW":
        _require(user, "qg.intake")
        _edit_task(conn, user, rid, task, body)
    elif rnd["status"] == "IN_PROGRESS":
        _require(user, "qg.draft")
        _tick_task(conn, user, rid, task, body)
    else:
        raise Conflict(f"Changes can't be edited while the round is at {STATUS_LABEL[rnd['status']]}.")


def _edit_task(conn, user, rid: str, task: dict, body: dict) -> None:
    if any(body.get(k) is not None for k in ("done", "note", "ai_rewrite")):
        raise Conflict("Changes can be ticked off only while drafting is in progress.")
    values = {k: body[k] for k in ("description", "page") if body.get(k) is not None}
    if "description" in values:
        values["description"] = values["description"].strip()
    if not values:
        raise Invalid("Nothing to change: send a new description or sheet number.")
    conn.execute(T.update().where(T.c.id == task["id"]).values(**values))
    _stale(conn, rid, "PLAN")
    _update(conn, rid)
    _event(conn, rid, user, "task_updated", task_id=task["id"], seq=task["seq"], **values)


NO_AI_INSTRUCTION = "This change has no AI instruction to rate."


def _ai_planned(conn, rid: str, tid: str) -> bool:
    """True when the round's AI task plan (current or out of date) has an instruction for this change."""
    payload = conn.execute(sa.select(db.ai_notes.c.payload).where(db.ai_notes.c.round_id == rid,
                                                                  db.ai_notes.c.kind == "PLAN")).scalar()
    plans = payload.get("tasks") if isinstance(payload, dict) else None
    return any(isinstance(p, dict) and p.get("task_id") == tid for p in plans or [])


def _tick_task(conn, user, rid: str, task: dict, body: dict) -> None:
    """Done: the completion note, and for a change with an AI instruction whether it needed rewriting (pilot measure
    "Task accuracy"; None for a change without one, or when the field was not sent: not answered). Reopen clears all of it."""
    if body.get("description") is not None or body.get("page") is not None:
        raise Conflict("The change list is locked once the client has approved it.")
    if body.get("done") is None:
        raise Invalid("Send done: true to tick the change off, or done: false to reopen it.")
    _, name = _who(user)
    if body["done"]:
        if _open_entries(conn, task_id=task["id"]):
            raise Conflict("Stop the timer on this change before ticking it off.")
        planned = _ai_planned(conn, rid, task["id"])
        if body.get("ai_rewrite") and not planned:
            raise Conflict(NO_AI_INSTRUCTION)
        values = {"done": True, "done_note": (body.get("note") or "").strip() or None, "done_by": name,
                  "done_at": _now(), "ai_rewrite": None if not planned or body.get("ai_rewrite") is None
                  else bool(body["ai_rewrite"])}
    else:
        values = {"done": False, "done_note": None, "done_by": None, "done_at": None, "ai_rewrite": None}
    conn.execute(T.update().where(T.c.id == task["id"]).values(**values))
    _update(conn, rid)
    _event(conn, rid, user, "task_done" if body["done"] else "task_reopened", task_id=task["id"], seq=task["seq"],
           note=values["done_note"], ai_rewrite=values["ai_rewrite"])


def delete_task(conn, user: dict | None, rid: str, tid: str) -> None:
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "INTAKE_REVIEW")
    task = _task(conn, rid, tid)
    conn.execute(T.delete().where(T.c.id == tid))
    _renumber(conn, rid)
    _stale(conn, rid, "PLAN")
    _update(conn, rid)
    _event(conn, rid, user, "task_removed", task_id=tid, seq=task["seq"], description=task["description"])


# ------------------------------------------------------------------ client approval

def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def request_approval(conn, user: dict | None, rid: str, reconciled: bool, note: str = "") -> str:
    """Send the change list to the client. Returns the approval link (shown once; only its hash is stored)."""
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "INTAKE_REVIEW")
    if not rnd["scanned_at"]:
        raise Conflict("Scan the markups before asking the client to approve the change list.")
    tasks = _tasks(conn, rid)
    if not tasks:
        raise Conflict("Add at least one change to the register before asking the client to approve.")
    if not reconciled:
        raise Conflict("Confirm that every sheet was reconciled against the markups before asking the client.")
    from . import ai
    ai.close_pending(conn, user, rid)
    token = secrets.token_urlsafe(36)
    link = f"{public_base_url()}/client/approve/{token}"
    _update(conn, rid, status="AWAITING_CLIENT_APPROVAL", reconciled=True, token_hash=_hash(token),
            token_expires_at=_now() + timedelta(days=TOKEN_DAYS), client_decided_at=None, client_comment=None)
    summary = "\n".join(f"{t['seq']}. Sheet {t['page']}: {t['description']}" for t in tasks)
    digest = hashlib.sha256(summary.encode("utf-8")).hexdigest()
    body = (f"RCN change-control approval required\nClient: {rnd['client']}\n"
            f"Job: {rnd['job_ref']} R{rnd['round_no']} - {rnd['job_name']}\nRegion: {rnd['region']}\n"
            f"Scope checksum: {digest[:16]}\n\nRequested changes:\n{summary}\n\n"
            "Please open the secure approval link and approve or reject the task list BEFORE drafting begins:\n"
            f"{link}\n\nThis link works once and expires in {TOKEN_DAYS} days.\n"
            "Approval authorises Realcognita to begin drafting. It is not a technical compliance certification.\n\n"
            f"Intake reviewer note: {note.strip()}\n")
    _notify(conn, rid, "client_approval", rnd["client_email"],
            f"ACTION REQUIRED: Approve redlines — {rnd['job_ref']} R{rnd['round_no']}", body)
    _event(conn, rid, user, "approval_requested", task_count=len(tasks), scope_sha256=digest,
           all_pages_reconciled=True, note=note.strip())
    return link


def _notify(conn, rid: str, kind: str, recipient: str, subject: str, body: str) -> None:
    """Outbox preview only: nothing is emailed. Bodies may hold the approval link, so no public route returns them."""
    conn.execute(N.insert().values(id=_new_id(), round_id=rid, kind=kind, recipient=recipient, subject=subject,
                                   body=body, status="PREVIEW", created_at=_now()))


def _by_token(conn, token: str, lock: bool = False) -> dict:
    q = sa.select(R).where(R.c.token_hash == _hash(token))
    row = conn.execute(q.with_for_update() if lock else q).mappings().first()
    if row is None:
        raise NotFound("This approval link is not valid.")
    if row["client_decided_at"] is not None or row["status"] != "AWAITING_CLIENT_APPROVAL":
        raise Conflict("A decision has already been recorded for this change list.")
    if row["token_expires_at"] is None or row["token_expires_at"] < _now():
        raise Gone("This approval link has expired.")
    return dict(row)


def client_view(conn, token: str) -> dict:
    """What the client sees: job facts and the numbered change list. No email, files, evidence or notes."""
    rnd = _by_token(conn, token)
    tasks = [{"seq": t["seq"], "page": t["page"], "source_file": t["source_file"], "description": t["description"]}
             for t in _tasks(conn, rnd["id"])]
    return {"job_ref": rnd["job_ref"], "round_no": rnd["round_no"], "client": rnd["client"],
            "job_name": rnd["job_name"], "region": rnd["region"], "due_date": _day(rnd["due_date"]),
            "expires_at": _iso(rnd["token_expires_at"]), "tasks": tasks, "state": "open"}


def client_decide(conn, token: str, approved: bool, comment: str = "") -> str:
    rnd = _by_token(conn, token, lock=True)
    comment = (comment or "").strip()
    if not approved and len(comment) < 3:
        raise Invalid("Tell us what needs to change (at least 3 characters).")
    status = "APPROVED_FOR_DRAFTING" if approved else "INTAKE_REVIEW"
    _update(conn, rnd["id"], status=status, client_decided_at=_now(), client_comment=comment or None,
            reconciled=approved)
    _event(conn, rnd["id"], None, "client_approved" if approved else "client_changes_requested",
           actor_name="Client (approval link)", comment=comment)
    return "approved" if approved else "changes_requested"


# ------------------------------------------------------------------ drafting

def start(conn, user: dict | None, rid: str) -> None:
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "APPROVED_FOR_DRAFTING")
    _update(conn, rid, status="IN_PROGRESS")
    _event(conn, rid, user, "drafting_started")


def _my_open_entry(conn, user: dict | None, task_id: str | None = None) -> dict | None:
    """The acting user's running timer (anywhere, or on one change)."""
    uid, name = _who(user)
    q = sa.select(TE).where(TE.c.stopped_at.is_(None))
    q = q.where(TE.c.user_id == uid) if uid else q.where(TE.c.user_id.is_(None), TE.c.user_name == name)
    if task_id:
        q = q.where(TE.c.task_id == task_id)
    row = conn.execute(q.with_for_update()).mappings().first()
    return dict(row) if row else None


def _running_message(conn, entry: dict) -> str:
    where = conn.execute(sa.select(T.c.seq, R.c.job_ref, R.c.round_no).select_from(T.join(R, T.c.round_id == R.c.id))
                         .where(T.c.id == entry["task_id"])).mappings().one()
    return (f"You already have a timer running on change {where['seq']} of {where['job_ref']} R{where['round_no']}. "
            "Stop it before starting another.")


def clock_start(conn, user: dict | None, rid: str, tid: str) -> None:
    """One running timer per person (by user id), on a change that is not ticked off yet."""
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "IN_PROGRESS")
    task = _task(conn, rid, tid)
    if task["done"]:
        raise Conflict("This change is already ticked off. Reopen it before timing more work.")
    uid, name = _who(user)
    conn.execute(sa.text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"quality_gate:timer:{uid or name}"})
    running = _my_open_entry(conn, user)
    if running:
        raise Conflict(_running_message(conn, running))
    eid = _new_id()
    conn.execute(TE.insert().values(id=eid, round_id=rid, task_id=tid, user_id=uid, user_name=name, started_at=_now()))
    _update(conn, rid)
    _event(conn, rid, user, "clock_started", task_id=tid, seq=task["seq"], time_entry_id=eid)


def clock_stop(conn, user: dict | None, rid: str, tid: str) -> None:
    """Stop the caller's timer on this change; minutes are rounded up and queued for RDMS (PENDING)."""
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "IN_PROGRESS")
    task = _task(conn, rid, tid)
    entry = _my_open_entry(conn, user, task_id=tid)
    if entry is None:
        raise Conflict("You have no timer running on this change.")
    now = _now()
    minutes = max(0, math.ceil((now - entry["started_at"]).total_seconds() / 60))
    conn.execute(TE.update().where(TE.c.id == entry["id"]).values(stopped_at=now, minutes=minutes))
    payload = {"schema": "rcn.quality_gate.time_entry.v1", "time_entry_id": entry["id"],
               "rdms_job_id": rnd["rdms_job_id"], "job_ref": rnd["job_ref"], "round_no": rnd["round_no"],
               "task_seq": task["seq"], "task_description": task["description"], "user": entry["user_name"],
               "user_id": entry["user_id"], "minutes": minutes, "started_at": _iso(entry["started_at"]),
               "stopped_at": _iso(now)}
    conn.execute(RS.insert().values(id=_new_id(), round_id=rid, time_entry_id=entry["id"], status="PENDING",
                                    payload=payload, created_at=now))
    _update(conn, rid)
    _event(conn, rid, user, "clock_stopped", task_id=tid, seq=task["seq"], minutes=minutes)


def add_revisions(conn, user: dict | None, rid: str, files: list[dict]) -> None:
    """A complete revised set: supersedes the previous revised files and clears the quality check."""
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "IN_PROGRESS")
    _stop_check_run(conn, user, rid)
    prepared = prepare_files(rnd["job_ref"], files, "revised files")
    conn.execute(D.update().where(D.c.round_id == rid, D.c.kind == "REVISED").values(superseded=True))
    conn.execute(C.delete().where(C.c.round_id == rid))
    _stale(conn, rid, "HANDOVER")
    _insert_docs(conn, rid, "REVISED", prepared, user)
    _update(conn, rid)
    _event(conn, rid, user, "revisions_uploaded", files=[p["filename"] for p in prepared])


REDLINE_CHECK = ("Automated visual comparison not run. Qualified checker must compare revised drawings with the "
                 "original client redlines.")


def verify(conn, user: dict | None, rid: str) -> None:
    """Quality check: replaces the checks and sends the round to the Team Leader."""
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "IN_PROGRESS")
    if _open_entries(conn, round_id=rid):
        raise Conflict("Stop every running timer before running the quality check.")
    tasks = _tasks(conn, rid)
    if not tasks or not all(t["done"] for t in tasks):
        raise Conflict("Tick off every change before running the quality check.")
    revised = _docs(conn, rid, "REVISED", current=True)
    if not revised:
        raise Conflict("Upload the revised drawings before running the quality check.")
    found = documents.checks([{"filename": d["filename"], "data": _read(d)} for d in revised],
                             rnd["client"], rnd["region"])
    originals = {d["sha256"] for d in _docs(conn, rid, "ORIGINAL")}
    found += [{"kind": "unchanged_original", "result": "REVIEW", "title": "Revised file is identical to an original",
               "explanation": f"{d['filename']} is byte-identical to an original file. Confirm whether it is "
                              "legitimately unchanged."} for d in revised if d["sha256"] in originals]
    found += [{"kind": "redline_verification", "result": "REVIEW", "task_id": t["id"],
               "title": f"Change {t['seq']}: compare with the client redline", "explanation": REDLINE_CHECK}
              for t in tasks]
    conn.execute(C.delete().where(C.c.round_id == rid))
    for n, f in enumerate(found, start=1):
        conn.execute(C.insert().values(id=_new_id(), round_id=rid, seq=n, task_id=f.get("task_id"), kind=f["kind"],
                                       result=f["result"], title=f["title"], explanation=f["explanation"]))
    _stale(conn, rid, "HANDOVER")
    _update(conn, rid, status="READY_FOR_LEAD")
    results = [f["result"] for f in found]
    _event(conn, rid, user, "verified", checks=len(found), fail=results.count("FAIL"),
           review=results.count("REVIEW"), passed=results.count("PASS"))
    from . import ai
    ai.start_check(conn, user, rnd, auto=True)


# ------------------------------------------------------------------ sign-off and close

_CLEAR_LEAD = {"lead_by": None, "lead_by_id": None, "lead_at": None, "lead_note": None}
_CLEAR_QA = {"qa_by": None, "qa_by_id": None, "qa_at": None, "qa_note": None}


def _stop_check_run(conn, user: dict | None, rid: str) -> None:
    """A round leaving sign-off review must not keep an AI check run going (opinions are written to rows that move on)."""
    from . import ai
    ai._stop_running(conn, user, rid, ai.CHECK)

def _has_fail(conn, rid: str) -> bool:
    return conn.execute(sa.select(C.c.id).where(C.c.round_id == rid, C.c.result == "FAIL").limit(1)).first() is not None


def lead_decision(conn, user: dict | None, rid: str, approved: bool, note: str = "") -> None:
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "READY_FOR_LEAD")
    note = (note or "").strip()
    if approved:
        if _has_fail(conn, rid):
            raise Conflict("Resolve the FAIL checks first: return the round to drafting, fix them and run the "
                           "quality check again.")
        uid, name = _who(user)
        _update(conn, rid, status="READY_FOR_QA", lead_by=name, lead_by_id=uid, lead_at=_now(), lead_note=note or None)
    else:
        _stop_check_run(conn, user, rid)
        _update(conn, rid, status="IN_PROGRESS", **_CLEAR_LEAD)
    _event(conn, rid, user, "lead_approved" if approved else "lead_returned", note=note)


def _check_evidence(checks: list[dict], evidence: dict[str, str]) -> dict[str, str]:
    required = {c["id"] for c in checks if c["result"] == "REVIEW"}
    given = {k: (v or "").strip() for k, v in evidence.items()}
    if set(given) - required:
        raise Conflict("QA/QC evidence was given for a check that is not under review. Reload the round and try again.")
    missing = required - set(given)
    if missing:
        raise Conflict(f"Give QA/QC evidence for every REVIEW check ({len(missing)} still missing).")
    if any(len(v) < 12 for v in given.values()):
        raise Conflict("QA/QC evidence must be at least 12 characters for each REVIEW check.")
    return given


def qa_decision(conn, user: dict | None, rid: str, approved: bool, note: str = "",
                evidence: dict[str, str] | None = None) -> None:
    """Independent QA/QC: no FAIL, evidence for every REVIEW check, and not the Team Leader who approved."""
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "READY_FOR_QA")
    note = (note or "").strip()
    if not approved:
        _stop_check_run(conn, user, rid)
        _update(conn, rid, status="IN_PROGRESS", **_CLEAR_LEAD, **_CLEAR_QA)
        _event(conn, rid, user, "qa_returned", note=note)
        return
    checks = [dict(r) for r in conn.execute(sa.select(C).where(C.c.round_id == rid)).mappings()]
    if any(c["result"] == "FAIL" for c in checks):
        raise Conflict("FAIL checks must be corrected and checked again before QA/QC sign-off.")
    uid, name = _who(user)
    if uid is not None and uid == rnd["lead_by_id"]:
        raise Conflict("QA/QC must be independent of the Team Leader who approved this round.")
    given = _check_evidence(checks, evidence or {})
    now = _now()
    for cid, text in given.items():
        conn.execute(C.update().where(C.c.id == cid).values(qa_evidence=text, qa_by=name, qa_at=now))
    _stop_check_run(conn, user, rid)
    _update(conn, rid, status="READY_TO_NOTIFY", qa_by=name, qa_by_id=uid, qa_at=now, qa_note=note or None)
    _event(conn, rid, user, "qa_approved", note=note, review_evidence=given)


def notify_client(conn, user: dict | None, rid: str, note: str = "") -> None:
    """Prepare the completion message (outbox preview). The round closes when it is recorded as sent."""
    rnd = _load(conn, user, rid, lock=True)
    _need(rnd, "READY_TO_NOTIFY")
    tasks = _tasks(conn, rid)
    summary = "\n".join(f"- Sheet {t['page']}: {t['description']} — completed" for t in tasks)
    body = ("Dear client,\n\nThe approved revision work is complete and has passed RCN team leader and QA/QC review.\n\n"
            f"Client: {rnd['client']}\nJob: {rnd['job_ref']} R{rnd['round_no']} - {rnd['job_name']}\n"
            f"Region: {rnd['region']}\nCompleted items ({len(tasks)}):\n{summary}\n\n"
            "Our QA/QC review is an internal documentation-control process; it does not substitute for statutory "
            f"certification.\nAdditional note: {(note or '').strip()}\n\nRegards,\nRealcognita")
    _notify(conn, rid, "client_completion", rnd["client_email"],
            f"Completed & QA checked — {rnd['job_ref']} R{rnd['round_no']}", body)
    _update(conn, rid)
    _event(conn, rid, user, "client_notification_prepared", note=(note or "").strip())


def mark_sent(conn, user: dict | None, rid: str, nid: str, note: str) -> None:
    """Record how a message was sent (no mail server). A sent completion message closes the round."""
    rnd = _load(conn, user, rid, lock=True)
    row = conn.execute(sa.select(N).where(N.c.id == nid, N.c.round_id == rid)).mappings().first()
    if row is None:
        raise NotFound("Message not found.")
    completion = row["kind"] == "client_completion"
    allowed = ("qg.signoff", "qg.lead") if completion else ("qg.intake", "qg.signoff", "qg.lead")
    if not identity.has_any(user, allowed):
        raise Forbidden(f"Missing permission: one of {', '.join(allowed)}")
    if completion:
        _need(rnd, "READY_TO_NOTIFY")
    if row["status"] == "SENT":
        raise Conflict("This message is already recorded as sent.")
    _, name = _who(user)
    now = _now()
    conn.execute(N.update().where(N.c.id == nid).values(status="SENT", sent_note=note.strip(), sent_by=name, sent_at=now))
    _event(conn, rid, user, "notification_sent", notification_id=nid, notification_kind=row["kind"],
           note=note.strip())
    if completion:
        _update(conn, rid, status="CLOSED", closed_at=now)
        _event(conn, rid, user, "round_closed")
    else:
        _update(conn, rid)


# ------------------------------------------------------------------ files, exports, metrics, job delete

def document_file(conn, user: dict | None, rid: str, docid: str) -> tuple[Path, str]:
    _load(conn, user, rid)
    row = conn.execute(sa.select(D).where(D.c.id == docid, D.c.round_id == rid)).mappings().first()
    if row is None:
        raise NotFound("File not found.")
    path = filestore.path_for(row["file_key"])
    if not path.is_file():
        raise NotFound("The file is no longer in the file store.")
    return path, row["filename"]


def rdms_export(conn, user: dict | None) -> list[dict]:
    """Every PENDING time entry, marked EXPORTED. A second export only holds entries queued since."""
    rows = [dict(r) for r in conn.execute(sa.select(RS).where(RS.c.status == "PENDING")
                                          .order_by(RS.c.created_at).with_for_update()).mappings()]
    if not rows:
        return []
    now = _now()
    conn.execute(RS.update().where(RS.c.id.in_([r["id"] for r in rows])).values(status="EXPORTED", exported_at=now))
    per_round: dict[str, int] = {}
    for r in rows:
        per_round[r["round_id"]] = per_round.get(r["round_id"], 0) + 1
    for round_id, n in per_round.items():
        _event(conn, round_id, user, "rdms_exported", entries=n)
    return [r["payload"] | {"entry_id": r["id"]} for r in rows]


def metrics(conn, user: dict | None) -> dict:
    rows = conn.execute(sa.select(R.c.status, R.c.closed_at)).mappings().all()
    seen = [r for r in rows if visible(user, r["status"])]
    by_status = {s: 0 for s in STATUSES}
    for r in seen:
        by_status[r["status"]] += 1
    since = _now() - timedelta(days=30)
    minutes = conn.execute(sa.select(R.c.status, sa.func.coalesce(sa.func.sum(TE.c.minutes), 0).label("m"))
                           .select_from(TE.join(R, TE.c.round_id == R.c.id))
                           .where(TE.c.stopped_at.is_not(None)).group_by(R.c.status)).mappings().all()
    return {"active": len(seen) - by_status["CLOSED"],
            "awaiting_client": by_status["AWAITING_CLIENT_APPROVAL"],
            "drafting": by_status["APPROVED_FOR_DRAFTING"] + by_status["IN_PROGRESS"],
            "awaiting_signoff": by_status["READY_FOR_LEAD"] + by_status["READY_FOR_QA"],
            "closed_30d": sum(1 for r in seen if r["status"] == "CLOSED" and r["closed_at"] and r["closed_at"] >= since),
            "minutes_captured": int(sum(m["m"] for m in minutes if visible(user, m["status"]))),
            "by_status": by_status}


def delete_job_rounds(conn, user: dict | None, job_ref: str) -> dict:
    """Remove every round of a job (rows cascade). The web deletes the returned file keys from the store."""
    ids = list(conn.execute(sa.select(R.c.id).where(R.c.job_ref == job_ref).with_for_update()).scalars())
    keys = sorted(set(conn.execute(sa.select(D.c.file_key).where(D.c.round_id.in_(ids))).scalars())) if ids else []
    if ids:
        conn.execute(R.delete().where(R.c.id.in_(ids)))
        _event(conn, None, user, "rounds_deleted", job_ref=job_ref, deleted=len(ids))
    return {"deleted": len(ids), "file_keys": keys}


# ------------------------------------------------------------------ reading

def _summary(rnd: dict, task_count: int, done_count: int) -> dict:
    return {"id": rnd["id"], "job_ref": rnd["job_ref"], "round_no": rnd["round_no"], "client": rnd["client"],
            "job_name": rnd["job_name"], "region": rnd["region"], "status": rnd["status"],
            "due_date": _day(rnd["due_date"]), "task_count": task_count, "done_count": done_count,
            "created_at": _iso(rnd["created_at"]), "updated_at": _iso(rnd["updated_at"]),
            "closed_at": _iso(rnd["closed_at"])}


def list_rounds(conn, user: dict | None, job_ref: str | None = None, status: str | None = None) -> list[dict]:
    counts = (sa.select(T.c.round_id, sa.func.count().label("n"),
                        sa.func.count().filter(T.c.done.is_(True)).label("done"))
              .group_by(T.c.round_id).subquery())
    q = (sa.select(R, sa.func.coalesce(counts.c.n, 0).label("n"), sa.func.coalesce(counts.c.done, 0).label("done"))
         .outerjoin(counts, counts.c.round_id == R.c.id).order_by(R.c.updated_at.desc()))
    if job_ref:
        q = q.where(R.c.job_ref == job_ref)
    if status:
        q = q.where(R.c.status == status)
    return [_summary(dict(r), r["n"], r["done"]) for r in conn.execute(q).mappings() if visible(user, r["status"])]


def _open_entries(conn, round_id: str | None = None, task_id: str | None = None) -> list[dict]:
    q = sa.select(TE).where(TE.c.stopped_at.is_(None))
    if round_id:
        q = q.where(TE.c.round_id == round_id)
    if task_id:
        q = q.where(TE.c.task_id == task_id)
    return [dict(r) for r in conn.execute(q).mappings()]


def detail(conn, user: dict | None, rid: str) -> dict:
    rnd = _load(conn, user, rid)
    tasks = _tasks(conn, rid)
    entries = [dict(r) for r in conn.execute(sa.select(TE).where(TE.c.round_id == rid)
                                             .order_by(TE.c.started_at.desc())).mappings()]
    docs = _docs(conn, rid)
    checks = [dict(r) for r in conn.execute(sa.select(C).where(C.c.round_id == rid).order_by(C.c.seq)).mappings()]
    notes = [dict(r) for r in conn.execute(sa.select(N).where(N.c.round_id == rid)
                                           .order_by(N.c.created_at.desc())).mappings()]
    events = [dict(r) for r in conn.execute(sa.select(EV).where(EV.c.round_id == rid)
                                            .order_by(EV.c.id.desc()).limit(100)).mappings()]
    uid, _ = _who(user)
    seq_of = {t["id"]: t["seq"] for t in tasks}
    out = _summary(rnd, len(tasks), sum(t["done"] for t in tasks))
    out |= {
        "client_email": rnd["client_email"], "rdms_job_id": rnd["rdms_job_id"], "ai_consent_scope": rnd["ai_consent_scope"],
        "scan_mode": rnd["scan_mode"], "scanned_at": _iso(rnd["scanned_at"]), "reconciled": rnd["reconciled"],
        "scan_note": SCAN_NOTE if rnd["scanned_at"] else None,
        "created_by": rnd["created_by"], "closed_at": _iso(rnd["closed_at"]), "follows_missed": rnd["follows_missed"],
        "approval_expires_at": _iso(rnd["token_expires_at"]) if rnd["status"] == "AWAITING_CLIENT_APPROVAL" else None,
        "client_decided_at": _iso(rnd["client_decided_at"]), "client_comment": rnd["client_comment"],
        "minutes_total": sum(e["minutes"] or 0 for e in entries),
        "documents": [_doc_out(d) for d in docs],
        "tasks": [_task_out(t, entries, uid) for t in tasks],
        "checks": [_check_out(c, seq_of) for c in checks],
        "notifications": [_note_out(n) for n in notes],
        "time_entries": [_entry_out(e, seq_of) for e in entries],
        "events": [{"id": e["id"], "ts": _iso(e["ts"]), "actor_id": e["actor_id"], "actor_name": e["actor_name"],
                    "kind": e["kind"], "detail": e["detail"]} for e in events],
        "lead": _signoff(rnd, "lead"),
        "qa": _signoff(rnd, "qa"),
    }
    from . import ai
    out["ai"] = ai.round_ai(conn, rnd)
    out["checklist"] = checklist(rnd, tasks, entries, docs, checks, notes)
    return out


def _signoff(rnd: dict, who: str) -> dict | None:
    if not rnd[f"{who}_at"]:
        return None
    return {"by": rnd[f"{who}_by"], "by_id": rnd[f"{who}_by_id"], "at": _iso(rnd[f"{who}_at"]),
            "note": rnd[f"{who}_note"]}


def _doc_out(d: dict) -> dict:
    return {"id": d["id"], "kind": d["kind"], "filename": d["filename"], "sha256": d["sha256"], "size": d["size"],
            "pages": d["pages"], "superseded": d["superseded"], "uploaded_by": d["uploaded_by"],
            "uploaded_at": _iso(d["uploaded_at"])}


def _task_out(t: dict, entries: list[dict], uid: str | None) -> dict:
    mine = [e for e in entries if e["task_id"] == t["id"]]
    running = [e for e in mine if e["stopped_at"] is None]
    return {"id": t["id"], "seq": t["seq"], "source": t["source"], "source_file": t["source_file"],
            "page": t["page"], "description": t["description"], "evidence": t["evidence"],
            "confidence": t["confidence"], "done": t["done"], "done_note": t["done_note"], "done_by": t["done_by"],
            "done_at": _iso(t["done_at"]), "ai_rewrite": t["ai_rewrite"], "running": bool(running),
            "running_since": _iso(min(e["started_at"] for e in running)) if running else None,
            "running_mine": any(e["user_id"] == uid for e in running),
            "minutes": sum(e["minutes"] or 0 for e in mine)}


def _check_out(c: dict, seq_of: dict) -> dict:
    return {"id": c["id"], "task_id": c["task_id"], "task_seq": seq_of.get(c["task_id"]), "kind": c["kind"],
            "result": c["result"], "title": c["title"], "explanation": c["explanation"],
            "qa_evidence": c["qa_evidence"], "qa_by": c["qa_by"], "qa_at": _iso(c["qa_at"]),
            "ai_result": c["ai_result"], "ai_explanation": c["ai_explanation"], "ai_evidence": c["ai_evidence"],
            "ai_model": c["ai_model"], "ai_compared": c["ai_compared"], "ai_at": _iso(c["ai_at"]),
            "ai_knowledge": c["ai_knowledge"]}


def _note_out(n: dict) -> dict:
    return {"id": n["id"], "kind": n["kind"], "recipient": n["recipient"], "subject": n["subject"], "body": n["body"],
            "status": n["status"], "sent_note": n["sent_note"], "sent_by": n["sent_by"], "sent_at": _iso(n["sent_at"]),
            "created_at": _iso(n["created_at"])}


def _entry_out(e: dict, seq_of: dict) -> dict:
    return {"id": e["id"], "task_id": e["task_id"], "task_seq": seq_of.get(e["task_id"]), "user_id": e["user_id"],
            "user_name": e["user_name"], "started_at": _iso(e["started_at"]), "stopped_at": _iso(e["stopped_at"]),
            "minutes": e["minutes"]}


def checklist(rnd: dict, tasks: list, entries: list, docs: list, checks: list, notes: list) -> list[dict]:
    """The gates for the current status, in v0.4's order: [{key, label, done}]."""
    s = rnd["status"]
    if s == "INTAKE_REVIEW":
        items = [("scanned", "Scan the markups", bool(rnd["scanned_at"])),
                 ("tasks", "At least one change in the register", bool(tasks)),
                 ("reconciled", "Every sheet reconciled", False)]
    elif s == "AWAITING_CLIENT_APPROVAL":
        items = [("sent", "Change list sent to the client", True),
                 ("client", "Client approves the change list", False)]
    elif s == "APPROVED_FOR_DRAFTING":
        items = [("client", "Client approved the change list", True),
                 ("started", "Start drafting", False)]
    elif s == "IN_PROGRESS":
        items = [("tasks_done", "Every change ticked off", bool(tasks) and all(t["done"] for t in tasks)),
                 ("timers", "No timers running", not any(e["stopped_at"] is None for e in entries)),
                 ("revised", "Revised drawings uploaded",
                  any(d["kind"] == "REVISED" and not d["superseded"] for d in docs))]
    elif s == "READY_FOR_LEAD":
        items = [("no_fail", "No FAIL checks", not any(c["result"] == "FAIL" for c in checks)),
                 ("lead", "Team Leader approves the round", False)]
    elif s == "READY_FOR_QA":
        items = [("no_fail", "No FAIL checks", not any(c["result"] == "FAIL" for c in checks)),
                 ("evidence", "QA/QC evidence for every REVIEW check", False),
                 ("qa", "QA/QC approves, independent of the Team Leader", False)]
    elif s == "READY_TO_NOTIFY":
        items = [("message", "Completion message prepared", any(n["kind"] == "client_completion" for n in notes)),
                 ("sent", "Record how the message was sent", False)]
    else:
        items = [("sent", "Completion message recorded as sent", True)]
    return [{"key": k, "label": label, "done": done} for k, label, done in items]
