"""Rule review and validation: versions of a rule's editable fields, layered over the library JSON files.

Flow: propose (draft) -> submit (reviewed) -> validate (validated; earlier validated -> superseded); reject returns to draft.
One open (draft/reviewed) version per rule. A rule is only ever validated by a named human who did not write the edit.
`by` is {"id": str | None, "name": str}. Errors: ValueError (422), LookupError (404), StateError (409), PermissionError (403).
"""
from datetime import date, datetime, timezone

import sqlalchemy as sa

from .db import get_engine, rule_versions as t

EDITABLE = ("title", "value", "clause", "source", "corrective_action", "severity")
SEVERITIES = ("high", "medium", "low")
OPEN = ("draft", "reviewed")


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


def _entry(by: dict, action: str, note: str = "") -> dict:
    return {"at": _now().isoformat(timespec="seconds"), "by": by["name"], "action": action, "note": note}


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


def history(library_id: str, rule_id: str) -> list[dict]:
    with get_engine().connect() as conn:
        rows = conn.execute(sa.select(t).where(t.c.library_id == library_id, t.c.rule_id == rule_id)
                            .order_by(t.c.version.desc())).all()
    return [_public(r) for r in rows]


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
        if k == "value" and (not isinstance(v, (int, float)) or isinstance(v, bool)):
            raise ValueError("'value' must be a number.")
        if k == "severity" and v not in SEVERITIES:
            raise ValueError(f"severity must be one of {', '.join(SEVERITIES)}.")
        if k not in ("value", "severity") and (not isinstance(v, str) or not v.strip()):
            raise ValueError(f"'{k}' must be non-empty text.")


def _parse_date(v: str | None) -> date | None:
    if v in (None, ""):
        return None
    try:
        return date.fromisoformat(v)
    except (TypeError, ValueError):
        raise ValueError("effective_from must be a date as YYYY-MM-DD.")


def propose(library_id: str, rule_id: str, base: dict, changes: dict, note: str, by: dict,
            effective_from: str | None = None) -> dict:
    _check_changes(base, changes, note)
    eff, note = _parse_date(effective_from), note.strip()
    with get_engine().begin() as conn:
        _lock(conn, library_id, rule_id)
        rows = _rows(conn, library_id, rule_id)
        open_row = next((r for r in rows if r.status in OPEN), None)
        if open_row:
            return _save(conn, open_row, fields={**open_row.fields, **changes}, status="draft", note=note, effective_from=eff,
                         reviewed_by=None, reviewed_at=None, log=[*open_row.log, _entry(by, "propose", note)])
        fields = {k: base[k] for k in editable_for(base) if k in base} | changes
        return _public(conn.execute(t.insert().values(
            library_id=library_id, rule_id=rule_id, version=(rows[0].version + 1) if rows else 1, fields=fields,
            status="draft", effective_from=eff, note=note, log=[_entry(by, "propose", note)],
            created_by=by["name"], created_by_id=by.get("id"), created_at=_now()).returning(*t.c)).one())


def _open_version(conn, library_id: str, rule_id: str, version: int, action: str, allowed: tuple):
    _lock(conn, library_id, rule_id)
    row = _version(conn, library_id, rule_id, version)
    if row.status not in allowed:
        raise StateError(f"Version {version} is {row.status}; it cannot be {action} now.")
    return row


def submit(library_id: str, rule_id: str, version: int, by: dict) -> dict:
    with get_engine().begin() as conn:
        row = _open_version(conn, library_id, rule_id, version, "submitted", ("draft",))
        return _save(conn, row, status="reviewed", reviewed_by=by["name"], reviewed_at=_now(),
                     log=[*row.log, _entry(by, "submit")])


def _same_person(row, by: dict) -> bool:
    if row.created_by_id and by.get("id"):
        return row.created_by_id == by["id"]
    return row.created_by.strip().lower() == by["name"].strip().lower()


def validate(library_id: str, rule_id: str, version: int, by: dict, today: date | None = None) -> dict:
    if not by.get("name", "").strip():
        raise ValueError("A named validator is required.")
    with get_engine().begin() as conn:
        row = _open_version(conn, library_id, rule_id, version, "validated", ("reviewed",))
        if _same_person(row, by):
            raise PermissionError("The validator must be a different person from the one who wrote the edit.")
        conn.execute(t.update().where(t.c.library_id == library_id, t.c.rule_id == rule_id, t.c.status == "validated")
                     .values(status="superseded"))
        return _save(conn, row, status="validated", validated_by=by["name"], validated_by_id=by.get("id"),
                     validated_on=today or date.today(), log=[*row.log, _entry(by, "validate")])


def reject(library_id: str, rule_id: str, version: int, by: dict, note: str) -> dict:
    if not note or not note.strip():
        raise ValueError("A reason is required to reject.")
    with get_engine().begin() as conn:
        row = _open_version(conn, library_id, rule_id, version, "rejected", OPEN)
        return _save(conn, row, status="draft", reviewed_by=None, reviewed_at=None,
                     log=[*row.log, _entry(by, "reject", note.strip())])


def fetch_current() -> dict[tuple[str, str], list[dict]]:
    """Every rule's draft, reviewed and validated versions in one query, newest first, keyed (library_id, rule_id)."""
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
