"""Rapid concept projects: stored separately from measured estimates, optionally linked to a job."""
import sqlalchemy as sa

from . import db
from . import rapid as R
from .estimates import STALE, Problem, new_id, now, who


def get(conn, pid: str, lock: bool = False):
    q = sa.select(db.rapid_projects).where(db.rapid_projects.c.id == pid)
    row = conn.execute(q.with_for_update() if lock else q).mappings().first()
    if row is None:
        raise Problem(404, "Concept estimate not found.")
    return row


def summary(row) -> dict:
    results = R.compare(row["doc"])
    ready = [r for r in results if not r["issues"]]
    return {k: row[k] for k in ("id", "job_ref", "title", "version", "created_by", "created_at", "updated_at")} | {
        "client": row["doc"].get("client") or "", "region": row["doc"].get("region") or "",
        "scenarios": len(results), "ready": len(ready),
        "lowest": min((r["sell"] for r in ready), default=None), "highest": max((r["sell"] for r in ready), default=None)}


def list_all(conn, job_ref: str | None = None) -> list[dict]:
    q = sa.select(db.rapid_projects).order_by(db.rapid_projects.c.updated_at.desc())
    if job_ref:
        q = q.where(db.rapid_projects.c.job_ref == job_ref)
    return [summary(r) for r in conn.execute(q).mappings()]


def view(conn, pid: str) -> dict:
    row = get(conn, pid)
    doc = row["doc"]
    return {**summary(row), "doc": doc, "results": R.compare(doc),
            "references": [R.reference(doc, r) for r in doc.get("references", [])]}


def create(conn, *, title: str, client: str, region: str, job_ref: str | None, training: bool, user: dict | None) -> str:
    doc = R.make(training, client=client or ("Training builder (fictional)" if training else ""), region=region)
    me, pid, t = who(user), new_id(), now()
    conn.execute(db.rapid_projects.insert().values(
        id=pid, job_ref=job_ref, title=title, doc=doc, version=1, created_by=me["name"], created_by_id=me["id"],
        created_at=t, updated_at=t))
    return pid


def update(conn, pid: str, expected: int, title: str | None, doc: dict) -> None:
    row = get(conn, pid, lock=True)
    if expected != row["version"]:
        raise Problem(409, STALE.replace("estimate", "concept estimate"))
    conn.execute(db.rapid_projects.update().where(db.rapid_projects.c.id == pid).values(
        title=title or row["title"], doc=doc | {"demo": bool(row["doc"].get("demo"))}, version=row["version"] + 1,
        updated_at=now()))


def delete(conn, pid: str) -> None:
    get(conn, pid)
    conn.execute(db.rapid_projects.delete().where(db.rapid_projects.c.id == pid))
