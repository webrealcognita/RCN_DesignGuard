"""Small shared helpers: errors with an HTTP status, ids, time, the acting person, history lines."""
import uuid
from datetime import datetime, timezone

from . import db


class Problem(Exception):
    def __init__(self, status: int, msg: str):
        super().__init__(msg)
        self.status, self.msg = status, msg


STALE = "Someone else changed this since you opened it. Reload and try again."


def new_id() -> str:
    return uuid.uuid4().hex


def now() -> datetime:
    return datetime.now(timezone.utc)


def who(user: dict | None) -> dict:
    return {"id": user["id"], "name": user["name"]} if user else {"id": None, "name": "Local user"}


def record(conn, aid: str, user: dict | None, action: str, detail: str = "") -> None:
    conn.execute(db.history.insert().values(assessment_id=aid, at=now(), actor=who(user)["name"], action=action,
                                            detail=detail[:500]))
