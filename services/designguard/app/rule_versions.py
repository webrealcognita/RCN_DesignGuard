"""Rule review and validation: versions of a rule's editable fields, layered over the library JSON files.

Flow: propose (draft) -> submit (reviewed) -> validate (validated; earlier validated -> superseded); reject returns to draft.
One open (draft/reviewed) version per rule. A rule is only ever validated by a named human who did not write the edit.
`by` is {"id": str | None, "name": str}. Errors: ValueError (422), LookupError (404), StateError (409), PermissionError (403).
"""
import logging
import math
import os
from datetime import date, datetime, timezone

import sqlalchemy as sa

from .db import get_engine, rule_versions as t

EDITABLE = ("title", "value", "clause", "source", "corrective_action", "severity")
SEVERITIES = ("high", "medium", "low")
OPEN = ("draft", "reviewed")
MAX_LEN = {"title": 200, "clause": 1000, "source": 1000, "corrective_action": 1000}
log = logging.getLogger(__name__)


class StateError(Exception):
    """The version is not in a state that allows this action (409)."""


def editable_for(rule: dict) -> list[str]:
    numeric = isinstance(rule.get("value"), (int, float)) and not isinstance(rule.get("value"), bool)
    return [f for f in EDITABLE if f != "value" or numeric]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(v):
    return v.isoformat() if isinstance(v, (date, datetime)) else v


def _dict(row) -> dict:
    return dict(row._mapping)


def _public(row) -> dict:
    return {k: _iso(v) for k, v in _dict(row).items()}


def _entry(by: dict, action: str, note: str = "", **extra) -> dict:
    return {"at": _now().isoformat(timespec="seconds"), "by": by["name"], "by_id": by.get("id"), "action": action,
            "note": note, **extra}


def _before(log_entries: list[dict]) -> dict:
    """Each changed field's value before this version touched it (the first proposal that changed it wins)."""
    out: dict = {}
    for e in log_entries:
        for k, v in (e.get("before") or {}).items():
            out.setdefault(k, v)
    return out


def _is_person(name: str | None, uid: str | None, by: dict) -> bool:
    if uid and by.get("id"):
        return uid == by["id"]
    return (name or "").strip().lower() == by["name"].strip().lower()


def _authors(row) -> list[tuple[str | None, str | None]]:
    """Everyone whose content is in this version: its creator and anyone who edited it in place."""
    return [(row.created_by, row.created_by_id)] + [(e.get("by"), e.get("by_id")) for e in row.log if e["action"] == "propose"]


def _lock(conn, library_id: str, rule_id: str) -> None:
    """Serialise writers of one rule (also covers the first version, when there is no row to lock)."""
    conn.execute(sa.text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"rule_versions:{library_id}:{rule_id}"})


def _rows(conn, library_id: str, rule_id: str):
    return conn.execute(sa.select(t).where(t.c.library_id == library_id, t.c.rule_id == rule_id)
                        .order_by(t.c.version.desc()).with_for_update()).all()


def _version(conn, library_id: str, rule_id: str, version: int):
    row = next((r for r in _rows(conn, library_id, rule_id) if r.version == version), None)
    if row is None:
        raise LookupError(f"Version {version} of {rule_id} not found")
    return row


def _save(conn, row, **values) -> dict:
    return _public(conn.execute(t.update().where(t.c.id == row.id).values(**values).returning(*t.c)).one())


def _in_effect(r, today: date) -> bool:
    return r["status"] == "validated" and (r["effective_from"] is None or r["effective_from"] <= today)


def history(library_id: str, rule_id: str, today: date | None = None) -> list[dict]:
    """Newest first. A validated version that a newer in-effect validated version has replaced reads as superseded."""
    today = today or date.today()
    with get_engine().connect() as conn:
        rows = [_dict(r) for r in conn.execute(sa.select(t).where(t.c.library_id == library_id, t.c.rule_id == rule_id)
                                               .order_by(t.c.version.desc())).all()]
    newest_live = next((r["version"] for r in rows if _in_effect(r, today)), None)
    out = []
    for r in rows:
        if r["status"] == "validated" and newest_live is not None and r["version"] < newest_live:
            r = {**r, "status": "superseded"}
        out.append({k: _iso(v) for k, v in r.items()} | {"before": _before(r["log"])})
    return out


def _check_changes(base: dict, changes: dict, note: str) -> None:
    if not note or not note.strip():
        raise ValueError("A change note is required.")
    if not changes:
        raise ValueError("Nothing to change.")
    allowed = editable_for(base)
    for k, v in changes.items():
        if k not in EDITABLE:
            raise ValueError(f"'{k}' cannot be edited. Editable fields: {', '.join(EDITABLE)}.")
        if k not in allowed:
            raise ValueError("'value' can only be edited on rules that already have a numeric value.")
        if k == "value" and (not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v)):
            raise ValueError("'value' must be a finite number.")
        if k == "severity" and v not in SEVERITIES:
            raise ValueError(f"severity must be one of {', '.join(SEVERITIES)}.")
        if k not in ("value", "severity") and (not isinstance(v, str) or not v.strip()):
            raise ValueError(f"'{k}' must be non-empty text.")
        if k in MAX_LEN and len(v) > MAX_LEN[k]:
            raise ValueError(f"'{k}' must be at most {MAX_LEN[k]} characters.")


def _parse_date(v: str | None) -> date | None:
    if v in (None, ""):
        return None
    try:
        return date.fromisoformat(v)
    except (TypeError, ValueError):
        raise ValueError("effective_from must be a date as YYYY-MM-DD.")


_UNSET = object()


def propose(library_id: str, rule_id: str, base: dict, changes: dict, note: str, by: dict,
            effective_from=_UNSET) -> dict:
    """`fields` is the full set of overridden fields (a snapshot, carried from the live version); `before` in the log
    records only what this version changed. An explicit `effective_from=None` clears the date; omitting it keeps it."""
    _check_changes(base, changes, note)
    eff, note = _parse_date(None if effective_from is _UNSET else effective_from), note.strip()
    today = date.today()
    with get_engine().begin() as conn:
        _lock(conn, library_id, rule_id)
        rows = _rows(conn, library_id, rule_id)
        open_row = next((r for r in rows if r.status in OPEN), None)
        if open_row:
            seen = _before(open_row.log)
            before = {k: base.get(k) for k in changes if k not in seen}
            return _save(conn, open_row, fields={**open_row.fields, **changes}, status="draft", note=note,
                         effective_from=open_row.effective_from if effective_from is _UNSET else eff,
                         reviewed_by=None, reviewed_at=None,
                         log=[*open_row.log, _entry(by, "propose", note, before=before)])
        before = {k: base.get(k) for k in changes}
        live = next((r for r in rows if _in_effect(_dict(r), today)), None)
        carried = dict(live.fields) if live else {}
        return _public(conn.execute(t.insert().values(
            library_id=library_id, rule_id=rule_id, version=(rows[0].version + 1) if rows else 1, fields={**carried, **changes},
            status="draft", effective_from=eff, note=note, log=[_entry(by, "propose", note, before=before)],
            created_by=by["name"], created_by_id=by.get("id"), created_at=_now()).returning(*t.c)).one())


def _open_version(conn, library_id: str, rule_id: str, version: int, action: str, allowed: tuple):
    _lock(conn, library_id, rule_id)
    row = _version(conn, library_id, rule_id, version)
    if row.status not in allowed:
        raise StateError(f"Version {version} is {row.status}; it cannot be {action} now.")
    return row


def _check_seen(row, expected_log: int | None) -> None:
    """The user acted on a version as they saw it: refuse if it was edited since (the log only ever grows)."""
    if expected_log is not None and expected_log != len(row.log):
        raise StateError("This change was edited after you opened it. Reload to see the latest.")


def submit(library_id: str, rule_id: str, version: int, by: dict, expected_log: int | None = None) -> dict:
    with get_engine().begin() as conn:
        row = _open_version(conn, library_id, rule_id, version, "submitted", ("draft",))
        _check_seen(row, expected_log)
        return _save(conn, row, status="reviewed", reviewed_by=by["name"], reviewed_at=_now(),
                     log=[*row.log, _entry(by, "submit")])


def _wrote_content(row, by: dict) -> bool:
    return any(_is_person(n, i, by) for n, i in _authors(row))


def validate(library_id: str, rule_id: str, version: int, by: dict, today: date | None = None,
             expected_log: int | None = None) -> dict:
    if not by.get("name", "").strip():
        raise ValueError("A named validator is required.")
    with get_engine().begin() as conn:
        row = _open_version(conn, library_id, rule_id, version, "validated", ("reviewed",))
        _check_seen(row, expected_log)
        if _wrote_content(row, by):
            raise PermissionError("The validator must be a different person from everyone who wrote or edited this version.")
        today = today or date.today()
        if row.effective_from is None or row.effective_from <= today:
            # Takes effect now: it replaces every earlier validated version. A future-dated one leaves the live version alone.
            conn.execute(t.update().where(t.c.library_id == library_id, t.c.rule_id == rule_id, t.c.status == "validated",
                                          t.c.version < row.version).values(status="superseded"))
        return _save(conn, row, status="validated", validated_by=by["name"], validated_by_id=by.get("id"),
                     validated_on=today, log=[*row.log, _entry(by, "validate")])


def reject(library_id: str, rule_id: str, version: int, by: dict, note: str, expected_log: int | None = None) -> dict:
    if not note or not note.strip():
        raise ValueError("A reason is required to reject.")
    with get_engine().begin() as conn:
        row = _open_version(conn, library_id, rule_id, version, "rejected", OPEN)
        _check_seen(row, expected_log)
        return _save(conn, row, status="draft", reviewed_by=None, reviewed_at=None,
                     log=[*row.log, _entry(by, "reject", note.strip())])


def fetch_current() -> dict[tuple[str, str], list[dict]]:
    """Every rule's draft, reviewed and validated versions in one query, newest first, keyed (library_id, rule_id)."""
    if not os.environ.get("DG_DATABASE_URL"):
        # Offline scripts (scripts/accuracy.py) run without a database: score against the library files alone.
        log.warning("DG_DATABASE_URL not set: rule versions are not applied, library files only")
        return {}
    with get_engine().connect() as conn:
        rows = conn.execute(sa.select(t).where(t.c.status != "superseded").order_by(t.c.version.desc())).all()
    out: dict[tuple[str, str], list[dict]] = {}
    for r in rows:
        out.setdefault((r.library_id, r.rule_id), []).append(_dict(r))
    return out


def overlay(rule: dict, library_id: str, today: date, rows: list[dict] | None = None) -> dict:
    """The rule the engine must use. `rows` are this rule's current versions (fetched here when omitted)."""
    if rows is None:
        rows = fetch_current().get((library_id, rule["id"]), [])
    rows = sorted(rows, key=lambda r: r["version"], reverse=True)
    open_row = next((r for r in rows if r["status"] in OPEN), None)
    out = {**rule, "rule_version": None, "open_version": open_row["version"] if open_row else None}
    live = next((r for r in rows if r["status"] == "validated"
                 and (r["effective_from"] is None or r["effective_from"] <= today)), None)
    if live:
        return {**out, **live["fields"], "validated": True, "validated_by": live["validated_by"],
                "validated_on": _iso(live["validated_on"]), "rule_version": live["version"]}
    if rule.get("validated"):
        return out
    if open_row:
        return {**out, **open_row["fields"], "validated": False}
    return out
