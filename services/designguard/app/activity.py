"""Activity log (audit trail): one row per user action in designguard.activity, read newest first.

The actor is "Local session" unless the caller passes the signed-in user as {"id", "name"}.
"""
from datetime import datetime, timezone

import sqlalchemy as sa

from .db import activity as t, get_engine

ACTOR = "Local session"


def _entry(row) -> dict:
    return {"ts": row.ts.astimezone().isoformat(timespec="seconds"), "actor": row.actor_name, "actor_id": row.actor_id,
            "kind": row.kind, "text": row.text, "project_id": row.project_id, "project": row.project,
            "job_ref": row.job_ref, **row.extra}


def record(kind: str, text: str, project: dict | None = None, actor: dict | None = None, **extra) -> dict:
    p, a = project or {}, actor or {}
    with get_engine().begin() as conn:
        row = conn.execute(t.insert().values(
            ts=datetime.now(timezone.utc), actor_id=a.get("id"), actor_name=a.get("name") or ACTOR, kind=kind, text=text,
            project_id=p.get("id"), project=p.get("name") or p.get("address") or None, job_ref=p.get("job_ref"),
            extra=extra).returning(*t.c)).one()
    return _entry(row)


def recent(limit: int = 100) -> list[dict]:
    with get_engine().connect() as conn:
        rows = conn.execute(sa.select(t).order_by(t.c.ts.desc(), t.c.id.desc()).limit(limit)).all()
    return [_entry(r) for r in rows]
