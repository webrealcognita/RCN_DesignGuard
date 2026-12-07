"""Project storage in PostgreSQL (schema `designguard`): the project dict is one JSONB doc; page text has its own table."""
import re
import uuid
from datetime import datetime, timezone
from typing import Callable, Optional, TypeVar

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError

from .db import file_texts, get_engine, projects

_ID = re.compile(r"^[A-Za-z0-9_-]{6,64}$")
T = TypeVar("T")


class DuplicateJob(Exception):
    """A project already exists for this job_ref."""


def _check(pid: str) -> str:
    if not _ID.match(pid or ""):
        raise KeyError(pid)
    return pid


def create(data: dict) -> dict:
    now = datetime.now()
    pid = now.strftime("%Y%m%d%H%M%S") + "-" + uuid.uuid4().hex[:6]
    p = {"id": pid, "created": now.isoformat(timespec="seconds"), **data, "files": [], "manual": {}, "results": None}
    _with_revisions(p)
    utc = now.astimezone(timezone.utc)
    try:
        with get_engine().begin() as conn:
            conn.execute(projects.insert().values(
                id=pid, job_ref=data.get("job_ref"), created_at=utc, updated_at=utc, doc=p))
    except IntegrityError as e:
        raise DuplicateJob(data.get("job_ref")) from e
    return p


def save(p: dict) -> None:
    """Overwrite an existing project's doc. KeyError if it was deleted: a stale copy never resurrects it."""
    stmt = (projects.update().where(projects.c.id == _check(p["id"]))
            .values(job_ref=p.get("job_ref"), updated_at=datetime.now(timezone.utc), doc=p))
    try:
        with get_engine().begin() as conn:
            if conn.execute(stmt).rowcount == 0:
                raise KeyError(p["id"])
    except IntegrityError as e:
        raise DuplicateJob(p.get("job_ref")) from e


def update(pid: str, mutate: Callable[[dict], T], texts: Optional[dict[str, list]] = None) -> T:
    """Apply `mutate` to the project doc under a row lock and write it back, in one transaction.

    `texts` (file id -> page text) are written in the same transaction once `mutate` returns. KeyError if the
    project is missing; if `mutate` raises, nothing is written.
    """
    with get_engine().begin() as conn:
        doc = conn.execute(sa.select(projects.c.doc).where(projects.c.id == _check(pid))
                           .with_for_update()).scalar_one_or_none()
        if doc is None:
            raise KeyError(pid)
        out = mutate(_with_revisions(doc))
        conn.execute(projects.update().where(projects.c.id == pid)
                     .values(updated_at=datetime.now(timezone.utc), doc=doc))
        for fid, page_text in (texts or {}).items():
            conn.execute(_text_upsert(pid, fid, page_text))
    return out


def _with_revisions(doc: dict | None) -> dict | None:
    """Projects saved before drawing revisions read as revision A with no history; `revision` is always the label in use."""
    if doc is not None:
        from .revisions import current_label  # local: revisions imports the engine, which must not load with storage
        doc.setdefault("revisions", [])
        doc["revision"] = current_label(doc)
    return doc


def _one(where) -> dict | None:
    with get_engine().connect() as conn:
        return _with_revisions(conn.execute(sa.select(projects.c.doc).where(where)).scalar_one_or_none())


def load(pid: str) -> dict:
    doc = _one(projects.c.id == _check(pid))
    if doc is None:
        raise KeyError(pid)
    return doc


def find_by_job(job_ref: str) -> dict | None:
    return _one(projects.c.job_ref == job_ref)


def list_all() -> list:
    with get_engine().connect() as conn:
        docs = conn.execute(sa.select(projects.c.doc)).scalars().all()
    out = []
    for p in map(_with_revisions, docs):
        res = p.get("results") or {}
        out.append({"id": p["id"], "name": p.get("name") or p.get("address") or p["id"], "state": p.get("state"),
                    "created": p.get("created"), "outcome": res.get("outcome"),
                    "address": p.get("address"), "suburb": p.get("suburb"), "revision": p.get("revision"),
                    "summary": res.get("summary"), "job_ref": p.get("job_ref"),
                    "assessed_at": res.get("assessed_at")})
    return sorted(out, key=lambda x: x["created"] or "", reverse=True)


def delete(pid: str) -> None:
    with get_engine().begin() as conn:
        conn.execute(projects.delete().where(projects.c.id == _check(pid)))


def texts(p: dict) -> dict:
    with get_engine().connect() as conn:
        rows = dict(conn.execute(sa.select(file_texts.c.file_id, file_texts.c.page_text)
                                 .where(file_texts.c.project_id == p["id"])).all())
    return {f["name"]: rows[f["id"]] for f in p.get("files", []) if f["id"] in rows}


def _text_upsert(pid: str, fid: str, page_text: list):
    stmt = insert(file_texts).values(project_id=pid, file_id=fid, page_text=page_text)
    return stmt.on_conflict_do_update(index_elements=[file_texts.c.project_id, file_texts.c.file_id],
                                      set_={"page_text": stmt.excluded.page_text})


def save_text(pid: str, fid: str, page_text: list) -> None:
    with get_engine().begin() as conn:
        conn.execute(_text_upsert(pid, fid, page_text))


def delete_text(pid: str, fid: str) -> None:
    with get_engine().begin() as conn:
        conn.execute(file_texts.delete().where(file_texts.c.project_id == pid, file_texts.c.file_id == fid))
