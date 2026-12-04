"""Activity log (audit trail): one JSON line per user action, read newest first.

Prototype: a local JSONL file; every entry's actor is "Local session" until Entra ID sign-in exists.
Production: a PostgreSQL table with the signed-in user (backlog item 1).
"""
import json
import os
import threading
from datetime import datetime
from pathlib import Path

from .config import DATA_DIR

_lock = threading.Lock()
ACTOR = "Local session"


def _log() -> Path:
    return Path(os.getenv("DG_ACTIVITY_LOG") or DATA_DIR.parent / "activity.jsonl")


def record(kind: str, text: str, project: dict | None = None, **extra) -> dict:
    p = project or {}
    entry = {"ts": datetime.now().isoformat(timespec="seconds"), "actor": ACTOR, "kind": kind, "text": text,
             "project_id": p.get("id"), "project": p.get("name") or p.get("address") or None, **extra}
    log = _log()
    log.parent.mkdir(parents=True, exist_ok=True)
    with _lock, log.open("a", encoding="utf-8") as f:
        f.write(json.dumps(entry) + "\n")
    return entry


def recent(limit: int = 100) -> list[dict]:
    log = _log()
    if not log.exists():
        return []
    out = []
    for line in reversed(log.read_text(encoding="utf-8").splitlines()[-limit:]):
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out
