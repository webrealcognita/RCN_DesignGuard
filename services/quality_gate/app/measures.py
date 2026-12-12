"""Pilot success measures: the figures a drafting-team pilot of the Quality Gate is judged by (roadmap "Pilot
success measures").

Every figure names its source:
- "synthetic test set": the latest finished (DONE) AI accuracy run (accuracy.py), whatever the period or client;
- "pilot rounds": live markup rounds the viewer may see (as rounds.visible), filtered by period and client.

A figure with nothing to divide by, or with no finished accuracy run, has no value ("No data yet"), never 0% or 100%.
Targets are text in `measure_targets`, set with qg.lead: "To agree" unless set, "0" for No silent misses. Only a
numeric target (one plain number: rates in %, turnaround in days) gives Met / Not met, compared at the precision the
page shows (rates to 0.1%, days to 0.1 day).
"""
import re
import statistics
from dataclasses import dataclass
from datetime import timedelta

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert

from . import accuracy, db, identity, rounds
from .rounds import Invalid, NotFound

SYNTHETIC, PILOT = "synthetic test set", "pilot rounds"
TO_AGREE = "To agree"
PERIODS = (30, 90)
MET, NOT_MET, AGREE, NO_DATA = "MET", "NOT_MET", "TO_AGREE", "NO_DATA"
NO_RUN = "No finished accuracy run yet."
NOT_FOUND = "Measure not found."


@dataclass(frozen=True)
class Measure:
    key: str
    title: str
    source: str
    unit: str     # count | rate | days
    better: str   # higher | lower
    how: str
    default: str = TO_AGREE


MEASURES = (
    Measure("no_silent_misses", "No silent misses", SYNTHETIC, "count", "lower",
            "Expected redlines the AI neither captured nor flagged.", "0"),
    Measure("redline_capture", "Redline capture", SYNTHETIC, "rate", "higher",
            "Expected redlines the AI captured, or flagged when unclear, conflicting or illegible."),
    Measure("redline_capture_live", "Redline capture (live)", PILOT, "rate", "higher",
            "AI suggestions intake added to the change register, of those added or dismissed."),
    Measure("task_accuracy", "Task accuracy", PILOT, "rate", "higher",
            "Completed changes with an AI instruction that the drafter did not have to rewrite."),
    Measure("qc_catch_rate", "QC catch rate", SYNTHETIC, "rate", "higher",
            "Missed or wrongly drawn changes the AI check did not pass."),
    Measure("false_alarms", "False alarms", SYNTHETIC, "rate", "lower",
            "Done changes the AI check called FAIL."),
    Measure("false_alarms_live", "False alarms (live)", PILOT, "rate", "lower",
            "AI FAIL opinions on checks the Team Leader or QA/QC passed."),
    Measure("turnaround", "Turnaround", PILOT, "days", "lower",
            "Median days from opening a round to recording its completion message as sent."),
    Measure("rework_after_issue", "Rework after issue", PILOT, "rate", "lower",
            "Rounds opened because the client says changes were missed, per closed round."),
    Measure("time_capture", "Time capture", PILOT, "rate", "higher",
            "Completed changes with drafting time recorded."),
)
BY_KEY = {m.key: m for m in MEASURES}

R, T, C, N = db.rounds, db.tasks, db.checks, db.notifications
SU, TE, TG, AR = db.ai_suggestions, db.time_entries, db.measure_targets, db.accuracy_runs


# ------------------------------------------------------------------ targets and status (pure)

_NUMBER = re.compile(r"(\d+(?:\.\d+)?)\s*(%|days?)?", re.I)
_UNITS = {"count": ("",), "rate": ("", "%"), "days": ("", "day", "days")}
_EXAMPLE = {"count": "0", "rate": "90%", "days": "5 days"}


def target_number(m: Measure, text: str | None) -> float | None:
    """A numeric target in the measure's unit (rates as a percentage 0-100, counts whole), or None for words such
    as "To agree"."""
    hit = _NUMBER.fullmatch((text or "").strip())
    if hit is None or (hit[2] or "").lower() not in _UNITS[m.unit]:
        return None
    n = float(hit[1])
    if (m.unit == "rate" and n > 100) or (m.unit == "count" and n != int(n)):
        return None
    return n


def clean_target(m: Measure, text: str | None) -> str:
    """The target as stored: single spaces, 1-60 characters; any digit means it must be one numeric target."""
    text = " ".join((text or "").split())
    if not 1 <= len(text) <= 60:
        raise Invalid("Target: use 1 to 60 characters.")
    if any(ch.isdigit() for ch in text) and target_number(m, text) is None:
        raise Invalid(f"Target: write one number such as {_EXAMPLE[m.unit]} ({m.better} is better), "
                      f"or words such as {TO_AGREE}.")
    return text


def status(m: Measure, value: float | None, target: str) -> str:
    """NO_DATA without a value; MET / NOT_MET against a numeric target; TO_AGREE otherwise."""
    if value is None:
        return NO_DATA
    t = target_number(m, target)
    if t is None:
        return AGREE
    shown = round(value * 100, 1) if m.unit == "rate" else round(value, 1)
    return MET if (shown >= t if m.better == "higher" else shown <= t) else NOT_MET


# ------------------------------------------------------------------ figures

def _figure(value: float | None = None, n: int | None = None, of: int | None = None,
            detail: str | None = None) -> dict:
    return {"value": value, "n": n, "of": of, "detail": detail}


def _part(n: int, of: int, noun: str) -> dict:
    """A share: n of `of` (no value and no detail when there is nothing to divide by)."""
    return _figure(n / of if of else None, n, of, f"{n} of {of} {noun}" if of else None)


def latest_run(conn) -> dict | None:
    """The latest finished (DONE) accuracy run with its totals; stopped and failed runs never count."""
    row = conn.execute(sa.select(AR).where(AR.c.status == accuracy.DONE)
                       .order_by(AR.c.ended_at.desc().nulls_last(), AR.c.started_at.desc()).limit(1)).mappings().first()
    return None if row is None else dict(row) | {"totals": accuracy._totals(conn, dict(row))}


def synthetic(totals: dict | None) -> dict[str, dict]:
    """The four figures from an accuracy run's totals. Steps that failed are not scored (as on the accuracy page)."""
    keys = ("no_silent_misses", "redline_capture", "qc_catch_rate", "false_alarms")
    if totals is None:
        return {k: _figure(detail=NO_RUN) for k in keys}
    t = totals
    scored = t["captured"] + t["flagged"] + t["silent_misses"]
    done = t["confirmed"] + t["false_alarms"] + t["unsure"]
    misses = _part(t["silent_misses"], scored, "scored redlines")
    return {
        "no_silent_misses": misses | {"value": t["silent_misses"] if scored else None},
        "redline_capture": _part(t["handled"], scored, "scored redlines"),
        "qc_catch_rate": _part(t["caught"], t["to_catch"], "missed or wrong changes caught"),
        "false_alarms": _part(t["false_alarms"], done, "done changes called FAIL"),
    }


def _scope(user: dict | None, client: str | None) -> list:
    """Round conditions: the rounds the viewer may see (rounds.visible), of one client when given (exact match)."""
    cond = []
    if not identity.has_any(user, rounds.PRE_APPROVAL_PERMS):
        cond.append(R.c.status.notin_(rounds.HIDDEN))
    if client:
        cond.append(R.c.client == client)
    return cond


def _since(col, since) -> list:
    return [] if since is None else [col >= since]


def _two(conn, q) -> tuple[int, int]:
    n, of = conn.execute(q).one()
    return int(n or 0), int(of or 0)


def live(conn, user: dict | None, since, client: str | None) -> dict[str, dict]:
    """The six pilot-round figures, each over its own events in the period (`since`; None = all time)."""
    scope = _scope(user, client)
    count = sa.func.count

    decided = dict(conn.execute(
        sa.select(SU.c.status, count()).select_from(SU.join(R, SU.c.round_id == R.c.id))
        .where(SU.c.status.in_(("ADDED", "DISMISSED")), *scope, *_since(SU.c.decided_at, since))
        .group_by(SU.c.status)).all())
    added = decided.get("ADDED", 0)

    done_tasks = (T.c.done.is_(True), *scope, *_since(T.c.done_at, since))
    rated = _two(conn, sa.select(count().filter(T.c.ai_rewrite.is_(False)), count())
                 .select_from(T.join(R, T.c.round_id == R.c.id)).where(T.c.ai_rewrite.is_not(None), *done_tasks))
    timed = sa.exists().where(TE.c.task_id == T.c.id, TE.c.stopped_at.is_not(None), TE.c.minutes > 0)
    times = _two(conn, sa.select(count().filter(timed), count())
                 .select_from(T.join(R, T.c.round_id == R.c.id)).where(*done_tasks))

    passed_at = sa.func.coalesce(R.c.lead_at, C.c.qa_at)   # the Team Leader approved, or QA/QC gave evidence
    alarms = _two(conn, sa.select(count().filter(C.c.ai_result == "FAIL"), count())
                  .select_from(C.join(R, C.c.round_id == R.c.id))
                  .where(C.c.ai_result.in_(("PASS", "FAIL", "REVIEW")), passed_at.is_not(None), *scope,
                         *_since(passed_at, since)))

    sent = sa.func.min(N.c.sent_at).label("sent")
    rows = conn.execute(sa.select(R.c.created_at, sent).select_from(N.join(R, N.c.round_id == R.c.id))
                        .where(N.c.kind == "client_completion", N.c.status == "SENT", *scope)
                        .group_by(R.c.id, R.c.created_at)).all()
    days = [(s - c).total_seconds() / 86400 for c, s in rows if since is None or s >= since]

    follow_ups = conn.execute(sa.select(count()).where(R.c.follows_missed.is_(True), *scope,
                                                       *_since(R.c.created_at, since))).scalar() or 0
    closed = conn.execute(sa.select(count()).where(R.c.status == "CLOSED", R.c.closed_at.is_not(None), *scope,
                                                   *_since(R.c.closed_at, since))).scalar() or 0
    rework = _figure(follow_ups / closed if closed else None, follow_ups, closed,
                     f"{follow_ups} follow-up {'round' if follow_ups == 1 else 'rounds'}, {closed} closed"
                     if closed or follow_ups else None)
    return {
        "redline_capture_live": _part(added, sum(decided.values()), "AI suggestions added"),
        "task_accuracy": _part(*rated, "changes with an AI instruction needed no rewrite"),
        "false_alarms_live": _part(*alarms, "AI opinions said FAIL on a passed check"),
        "turnaround": _figure(round(statistics.median(days), 2) if days else None, None, len(days),
                              f"Median of {len(days)} closed {'round' if len(days) == 1 else 'rounds'}"
                              if days else None),
        "rework_after_issue": rework,
        "time_capture": _part(*times, "completed changes have time recorded"),
    }


# ------------------------------------------------------------------ routes

def _targets(conn) -> dict[str, dict]:
    return {r["key"]: dict(r) for r in conn.execute(sa.select(TG)).mappings()}


def compute(conn, user: dict | None, days: int | None, client: str | None) -> dict:
    """GET /api/measures: every measure with its value, target and status, the clients to filter by and the
    accuracy run the synthetic figures come from."""
    since = rounds._now() - timedelta(days=days) if days else None
    run = latest_run(conn)
    figures = synthetic(run["totals"] if run else None) | live(conn, user, since, client)
    targets = _targets(conn)
    out = []
    for m in MEASURES:
        row = targets.get(m.key)
        target = row["target"] if row else m.default
        fig = figures[m.key]
        out.append({"key": m.key, "title": m.title, "source": m.source, "unit": m.unit, "better": m.better,
                    "how": m.how, **fig, "target": target, "target_set_by": row["set_by"] if row else None,
                    "target_set_on": rounds._iso(row["set_on"]) if row else None,
                    "status": status(m, fig["value"], target)})
    clients = conn.execute(sa.select(R.c.client).distinct().where(*_scope(user, None)).order_by(R.c.client)).scalars()
    return {"days": days, "client": client, "since": rounds._iso(since), "clients": list(clients),
            "accuracy_run": None if run is None else {
                "id": run["id"], "ended_at": rounds._iso(run["ended_at"]), "provider": run["provider"],
                "model": run["model"], "gate_met": bool(run["totals"].get("gate_met"))},
            "measures": out}


def set_target(conn, user: dict | None, key: str, text: str) -> dict:
    """PUT /api/measures/targets/{key} (qg.lead): store the target text, recorded with who set it and when."""
    m = BY_KEY.get(key)
    if m is None:
        raise NotFound(NOT_FOUND)
    text = clean_target(m, text)
    uid, name = rounds._who(user)
    now = rounds._now()
    old = conn.execute(sa.select(TG.c.target).where(TG.c.key == key).with_for_update()).scalar()
    values = {"target": text, "set_by": name, "set_by_id": uid, "set_on": now}
    conn.execute(insert(TG).values(key=key, **values).on_conflict_do_update(index_elements=[TG.c.key], set_=values))
    rounds._event(conn, None, user, "measure_target_set", key=key, target=text, previous=old or m.default)
    return {"key": key, "target": text, "set_by": name, "set_on": rounds._iso(now)}
