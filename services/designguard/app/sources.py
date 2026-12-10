"""Source register: the official documents rules are taken from, with edition and status (current / superseded).

Seeded from rules/sources.json (missing ids only; edits made in the app are never overwritten). `by` is
{"id": str | None, "name": str}. Errors: ValueError (422), LookupError (404), StateError (409).
"""
import json
import os
import re
from datetime import date, datetime, timezone
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert

from . import activity
from .config import SOURCES_FILE, STATES
from .db import get_engine, sources as t

ID = re.compile(r"^[a-z0-9][a-z0-9-]{1,79}$")
STATUSES = ("current", "superseded")
JURISDICTIONS = ("national", *STATES)
REQUIRED = ("title", "issuer", "jurisdiction", "edition")
EDITABLE = (*REQUIRED, "published_on", "in_force_from", "url", "notes")
MAX_LEN = {"title": 200, "issuer": 200, "edition": 200, "url": 500, "notes": 2000}
DATES = ("published_on", "in_force_from")
SEED_BY = {"id": None, "name": "Source register seed"}


class StateError(Exception):
    """The source is not in a state that allows this action (409)."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _public(row) -> dict:
    return {k: v.isoformat() if isinstance(v, (date, datetime)) else v for k, v in dict(row._mapping).items()}


def _check_field(k: str, v):
    """The cleaned value of one editable field."""
    if k in DATES:
        if v in (None, ""):
            return None
        try:
            return date.fromisoformat(v)
        except (TypeError, ValueError):
            raise ValueError(f"{k} must be a date as YYYY-MM-DD.")
    if k == "url":
        if v in (None, ""):
            return None
        if not isinstance(v, str) or not v.startswith(("https://", "http://")) or len(v) > MAX_LEN["url"]:
            raise ValueError("url must start with https:// or http:// (at most 500 characters).")
        return v
    if k == "jurisdiction":
        if v not in JURISDICTIONS:
            raise ValueError(f"jurisdiction must be one of {', '.join(JURISDICTIONS)}.")
        return v
    if not isinstance(v, str) or (k != "notes" and not v.strip()):
        raise ValueError(f"'{k}' must be {'text' if k == 'notes' else 'non-empty text'}.")
    if len(v) > MAX_LEN[k]:
        raise ValueError(f"'{k}' must be at most {MAX_LEN[k]} characters.")
    return v.strip()


def _clean(data: dict, keys: tuple) -> dict:
    unknown = [k for k in data if k not in keys]
    if unknown:
        raise ValueError(f"Unknown field(s): {', '.join(unknown)}. Allowed: {', '.join(keys)}.")
    return {k: _check_field(k, v) for k, v in data.items()}


def _check_new(data: dict, extra: tuple = ()) -> dict:
    """A complete new source (id + required fields); `extra` are keys only the seed may set."""
    data = dict(data)
    sid = data.pop("id", None)
    if not isinstance(sid, str) or not ID.match(sid):
        raise ValueError("id must be 2-80 lower-case letters, digits and hyphens, starting with a letter or digit.")
    fixed = {k: data.pop(k) for k in extra if k in data}
    missing = [k for k in REQUIRED if not data.get(k)]
    if missing:
        raise ValueError(f"Required: {', '.join(missing)}.")
    return {"id": sid, "notes": "", **_clean(data, EDITABLE), **fixed}


def _name(by: dict) -> str:
    name = (by.get("name") or "").strip()
    if not name:
        raise ValueError("A name is required.")
    return name


def _record(text: str, by: dict) -> None:
    activity.record("source_change", text, actor={"id": by.get("id"), "name": by["name"]})


def _row(conn, sid: str, lock: bool = False):
    q = sa.select(t).where(t.c.id == sid)
    row = conn.execute(q.with_for_update() if lock else q).first()
    if row is None:
        raise LookupError(f"Source {sid} not found")
    return row


def list_sources() -> list[dict]:
    with get_engine().connect() as conn:
        return [_public(r) for r in conn.execute(sa.select(t).order_by(t.c.id)).all()]


def fetch_all() -> dict[str, dict]:
    """Every source keyed by id; empty when there is no database (offline scripts)."""
    if not os.environ.get("DG_DATABASE_URL"):
        return {}
    return {s["id"]: s for s in list_sources()}


def get(sid: str) -> dict:
    with get_engine().connect() as conn:
        return _public(_row(conn, sid))


def exists(sid: str) -> bool:
    with get_engine().connect() as conn:
        return conn.execute(sa.select(t.c.id).where(t.c.id == sid)).first() is not None


def create(data: dict, by: dict) -> dict:
    name, values = _name(by), _check_new(data)
    with get_engine().begin() as conn:
        res = conn.execute(insert(t).values(**values, status="current", created_at=_now(), created_by=name)
                           .on_conflict_do_nothing(index_elements=["id"]).returning(*t.c)).first()
    if res is None:
        raise ValueError(f"Source {values['id']} already exists.")
    _record(f"{name} added source {values['id']} ({values['title']}, {values['edition']})", by)
    return _public(res)


def _cited(sid: str) -> bool:
    """Whether any rule (library file or rule version) cites this source."""
    from . import rules  # rules imports this module
    return any(r.get("source_id") == sid for r in rules.load_all())


def update(sid: str, changes: dict, by: dict) -> dict:
    name = _name(by)
    if not changes:
        raise ValueError("Nothing to change.")
    values = _clean(changes, EDITABLE)
    for k in REQUIRED:
        if k in values and not values[k]:
            raise ValueError(f"'{k}' must be non-empty text.")
    with get_engine().begin() as conn:
        current = _row(conn, sid, lock=True)
        if "edition" in values and values["edition"] != current.edition and _cited(sid):
            raise StateError("A rule cites this source, so its edition cannot be edited in place. "
                             "Add the new edition as a new source and mark this one superseded.")
        res = conn.execute(t.update().where(t.c.id == sid).values(**values, updated_at=_now(), updated_by=name)
                           .returning(*t.c)).one()
    _record(f"{name} edited source {sid} ({', '.join(values)})", by)
    return _public(res)


def mark_checked(sid: str, by: dict) -> dict:
    name = _name(by)
    with get_engine().begin() as conn:
        _row(conn, sid, lock=True)
        res = conn.execute(t.update().where(t.c.id == sid).values(checked_on=date.today(), checked_by=name)
                           .returning(*t.c)).one()
    _record(f"{name} checked source {sid} against the issuer's current edition", by)
    return _public(res)


def supersede(sid: str, by: dict, superseded_by: str, note: str) -> dict:
    """Mark a source replaced. Rules citing it turn stale (treated as drafts) until re-pointed and re-validated."""
    name = _name(by)
    if not note or not note.strip():
        raise ValueError("A note is required.")
    if superseded_by == sid:
        raise ValueError("A source cannot supersede itself.")
    with get_engine().begin() as conn:
        row = _row(conn, sid, lock=True)
        if row.status == "superseded":
            raise StateError(f"Source {sid} is already superseded.")
        try:
            _row(conn, superseded_by)
        except LookupError:
            raise ValueError(f"Source {superseded_by} is not in the register.")
        notes = f"{row.notes}\n" if row.notes else ""
        res = conn.execute(t.update().where(t.c.id == sid).values(
            status="superseded", superseded_by=superseded_by, updated_at=_now(), updated_by=name,
            notes=f"{notes}{date.today().isoformat()} superseded by {superseded_by}: {note.strip()}").returning(*t.c)).one()
    _record(f"{name} marked source {sid} superseded by {superseded_by}", by)
    return _public(res)


def _check_seed(items: list) -> list[dict]:
    if not isinstance(items, list):
        raise ValueError("sources.json must be a list of sources.")
    out = [_check_new(i, extra=("status", "superseded_by")) for i in items]
    ids = {s["id"] for s in out}
    for s in out:
        if s.get("status", "current") not in STATUSES:
            raise ValueError(f"Seed source {s['id']}: status must be one of {', '.join(STATUSES)}.")
        ref = s.get("superseded_by")
        if (s.get("status") == "superseded") != bool(ref):
            raise ValueError(f"Seed source {s['id']}: a superseded source needs superseded_by, a current one none.")
        if ref and ref not in ids and not exists(ref):
            raise ValueError(f"Seed source {s['id']}: superseded_by {ref} is not in the register.")
    return out


def seed(path: Path = SOURCES_FILE) -> int:
    """Insert the seed file's sources whose ids are missing; returns how many were added."""
    items = _check_seed(json.loads(Path(path).read_text(encoding="utf-8")))
    added = []
    with get_engine().begin() as conn:
        for s in items:
            res = conn.execute(insert(t).values(**{"status": "current", **s}, created_at=_now(), created_by=SEED_BY["name"])
                               .on_conflict_do_nothing(index_elements=["id"]).returning(t.c.id)).first()
            if res:
                added.append(res.id)
    if added:
        _record(f"Added {len(added)} source(s) from the seed file: {', '.join(added)}", SEED_BY)
    return len(added)
