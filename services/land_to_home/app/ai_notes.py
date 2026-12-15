"""The AI explanation of a design match, through the AI gateway (never a model directly). A suggestion for the
person reading the results: it cannot change a result, a ranking or a limit. One note per assessment; it is out of
date as soon as the assessment changes."""
import threading

import sqlalchemy as sa

from . import ai_client, db, explain
from .assessments import current_result, get
from .common import Problem, now, record, who

_lock = threading.Lock()


def start(conn, aid: str, expected: int, user: dict | None) -> tuple[dict, dict]:
    row = get(conn, aid, lock=True)
    if row["version"] != expected:
        raise Problem(409, "Someone else changed this since you opened it. Reload and try again.")
    result = current_result(row)
    if row["ai_consent_scope"] == "NONE":
        raise Problem(409, "Set the AI consent for this assessment first.")
    if (row["ai_note"] or {}).get("status") == "RUNNING":
        raise Problem(409, "An AI explanation is already being written.")
    me = who(user)
    note = {"status": "RUNNING", "of": row["version"], "started_by": me["name"], "started_at": now().isoformat()}
    conn.execute(db.assessments.update().where(db.assessments.c.id == aid).values(ai_note=note))
    payload = {"module": "land_to_home", "job_ref": row["job_ref"] or f"L2H-{aid[:8]}",
               "consent_scope": row["ai_consent_scope"], **explain.ai_payload(result)}
    return payload, note


def run(aid: str, payload: dict, note: dict, user: dict | None) -> None:
    """Background: ask the gateway, keep the answer (or the failure) on the assessment."""
    try:
        out = ai_client.explain_feasibility(payload, user)
        done = {**note, "status": "DONE", "finished_at": now().isoformat(),
                **{k: out.get(k) for k in ("summary", "best_reference", "trade_offs", "missing_evidence", "next_steps",
                                           "provider", "model", "prompt_version")}}
        refs = {d["reference"]: d for d in payload["designs"]}
        best = refs.get(out.get("best_reference") or 0)
        done["best_design_index"] = (best["reference"] - 1) if best else None
    except ai_client.GatewayError as e:
        done = {**note, "status": "FAILED", "finished_at": now().isoformat(), "error": str(e)}
    with _lock, db.get_engine().begin() as conn:
        row = conn.execute(sa.select(db.assessments.c.ai_note).where(db.assessments.c.id == aid)).first()
        if row is None or (row[0] or {}).get("started_at") != note["started_at"]:
            return
        conn.execute(db.assessments.update().where(db.assessments.c.id == aid).values(ai_note=done))
        record(conn, aid, user, "AI explanation", done["status"].lower())


def stop(conn, aid: str, user: dict | None) -> None:
    row = get(conn, aid, lock=True)
    if (row["ai_note"] or {}).get("status") == "RUNNING":
        conn.execute(db.assessments.update().where(db.assessments.c.id == aid).values(
            ai_note={**row["ai_note"], "status": "FAILED", "error": "Stopped.", "finished_at": now().isoformat()}))
        record(conn, aid, user, "AI explanation", "stopped")
