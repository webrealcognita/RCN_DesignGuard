"""RDMS time-entry webhook (optional; the CSV export always works).

A stopped timer queues a PENDING `rdms_sync` entry (rounds.clock_stop). With QG_RDMS_WEBHOOK_URL set, `push_pending`
POSTs each entry's payload plus `event_id` with `Idempotency-Key: <entry id>`, so a retry of an entry RDMS already
received is recognised there. 2xx marks the entry SENT; anything else leaves it PENDING with `attempts` + 1 and
`last_error` = the status code or the exception class name. The API token is never logged, stored or returned, and
a response body is never read.
"""
import logging

import httpx
import sqlalchemy as sa

from . import config, db, rounds

TIMEOUT = 10.0
NOT_SET_UP = "RDMS webhook is not set up; use the CSV export."

RS = db.rdms_sync
log = logging.getLogger(__name__)


def mode() -> str:
    return "webhook" if config.rdms_webhook_url() else "csv"


def status(conn) -> dict:
    """{mode, pending, failing}: failing = PENDING entries that were tried and not accepted yet."""
    row = conn.execute(sa.select(sa.func.count().label("pending"),
                                 sa.func.count().filter(RS.c.attempts > 0).label("failing"))
                       .where(RS.c.status == "PENDING")).mappings().one()
    return {"mode": mode(), "pending": row["pending"], "failing": row["failing"]}


def _send(url: str, row: dict) -> tuple[str | None, bool]:
    """(error or None, endpoint unreachable)."""
    headers = {"Idempotency-Key": row["id"]}
    token = config.rdms_api_token()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        r = httpx.post(url, json=row["payload"] | {"event_id": row["id"]}, headers=headers, timeout=TIMEOUT)
    except Exception as exc:  # connection, timeout or anything else: only the class name is kept
        return type(exc).__name__, True
    return (None if r.is_success else str(r.status_code)), False


def push_pending(conn, limit: int = 100, user: dict | None = None) -> dict:
    """Send up to `limit` PENDING entries, oldest first. Entries another push holds are skipped. When the endpoint
    can't be reached the batch stops there: the rest stay PENDING, untried. Returns {"sent", "failed"}."""
    url = config.rdms_webhook_url()
    if url is None:
        return {"sent": 0, "failed": 0}
    rows = conn.execute(sa.select(RS).where(RS.c.status == "PENDING").order_by(RS.c.created_at, RS.c.id)
                        .limit(limit).with_for_update(skip_locked=True)).mappings().all()
    sent: dict[str, int] = {}
    failed = 0
    for row in rows:
        error, down = _send(url, dict(row))
        values = {"attempts": RS.c.attempts + 1, "last_error": error}
        if error is None:
            values |= {"status": "SENT", "sent_at": rounds._now()}
            sent[row["round_id"]] = sent.get(row["round_id"], 0) + 1
        else:
            failed += 1
        conn.execute(RS.update().where(RS.c.id == row["id"]).values(**values))
        if down:
            break
    for round_id, n in sent.items():
        rounds._event(conn, round_id, user, "rdms_sent", entries=n)
    if failed:
        log.warning("RDMS webhook: %d entries sent, %d not accepted; they stay queued for a retry.",
                    sum(sent.values()), failed)
    return {"sent": sum(sent.values()), "failed": failed}


def push_after_stop(user: dict | None) -> None:
    """Best effort once a clock stop has committed: any failure is logged by class name and otherwise ignored."""
    try:
        with db.get_engine().begin() as conn:
            push_pending(conn, user=user)
    except Exception as exc:
        log.warning("RDMS webhook push after a clock stop failed (%s); entries stay queued.", type(exc).__name__)
