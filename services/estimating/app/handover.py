"""Concept option -> measured estimate. The chosen option's figures become suggestions (origin RAPID) on the job's
master estimate; nothing is filled until an estimator applies and checks each one. A training concept (fictional)
only ever feeds a training estimate."""
import sqlalchemy as sa

from . import db
from . import estimates as E
from . import rapid as R
from . import rapid_store
from .estimates import Problem

CHECK = " Concept figure: measure it from the drawings before ticking it."


def is_training(doc: dict) -> bool:
    return bool(doc.get("demo")) or str(doc.get("rateSource") or "").startswith("Training rates (fictional)")


def items(doc: dict, index: int) -> list[dict]:
    """Measured-estimate suggestions from one priced option. Raises Problem when the option is not priced."""
    scenarios = doc.get("scenarios") or []
    if not 0 <= index < len(scenarios):
        raise Problem(400, "That option does not exist.")
    s = scenarios[index]
    res = R.calc(doc, s)
    if res["issues"]:
        raise Problem(409, f"Option '{s['name']}' is not priced yet: {res['issues'][0]}")
    v, q = s["values"], {r["key"]: r["qty"] for r in res["rows"]}
    found = [
        ("slab", q["foundation"], "Ground floor living plus garage; the porch is not in the slab."),
        ("perimeter", v["groundPerim"] + v["upperPerim"], "Ground plus upper enclosed perimeter."),
        ("height", v["groundHeight"], "Ground floor external wall height."),
        ("extOpen", v["openings"], "Total external opening area."),
        ("roof", q["roofCover"], "Sloped roof area including porch and overhang, from the roof pitch."),
        ("ceiling", res["living"], "Living area; add the garage if its ceiling is lined."),
        ("toilets", v["baths"] + v["powder"], "One WC per bathroom and powder room."),
    ]
    return [{"field": f, "value": round(float(val), 3), "reason": (note + CHECK)[:500]} for f, val, note in found if val >= 0]


def _master(conn, job_ref: str, training: bool) -> str | None:
    rows = conn.execute(sa.select(db.estimates).where(db.estimates.c.job_ref == job_ref, db.estimates.c.kind == "MASTER")
                        .order_by(db.estimates.c.created_at)).mappings().all()
    return next((r["id"] for r in rows if bool(r["doc"]["meta"].get("demo")) == training), None)


def handover(conn, pid: str, index: int, user: dict | None) -> dict:
    row = rapid_store.get(conn, pid)
    if not row["job_ref"]:
        raise Problem(409, "Only a concept estimate started from a job can start its measured estimate.")
    doc, training = row["doc"], is_training(row["doc"])
    found = items(doc, index)
    name = doc["scenarios"][index]["name"]
    eid = _master(conn, row["job_ref"], training)
    created = eid is None
    if created:
        eid = E.create(conn, job_ref=row["job_ref"], title="Master estimate", client=doc.get("client") or "",
                       project="", region=doc.get("region") or "", training=training, consent="NONE", user=user)
    source = f"Concept estimate '{row['title']}' v{row['version']}, option '{name}'"
    E.add_candidates(conn, eid, "RAPID", [i | {"source": source} for i in found], user)
    return {"estimate_id": eid, "created": created, "suggestions": len(found)}
