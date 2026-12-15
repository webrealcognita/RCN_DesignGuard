"""Estimate workflow rules (no FastAPI): create, save figures, approve, sales/production copies, option bundles,
rates from a reviewed library, suggested measurements (DesignGuard, AI) and AI sheet reads.

The system measures and suggests; named people decide. Suggestions never become verified values: applying one
fills the input unverified and the estimator checks it. Any change to figures clears the approval and the QA
ticks, and nobody who changed figures since the last approval may approve.
"""
import copy
import uuid
from datetime import datetime, timezone

import sqlalchemy as sa

from . import ai_client, db
from . import measured as M

KINDS = ("MASTER", "SALES", "PRODUCTION")
MODE = {"MASTER": "master", "SALES": "sales", "PRODUCTION": "production"}
FORKS = {"MASTER": ("SALES", "PRODUCTION"), "SALES": ("PRODUCTION",), "PRODUCTION": ()}
CONSENT = ("NONE", "LOCAL", "EXTERNAL")
ORIGINS = {"DESIGNGUARD": "DesignGuard drawing reading", "AI": "AI read", "RAPID": "AI Rapid Estimate"}
# The AI is never asked for quoted packages or engineering-only quantities (slab beams, reinforcement).
AI_FIELDS = [(k, label, unit) for k, label, unit, _ in M.FIELDS
             if "(quoted" not in label and k not in ("beamConcrete", "reinforce")]
META_KEYS = {"client": str, "project": str, "region": str, "revision": str, "estimator": str, "currency": str,
             "margin": float, "tax": float, "contingency": float}
STALE = "This estimate changed since you opened it. Reload to see the latest, then try again."
AUDIT_CAP = 200


class Problem(Exception):
    def __init__(self, status: int, msg: str):
        super().__init__(msg)
        self.status, self.msg = status, msg


def now() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return uuid.uuid4().hex


def who(user: dict | None) -> dict:
    return {"id": user["id"], "name": user["name"]} if user else {"id": None, "name": "Standalone user"}


def _audit(doc: dict, user: dict | None, action: str) -> None:
    doc["audit"] = [*doc.get("audit", []), {"at": now().isoformat(timespec="seconds"), "by": who(user)["name"],
                                             "action": action}][-AUDIT_CAP:]


# ------------------------------------------------------------------ reading

def get_row(conn, eid: str, lock: bool = False):
    q = sa.select(db.estimates).where(db.estimates.c.id == eid)
    row = conn.execute(q.with_for_update() if lock else q).mappings().first()
    if row is None:
        raise Problem(404, "Estimate not found.")
    return row


def summary(row) -> dict:
    result = M.evaluate(row["doc"])
    blocking = sum(1 for i in result["issues"] if i["level"] == "block")
    return {"id": row["id"], "job_ref": row["job_ref"], "kind": row["kind"], "parent_id": row["parent_id"],
            "title": row["title"], "status": "APPROVED" if row["approved_at"] else "IN_PROGRESS",
            "training": bool(row["doc"]["meta"].get("demo")), "version": row["version"],
            "ai_consent_scope": row["ai_consent_scope"], "revision": row["doc"]["meta"].get("revision"),
            "direct": result["direct"], "total": result["total"], "delta": result["delta"], "blocking": blocking,
            "approved_by": row["approved_by"], "approved_at": row["approved_at"], "rate_library": row["rate_library"],
            "editors": row["editors"], "created_by": row["created_by"], "created_at": row["created_at"],
            "updated_at": row["updated_at"]}


def list_estimates(conn, job_ref: str | None = None) -> list[dict]:
    q = sa.select(db.estimates).order_by(db.estimates.c.updated_at.desc())
    if job_ref:
        q = q.where(db.estimates.c.job_ref == job_ref)
    return [summary(r) for r in conn.execute(q).mappings()]


def detail(conn, eid: str) -> dict:
    row = get_row(conn, eid)
    c = db.candidates.c
    cands = conn.execute(sa.select(db.candidates).where(c.estimate_id == eid)
                         .order_by(c.status != "OPEN", c.created_at.desc()).limit(200)).mappings().all()
    reads = conn.execute(sa.select(db.ai_reads).where(db.ai_reads.c.estimate_id == eid)
                         .order_by(db.ai_reads.c.started_at.desc()).limit(10)).mappings().all()
    kids = conn.execute(sa.select(db.estimates).where(db.estimates.c.parent_id == eid)
                        .order_by(db.estimates.c.created_at)).mappings().all()
    parent = get_row(conn, row["parent_id"]) if row["parent_id"] else None
    return {**summary(row), "doc": row["doc"], "result": M.evaluate(row["doc"]),
            "candidates": [dict(x) for x in cands], "reads": [dict(x) for x in reads],
            "children": [summary(k) for k in kids], "parent": summary(parent) if parent else None}


# ------------------------------------------------------------------ writing

def _check_version(row, expected: int | None) -> None:
    if expected is not None and expected != row["version"]:
        raise Problem(409, STALE)


def _save(conn, row, doc: dict, user: dict | None, *, figures: bool, **values) -> None:
    """Write the document. A change to figures clears the approval and QA ticks and records the editor."""
    editors = list(row["editors"])
    if figures:
        doc["approved"] = None
        doc["checks"] = {k: False for k in M.CHECKS}
        values.update(approved_by=None, approved_by_id=None, approved_at=None)
        me = who(user)
        if not any(e.get("id") == me["id"] and e.get("name") == me["name"] for e in editors):
            editors.append(me)
    conn.execute(db.estimates.update().where(db.estimates.c.id == row["id"]).values(
        doc=doc, editors=editors, version=row["version"] + 1, updated_at=now(), **values))


def create(conn, *, job_ref: str, title: str, client: str, project: str, region: str, training: bool,
           consent: str, user: dict | None) -> str:
    me = who(user)
    doc = M.make(training, client=client, project=project, region=region, estimator=me["name"])
    if training:
        doc["meta"]["client"] = client or "Training builder (fictional)"
    _audit(doc, user, "Started the estimate" + (" from the training example (fictional)" if training else ""))
    eid, t = new_id(), now()
    conn.execute(db.estimates.insert().values(
        id=eid, job_ref=job_ref, kind="MASTER", parent_id=None, title=title, doc=doc, version=1,
        ai_consent_scope=consent, editors=[me], created_by=me["name"], created_by_id=me["id"], created_at=t,
        updated_at=t))
    return eid


def _merge_meta(doc: dict, meta: dict) -> None:
    for k, v in meta.items():
        if k not in META_KEYS:
            raise Problem(400, f"Unknown estimate detail: {k}")
        doc["meta"][k] = v


def update(conn, eid: str, body: dict, user: dict | None) -> None:
    """Partial save: meta, inputs, rates, custom lines, variations (figures) or QA ticks, title and AI consent."""
    row = get_row(conn, eid, lock=True)
    _check_version(row, body.get("expected_version"))
    doc = copy.deepcopy(row["doc"])
    figures = False
    if body.get("meta") is not None:
        _merge_meta(doc, body["meta"])
        figures = True
    for key, allowed in (("inputs", M.FIELD_UNITS), ("rates", set(M.RULE_CODES))):
        if body.get(key) is not None:
            unknown = [k for k in body[key] if k not in allowed]
            if unknown:
                raise Problem(400, f"Unknown {key[:-1]}: {', '.join(unknown[:5])}")
            for k, v in body[key].items():
                doc[key][k] = {**doc[key].get(k, {}), **v}
            figures = True
    for key in ("custom", "deltas"):
        if body.get(key) is not None:
            doc[key] = body[key]
            figures = True
    values = {}
    if body.get("title") is not None:
        values["title"] = body["title"]
    if body.get("ai_consent_scope") is not None:
        values["ai_consent_scope"] = body["ai_consent_scope"]
    if figures:
        _audit(doc, user, "Changed figures")
    elif body.get("checks") is not None:
        unknown = [k for k in body["checks"] if k not in M.CHECKS]
        if unknown:
            raise Problem(400, f"Unknown QA check: {', '.join(unknown)}")
        doc["checks"].update(body["checks"])
        if row["approved_at"]:
            raise Problem(409, "This estimate is approved. Change a figure to reopen it first.")
    elif not values:
        raise Problem(400, "Nothing to save.")
    _save(conn, row, doc, user, figures=figures, **values)


def approve(conn, eid: str, expected: int | None, user: dict | None) -> None:
    row = get_row(conn, eid, lock=True)
    _check_version(row, expected)
    if row["approved_at"]:
        raise Problem(409, "This estimate is already approved.")
    result = M.evaluate(row["doc"])
    blocking = [i for i in result["issues"] if i["level"] == "block"]
    if blocking:
        raise Problem(409, f"Resolve the {len(blocking)} blocking item{'s' if len(blocking) != 1 else ''} first.")
    if user and any(e.get("id") == user["id"] for e in row["editors"]):
        raise Problem(403, "You changed figures in this estimate, so another estimator must approve it.")
    me, t = who(user), now()
    doc = copy.deepcopy(row["doc"])
    doc["approved"] = {"reviewer": me["name"], "at": t.isoformat(timespec="seconds"),
                       "revision": doc["meta"]["revision"]}
    _audit(doc, user, "Approved the estimate")
    conn.execute(db.estimates.update().where(db.estimates.c.id == eid).values(
        doc=doc, editors=[], version=row["version"] + 1, approved_by=me["name"], approved_by_id=me["id"],
        approved_at=t, updated_at=t))


def fork(conn, eid: str, kind: str, user: dict | None) -> str:
    row = get_row(conn, eid)
    if kind not in FORKS[row["kind"]]:
        raise Problem(400, f"A {row['kind'].lower()} estimate cannot become a {kind.lower()} estimate.")
    doc = M.fork(row["doc"], MODE[kind])
    _audit(doc, user, f"Created from {row['title']}")
    me, nid, t = who(user), new_id(), now()
    conn.execute(db.estimates.insert().values(
        id=nid, job_ref=row["job_ref"], kind=kind, parent_id=eid, title=f"{kind.capitalize()} estimate", doc=doc,
        version=1, ai_consent_scope=row["ai_consent_scope"], editors=[me], rate_library=row["rate_library"],
        created_by=me["name"], created_by_id=me["id"], created_at=t, updated_at=t))
    return nid


def apply_option(conn, eid: str, option: dict, expected: int | None, apply: bool, user: dict | None) -> dict:
    row = get_row(conn, eid, lock=apply)
    _check_version(row, expected)
    try:
        res = M.apply_option(row["doc"], option)
    except M.OptionError as e:
        raise Problem(400, str(e)) from None
    out = {"before": res["before"], "after": res["after"], "delta": M.jround(res["after"] - res["before"])}
    if apply:
        doc = res["project"]
        doc["audit"][-1]["by"] = who(user)["name"]
        _save(conn, row, doc, user, figures=True)
    return out


def rates_from_library(conn, eid: str, library: dict, expected: int | None, user: dict | None) -> None:
    if library["status"] != "REVIEWED":
        raise Problem(409, "This rate library has changes waiting for review. Use it once it is reviewed.")
    row = get_row(conn, eid, lock=True)
    _check_version(row, expected)
    doc = copy.deepcopy(row["doc"])
    reviewed = library["reviewed_at"].date().isoformat() if library["reviewed_at"] else ""
    label = f"{library['client']} rate library v{library['version']} (reviewed by {library['reviewed_by']}, {reviewed})"
    for code in M.RULE_CODES:
        r = library["rates"][code]
        doc["rates"][code] = {k: r[k] for k in ("waste", "pack", "material", "labour")} | {
            "source": f"{label}: {r['source']}", "verified": True}
    _audit(doc, user, f"Applied rates from {label}")
    _save(conn, row, doc, user, figures=True, rate_library={
        "id": library["id"], "client": library["client"], "version": library["version"],
        "reviewed_by": library["reviewed_by"], "reviewed_at": reviewed})


def delete(conn, eid: str) -> None:
    get_row(conn, eid, lock=True)
    if conn.execute(sa.select(db.estimates.c.id).where(db.estimates.c.parent_id == eid)).first():
        raise Problem(409, "Delete its sales and production estimates first.")
    conn.execute(db.estimates.delete().where(db.estimates.c.id == eid))


def delete_job(conn, job_ref: str) -> dict:
    """Everything a deleted job leaves in this engine: its estimates (copies first) and concept projects."""
    e = db.estimates.c
    count = 0
    while True:
        parents = sa.select(e.parent_id).where(e.parent_id.is_not(None))
        n = conn.execute(db.estimates.delete().where(e.job_ref == job_ref, e.id.not_in(parents))).rowcount
        count += n
        if n == 0:
            break
    rapid = conn.execute(db.rapid_projects.delete().where(db.rapid_projects.c.job_ref == job_ref)).rowcount
    return {"estimates": count, "rapid": rapid}


# ------------------------------------------------------------------ suggested measurements

def add_candidates(conn, eid: str, origin: str, items: list[dict], user: dict | None, read_id: str | None = None) -> int:
    """Store suggestions. New DesignGuard figures (or a newer concept option) replace that origin's open ones; an AI
    read replaces open AI suggestions for the same fields."""
    get_row(conn, eid)
    c = db.candidates.c
    stale = sa.and_(c.estimate_id == eid, c.origin == origin, c.status == "OPEN")
    if origin == "AI":
        stale = sa.and_(stale, c.field.in_([i["field"] for i in items]))
    conn.execute(db.candidates.update().where(stale).values(status="DISMISSED", decided_by="Replaced by a newer suggestion",
                                                            decided_at=now()))
    for i in items:
        if i["field"] not in M.FIELD_UNITS:
            raise Problem(400, f"Unknown measurement: {i['field']}")
        conn.execute(db.candidates.insert().values(
            id=new_id(), estimate_id=eid, origin=origin, read_id=read_id, field=i["field"], value=float(i["value"]),
            source=i["source"][:500], reason=(i.get("reason") or "")[:500], status="OPEN", created_at=now()))
    return len(items)


def decide_candidate(conn, eid: str, cid: str, apply: bool, expected: int | None, user: dict | None) -> None:
    cand = conn.execute(sa.select(db.candidates).where(db.candidates.c.id == cid, db.candidates.c.estimate_id == eid)
                        .with_for_update()).mappings().first()
    if cand is None:
        raise Problem(404, "Suggestion not found.")
    if cand["status"] != "OPEN":
        raise Problem(409, "This suggestion was already decided.")
    if apply:
        row = get_row(conn, eid, lock=True)
        _check_version(row, expected)
        doc = copy.deepcopy(row["doc"])
        label = M.FIELD_LABELS[cand["field"]]
        value = int(cand["value"]) if M.FIELD_UNITS[cand["field"]] == "ea" else cand["value"]
        doc["inputs"][cand["field"]] = {"value": value, "verified": False,
                                        "source": f"{ORIGINS[cand['origin']]}: {cand['source']}"[:300]}
        _audit(doc, user, f"Used a suggested value for {label} ({ORIGINS[cand['origin']]})")
        _save(conn, row, doc, user, figures=True)
    conn.execute(db.candidates.update().where(db.candidates.c.id == cid).values(
        status="APPLIED" if apply else "DISMISSED", decided_by=who(user)["name"], decided_at=now()))


# ------------------------------------------------------------------ AI sheet reads

def start_read(conn, eid: str, file_key: str, filename: str, page: int, user: dict | None) -> str:
    row = get_row(conn, eid)
    if row["ai_consent_scope"] == "NONE":
        raise Problem(409, "The client has not agreed to AI for this job. Record their consent on the estimate first.")
    if not file_key.startswith(f"jobs/{row['job_ref']}/"):
        raise Problem(400, "That drawing does not belong to this job.")
    running = conn.execute(sa.select(db.ai_reads.c.id).where(
        db.ai_reads.c.estimate_id == eid, db.ai_reads.c.status == "RUNNING")).first()
    if running:
        raise Problem(409, "An AI read is already running for this estimate.")
    me, rid = who(user), new_id()
    conn.execute(db.ai_reads.insert().values(
        id=rid, estimate_id=eid, file_key=file_key, filename=filename, page=page, status="RUNNING",
        started_by=me["name"], started_by_id=me["id"], started_at=now()))
    return rid


def run_read(rid: str, user: dict | None) -> None:
    """Background: ask the gateway, keep its suggestions. Never raises; a failure is stored on the read."""
    with db.get_engine().begin() as conn:
        read = conn.execute(sa.select(db.ai_reads).where(db.ai_reads.c.id == rid)).mappings().first()
        row = get_row(conn, read["estimate_id"]) if read else None
    if read is None or row is None:
        return
    payload = {"module": "estimating", "job_ref": row["job_ref"], "round_id": row["id"],
               "consent_scope": row["ai_consent_scope"], "file_key": read["file_key"], "filename": read["filename"],
               "page": read["page"], "fields": [{"key": k, "label": label, "unit": unit} for k, label, unit in AI_FIELDS]}
    try:
        out = ai_client.read_quantities(payload, who(user) if user else None)
        items = [{**i, "source": f"{read['filename']} p.{read['page']}: {i['source']}"} for i in out.get("candidates", [])
                 if isinstance(i, dict) and i.get("field") in M.FIELD_UNITS and M.valid(i.get("value"))]
        with db.get_engine().begin() as conn:
            add_candidates(conn, row["id"], "AI", items, user, read_id=rid)
            conn.execute(db.ai_reads.update().where(db.ai_reads.c.id == rid).values(
                status="DONE", notes=str(out.get("notes") or "")[:2000], provider=out.get("provider"),
                model=out.get("model"), found=len(items), finished_at=now()))
    except Exception as e:   # noqa: BLE001 - any failure ends the read with a plain message
        msg = str(e) if isinstance(e, ai_client.GatewayError) else "The AI read failed."
        with db.get_engine().begin() as conn:
            conn.execute(db.ai_reads.update().where(db.ai_reads.c.id == rid).values(
                status="FAILED", error=msg[:500], finished_at=now()))


def recover(conn) -> None:
    """Reads left RUNNING by a stopped engine are marked FAILED."""
    conn.execute(db.ai_reads.update().where(db.ai_reads.c.status == "RUNNING").values(
        status="FAILED", error="The engine restarted during the read. Start it again.", finished_at=now()))
