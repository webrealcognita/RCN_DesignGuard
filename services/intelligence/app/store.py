"""The Engine's store: sync from the modules, search, AI context and the overview."""
import threading
import time
from datetime import datetime, timezone

import sqlalchemy as sa

from . import collect, config, db
from .collect import REVIEWED, STATUSES

E = db.entries
MAX_LIMIT, CONTEXT_MAX, CONTEXT_CHARS = 100, 30, 20000
FIELDS = [c.name for c in E.columns if c.name != "search"]

_lock = threading.Lock()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(v):
    return v.isoformat() if v is not None else None


def _out(row) -> dict:
    return {k: _iso(row[k]) if k in ("review_due", "updated_on", "synced_at") else row[k] for k in FIELDS}


# ------------------------------------------------------------------ sync

def running() -> bool:
    return _lock.locked()


def sync(started_by: str, modules: tuple[str, ...] = collect.MODULES) -> dict | None:
    """Collect every module. A module that fails keeps its last entries. None when a sync is already running."""
    if not _lock.acquire(blocking=False):
        return None
    try:
        eng = db.get_engine()
        with eng.begin() as conn:
            run_id = conn.execute(db.sync_runs.insert().values(started_at=_now(), started_by=started_by)
                                  .returning(db.sync_runs.c.id)).scalar_one()
        results = {m: _sync_module(eng, m) for m in modules}
        with eng.begin() as conn:
            conn.execute(db.sync_runs.update().where(db.sync_runs.c.id == run_id)
                         .values(finished_at=_now(), results=results))
        return {"run": run_id, "results": results}
    finally:
        _lock.release()


def _sync_module(eng, module: str) -> dict:
    now = _now()
    try:
        items = collect.fetch(module)
    except collect.ModuleError as e:
        with eng.begin() as conn:
            _mark(conn, module, last_try_at=now, error=str(e))
        return {"ok": False, "error": str(e)}
    rows = list({i["id"]: i | {"synced_at": now} for i in items}.values())
    with eng.begin() as conn:
        conn.execute(E.delete().where(E.c.module == module))
        if rows:
            conn.execute(E.insert(), rows)
        _mark(conn, module, last_try_at=now, last_ok_at=now, entries=len(rows), error=None)
    return {"ok": True, "entries": len(rows)}


def _mark(conn, module: str, **values) -> None:
    from sqlalchemy.dialects.postgresql import insert

    stmt = insert(db.module_sync).values(module=module, **values)
    conn.execute(stmt.on_conflict_do_update(index_elements=["module"], set_=values))


def start_background() -> None:
    """Sync every INTEL_SYNC_MINUTES in a daemon thread (first run shortly after start). 0 = off."""
    minutes = config.sync_minutes()
    if minutes <= 0:
        return

    def loop():
        time.sleep(5)
        while True:
            try:
                sync("Scheduled sync")
            except Exception as e:   # noqa: BLE001 - keep the loop alive; the next run retries
                print(f"Intelligence sync failed: {type(e).__name__}")
            time.sleep(minutes * 60)

    threading.Thread(target=loop, name="intel-sync", daemon=True).start()


# ------------------------------------------------------------------ reading

# Who may see which entries: the permission that opens them in their own module.
SEES = {("designguard", "RULE"): "designguard.library.view", ("designguard", "SOURCE"): "designguard.library.view",
        ("designguard", "GUIDE"): "designguard.view", ("quality_gate", "KNOWLEDGE"): "qg.view",
        ("estimating", "RATE_LIBRARY"): "est.view", ("land_to_home", "PRODUCT_RANGE"): "l2h.view"}


def visible(permissions: list[str] | None) -> list[tuple[str, str]] | None:
    """The (module, kind) pairs a person may see; None = everything (standalone mode)."""
    if permissions is None:
        return None
    return [mk for mk, perm in SEES.items() if perm in permissions]


def _visible_scope(q, seen: list[tuple[str, str]] | None):
    if seen is None:
        return q
    if not seen:
        return q.where(sa.false())
    return q.where(sa.or_(*[sa.and_(E.c.module == m, E.c.kind == k) for m, k in seen]))

def _client_scope(q, client: str | None):
    """With a client: general entries plus that client's own, never another client's."""
    if client:
        return q.where(sa.or_(E.c.client.is_(None), sa.func.lower(E.c.client) == client.strip().lower()))
    return q


def _region_scope(q, region: str | None):
    if region:
        return q.where(sa.or_(E.c.region.is_(None), sa.func.lower(E.c.region) == region.strip().lower(),
                              E.c.region == "National"))
    return q


def _text(q, text: str | None):
    """Full-text match (English stemming), or the words inside a title (codes like R-Codes, SCC-H-01)."""
    text = (text or "").strip()
    if not text:
        return q, None
    tsq = sa.func.websearch_to_tsquery("english", text)
    q = q.where(sa.or_(E.c.search.op("@@")(tsq), E.c.title.ilike(f"%{text}%")))
    return q, sa.func.ts_rank(E.c.search, tsq)


def search(text: str | None = None, client: str | None = None, region: str | None = None,
           category: str | None = None, kind: str | None = None, status: str | None = None,
           module: str | None = None, limit: int = 50, offset: int = 0,
           seen: list[tuple[str, str]] | None = None) -> dict:
    q = _visible_scope(sa.select(E), seen)
    q, rank = _text(q, text)
    q = _region_scope(_client_scope(q, client), region)
    for col, val in ((E.c.category, category), (E.c.kind, kind), (E.c.status, status), (E.c.module, module)):
        if val:
            q = q.where(col == val)
    with db.get_engine().connect() as conn:
        total = conn.execute(sa.select(sa.func.count()).select_from(q.subquery())).scalar_one()
        order = [rank.desc()] if rank is not None else []
        rows = conn.execute(q.order_by(*order, E.c.status != REVIEWED, E.c.updated_on.desc().nulls_last(), E.c.id)
                            .limit(max(1, min(limit, MAX_LIMIT))).offset(max(0, offset))).mappings().all()
    return {"total": total, "results": [_out(r) for r in rows]}


def get(eid: str, seen: list[tuple[str, str]] | None = None) -> dict | None:
    with db.get_engine().connect() as conn:
        row = conn.execute(_visible_scope(sa.select(E), seen).where(E.c.id == eid)).mappings().first()
    return _out(row) if row else None


def context(client: str | None, region: str | None = None, text: str | None = None,
            limit: int = CONTEXT_MAX, seen: list[tuple[str, str]] | None = None) -> dict:
    """What the AI may lean on for one job: REVIEWED entries only, general or this client's, each with its
    source. Drafts, stale and retired entries never go, nor another client's content."""
    q = _visible_scope(sa.select(E), seen).where(E.c.status == REVIEWED)
    q, rank = _text(q, text)
    q = _region_scope(q, region)
    if client:
        q = _client_scope(q, client)
    else:
        q = q.where(E.c.client.is_(None))
    order = [rank.desc()] if rank is not None else []
    with db.get_engine().connect() as conn:
        rows = conn.execute(q.order_by(*order, E.c.category, E.c.id).limit(max(1, min(limit, CONTEXT_MAX)))) \
            .mappings().all()
    out, used = [], 0
    for r in rows:
        item = {"id": r["id"], "kind": r["kind"], "category": r["category"], "title": r["title"],
                "body": r["body"][:1000], "client": r["client"], "region": r["region"], "source": r["source"],
                "link": r["link"]}
        size = len(item["title"]) + len(item["body"])
        if used + size > CONTEXT_CHARS:
            break
        out.append(item)
        used += size
    return {"entries": out, "rule": "Reviewed entries only; cite the source of any entry you use."}


def overview(seen: list[tuple[str, str]] | None = None) -> dict:
    with db.get_engine().connect() as conn:
        counts = conn.execute(_visible_scope(sa.select(E.c.category, E.c.kind, E.c.status, sa.func.count()), seen)
                              .group_by(E.c.category, E.c.kind, E.c.status)).all()
        clients = conn.execute(_visible_scope(sa.select(E.c.client, E.c.status, sa.func.count()), seen)
                               .where(E.c.client.is_not(None)).group_by(E.c.client, E.c.status)).all()
        modules = {r["module"]: r for r in conn.execute(sa.select(db.module_sync)).mappings()}
        last = conn.execute(sa.select(db.sync_runs).order_by(db.sync_runs.c.id.desc()).limit(1)).mappings().first()
    by_cat = {c: {s: 0 for s in STATUSES} for c in collect.CATEGORIES}
    by_kind = {k: {s: 0 for s in STATUSES} for k in collect.KINDS}
    for cat, kind, status, n in counts:
        by_cat.setdefault(cat, {s: 0 for s in STATUSES})[status] += n
        by_kind.setdefault(kind, {s: 0 for s in STATUSES})[status] += n
    per_client: dict[str, dict] = {}
    for client, status, n in clients:
        per_client.setdefault(client, {s: 0 for s in STATUSES})[status] += n
    return {
        "by_category": by_cat, "by_kind": by_kind,
        "clients": [{"client": c, **v} for c, v in sorted(per_client.items(), key=lambda kv: kv[0].lower())],
        "modules": [{"module": m, "connected": config.module_url(m) is not None,
                     "last_try_at": _iso(modules[m]["last_try_at"]) if m in modules else None,
                     "last_ok_at": _iso(modules[m]["last_ok_at"]) if m in modules else None,
                     "entries": modules[m]["entries"] if m in modules else 0,
                     "error": modules[m]["error"] if m in modules else None} for m in collect.MODULES],
        "last_run": {"started_at": _iso(last["started_at"]), "finished_at": _iso(last["finished_at"]),
                     "started_by": last["started_by"]} if last else None,
        "syncing": running(), "sync_minutes": config.sync_minutes(), "review_days": config.review_days(),
    }
