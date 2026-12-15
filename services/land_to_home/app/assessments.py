"""Lot assessments: the stored document, runs of the calculators, the chosen design and its hand-over.

Every result is kept with the document version it was made from; an edit makes it out of date until re-run. A
limit taken from DesignGuard keeps its rule, clause and validation only while its value is unchanged; a person's
edit makes it a manual entry. Real assessments use a reviewed product range; training ones the fictional range."""
import sqlalchemy as sa

from . import catalogues, db, explain, plan_check, screening
from .common import STALE, Problem, new_id, now, record, who
from .models import LIMIT_KEYS, Doc
from .numbers import InputError
from .terrain import RATE_KEYS, TRAINING_RATES

LIMIT_LABELS = {"front": "Front setback (m)", "rear": "Rear setback (m)", "left": "Left side setback (m)",
                "right": "Right side setback (m)", "coverage": "Site coverage (max %)",
                "permeable": "Permeable area (min %)", "height": "Building height (max m)",
                "maxStoreys": "Storeys (max)"}
DG_MEASURES = {"front_setback_m": ("front",), "rear_setback_m": ("rear",), "side_setback_m": ("left", "right"),
               "building_height_m": ("height",), "storeys": ("maxStoreys",), "site_coverage_pct": ("coverage",),
               "permeable_pct": ("permeable",)}
SUMMARY = ("id", "job_ref", "title", "client", "training", "catalogue_id", "version", "result_of", "chosen",
           "created_by", "created_at", "updated_at")


def blank_limit(value=None, source: str = "") -> dict:
    return {"value": value, "source": source, "from": "MANUAL", "rule_id": None, "clause": None, "validated": False,
            "on_breach": None}


def blank_doc() -> dict:
    d = Doc().model_dump()
    d["limits"] = {k: blank_limit() for k in LIMIT_KEYS}
    d["terrain"]["rates"] = {k: None for k in RATE_KEYS}
    return d


def training_doc() -> dict:
    """The V4 prototype's demonstration lot (fictional): a 14 x 32 m lot facing south with a gentle rise."""
    d = blank_doc()
    src = "Training example (fictional)"
    d["lot"].update(address="1 Example Street, Sample Estate (fictional)", state="VIC", width=14, depth=32, facing="S",
                    soil="Unknown", land_cost=310000, source=src)
    for k, v in {"front": 4.5, "rear": 3, "left": 1, "right": 1, "coverage": 60, "permeable": 20, "height": 8.5,
                 "maxStoreys": 2}.items():
        d["limits"][k] = blank_limit(v, src)
    d["exclusions"] = [{"name": "Drainage easement (fictional)", "x": 0, "y": 30, "w": 14, "d": 2}]
    d["costs"].update(site_base=18000, slope_rate=10000, fall=0.6, contingency=8, paving=40, facade=3000, estate=4000,
                      services=5000, source="Training allowances (fictional), illustration only")
    d["terrain"].update(mode="corners", source="Training levels (fictional)", datum="AHD (fictional)",
                        corners={"fl": 100.0, "fr": 100.3, "rl": 101.4, "rr": 101.8}, rates=dict(TRAINING_RATES),
                        rate_source="Training rates (fictional), illustration only")
    d["brief"].update(budget=390000, bedrooms=3, product_type="Any")
    d["plan"].update(name="Aspire L-plan (training)", revision="A", height=4.5, storeys=1, parts=[
        {"name": "Main house", "x": 0, "y": 0, "w": 9, "d": 18}, {"name": "Garage", "x": 9, "y": 0, "w": 3, "d": 6}])
    return d


# ------------------------------------------------------------------ rows
def get(conn, aid: str, lock: bool = False):
    q = sa.select(db.assessments).where(db.assessments.c.id == aid)
    row = conn.execute(q.with_for_update() if lock else q).mappings().first()
    if row is None:
        raise Problem(404, "Assessment not found.")
    return row


def list_all(conn, job_ref: str | None = None) -> list[dict]:
    q = sa.select(*[db.assessments.c[k] for k in SUMMARY]).order_by(db.assessments.c.updated_at.desc())
    if job_ref:
        q = q.where(db.assessments.c.job_ref == job_ref)
    out = []
    for r in conn.execute(q).mappings():
        v = dict(r)
        v["result_stale"] = r["result_of"] is not None and r["result_of"] != r["version"]
        v["chosen"] = (r["chosen"] or {}).get("name")
        out.append(v)
    return out


def view(conn, aid: str) -> dict:
    row = get(conn, aid)
    v = dict(row)
    ver = row["version"]
    v["result_stale"] = row["result"] is not None and row["result_of"] != ver
    v["plan_stale"] = row["plan_result"] is not None and row["plan_of"] != ver
    v["chosen_stale"] = row["chosen"] is not None and row["chosen_of"] != ver
    note = row["ai_note"] or {}
    v["ai_stale"] = bool(note) and note.get("of") != ver
    v["catalogue"] = None
    if row["catalogue_id"]:
        c = conn.execute(sa.select(db.catalogues).where(db.catalogues.c.id == row["catalogue_id"])).mappings().first()
        if c:
            v["catalogue"] = {k: c[k] for k in ("id", "name", "status", "training", "version")}
    v["summary"] = explain.local_summary(row["result"]) if row["result"] else None
    v["history"] = [dict(h) for h in conn.execute(
        sa.select(db.history).where(db.history.c.assessment_id == aid).order_by(db.history.c.id.desc()).limit(50)
    ).mappings()]
    return v


def create(conn, title: str, client: str, job_ref: str | None, training: bool, user: dict | None) -> str:
    if training and job_ref:
        raise Problem(409, "A training example cannot be linked to a job.")
    me, aid, t = who(user), new_id(), now()
    cat = catalogues.training_range(conn, user) if training else None
    title = f"{title} (training)" if training and "(training)" not in title.lower() else title
    conn.execute(db.assessments.insert().values(
        id=aid, job_ref=job_ref, title=title, client=client, training=training, catalogue_id=cat,
        doc=training_doc() if training else blank_doc(), version=1, created_by=me["name"], created_by_id=me["id"],
        created_at=t, updated_at=t))
    record(conn, aid, user, "Created", "training example (fictional)" if training else "")
    return aid


def _check_version(row, expected: int) -> None:
    if row["version"] != expected:
        raise Problem(409, STALE)


def _save_doc(conn, row, doc: dict, **extra) -> None:
    conn.execute(db.assessments.update().where(db.assessments.c.id == row["id"]).values(
        doc=doc, version=row["version"] + 1, updated_at=now(), **extra))


def merge_limits(old: dict, new: dict) -> dict:
    """DesignGuard provenance survives only while the value is unchanged; otherwise the limit is a manual entry."""
    out = {}
    for k in LIMIT_KEYS:
        o, n = old.get(k) or {}, new.get(k) or {}
        if o.get("from") == "DESIGNGUARD" and n.get("value") == o.get("value"):
            out[k] = o
        else:
            out[k] = blank_limit(n.get("value"), (n.get("source") or "").strip())
    return out


def _merge_terrain(old: dict, new: dict) -> dict:
    lib = old.get("rate_library")
    if lib and all(new["rates"].get(k) == lib.get(k) for k in ("cutRate", "importRate")):
        new["rate_library"] = lib
    return new


def update(conn, aid: str, body, user: dict | None) -> None:
    row = get(conn, aid, lock=True)
    _check_version(row, body.expected_version)
    doc = body.doc.model_dump()
    doc["limits"] = merge_limits(row["doc"].get("limits") or {}, doc["limits"])
    doc["terrain"] = _merge_terrain(row["doc"].get("terrain") or {}, doc["terrain"])
    cat = body.catalogue_id if body.catalogue_id is not None else row["catalogue_id"]
    if row["training"]:
        cat = row["catalogue_id"]
    elif cat:
        c = catalogues.get(conn, cat)
        if c["training"]:
            raise Problem(409, "Real lots use your own product range, not the fictional training range.")
    title = body.title
    if row["training"] and "(training)" not in title.lower():
        title = f"{title} (training)"
    _save_doc(conn, row, doc, title=title, client=body.client, catalogue_id=cat or None)
    record(conn, aid, user, "Edited")


def link_job(conn, aid: str, job_ref: str, user: dict | None) -> None:
    """Attach the assessment to a job once; the version is unchanged (no figures change)."""
    row = get(conn, aid, lock=True)
    if row["training"]:
        raise Problem(409, "A training example cannot be linked to a job.")
    if row["job_ref"] == job_ref:
        return
    if row["job_ref"]:
        raise Problem(409, f"This assessment already belongs to job {row['job_ref']}.")
    conn.execute(db.assessments.update().where(db.assessments.c.id == aid).values(job_ref=job_ref, updated_at=now()))
    record(conn, aid, user, "Linked to job", job_ref)


def delete(conn, aid: str) -> None:
    get(conn, aid, lock=True)
    conn.execute(db.assessments.delete().where(db.assessments.c.id == aid))


def delete_for_job(conn, job_ref: str) -> int:
    return conn.execute(db.assessments.delete().where(db.assessments.c.job_ref == job_ref)).rowcount


# ------------------------------------------------------------------ calculator inputs
def terrain_input(t: dict) -> dict | None:
    if t.get("mode") in (None, "off"):
        return None
    if t["mode"] == "corners":
        c = t.get("corners") or {}
        if any(c.get(k) is None for k in ("fl", "fr", "rl", "rr")):
            raise InputError("Enter all four corner levels, or switch terrain off.")
        grid = [[c["fl"], c["fr"]], [c["rl"], c["rr"]]]
    else:
        grid = t.get("grid")
        if not grid:
            raise InputError("Paste the elevation grid, or switch terrain off.")
    missing = [k for k in RATE_KEYS if (t.get("rates") or {}).get(k) is None]
    if missing:
        raise InputError("Enter every earthworks rate (" + ", ".join(missing[:4]) + (" ..." if len(missing) > 4 else "")
                         + "), or switch terrain off.")
    src = ", ".join(x for x in (t.get("source"), t.get("datum"), t.get("survey_date")) if x) or "Unspecified"
    return {"mode": t["mode"], "grid": grid, "fixed": t.get("fixed"), "source": src, **t["rates"]}


def flat_lot(doc: dict) -> dict:
    """The document as the calculators' lot (the V4 field names)."""
    lot, lim, c, b = doc["lot"], doc["limits"], doc["costs"], doc["brief"]
    return {"width": lot.get("width"), "depth": lot.get("depth"), "facing": lot.get("facing") or None,
            **{k: (lim.get(k) or {}).get("value") for k in LIMIT_KEYS},
            "fall": c.get("fall"), "siteBase": c.get("site_base"), "slopeRate": c.get("slope_rate"),
            "contingency": c.get("contingency"), "paving": c.get("paving"), "facadeCost": c.get("facade"),
            "estateCost": c.get("estate"), "servicesCost": c.get("services"), "landCost": lot.get("land_cost"),
            "budget": b.get("budget"), "bedrooms": b.get("bedrooms"), "productType": b.get("product_type") or "Any",
            "source": lot.get("source") or "", "verified": bool(lot.get("verified")), "corner": bool(lot.get("corner")),
            "overlays": lot.get("overlays") or "", "soil": lot.get("soil") or "Unknown",
            "obstacles": doc.get("exclusions") or [], "terrain": terrain_input(doc.get("terrain") or {})}


def products_for(conn, row) -> tuple[list[dict], dict]:
    if not row["catalogue_id"]:
        raise Problem(409, "Choose a reviewed product range first.")
    c = catalogues.get(conn, row["catalogue_id"])
    if c["training"] != row["training"]:
        raise Problem(409, "Training assessments use the fictional range; real lots use your own range.")
    if not row["training"] and c["status"] != "REVIEWED":
        raise Problem(409, f"The product range '{c['name']}' is a draft: someone other than its last editor reviews it "
                           "before it is matched to real lots.")
    if not c["products"]:
        raise Problem(409, "The product range has no designs.")
    return list(c["products"]), {k: c[k] for k in ("id", "name", "status", "training", "version")}


def run(conn, aid: str, expected: int, user: dict | None) -> None:
    row = get(conn, aid, lock=True)
    _check_version(row, expected)
    products, cat = products_for(conn, row)
    try:
        result = screening.analyze(flat_lot(row["doc"]), products)
    except InputError as e:
        raise Problem(422, str(e))
    me = who(user)
    result |= {"catalogue": cat, "run_by": me["name"], "run_at": now().isoformat(), "training": row["training"],
               "limits": {k: {kk: v.get(kk) for kk in ("value", "source", "from", "rule_id", "clause", "validated")}
                          for k, v in row["doc"]["limits"].items()}}
    conn.execute(db.assessments.update().where(db.assessments.c.id == aid).values(
        result=result, result_of=row["version"], updated_at=now()))
    fits = sum(1 for r in result["results"] if r["best"])
    record(conn, aid, user, "Matched designs", f"{fits} of {len(result['results'])} designs fit ({cat['name']})")


def plan_review(conn, aid: str, expected: int, user: dict | None) -> None:
    row = get(conn, aid, lock=True)
    _check_version(row, expected)
    doc = row["doc"]
    p = doc["plan"]
    meta = {k: {"validated": bool(v.get("validated")), "on_breach": v.get("on_breach")}
            for k, v in doc["limits"].items()}
    lot = flat_lot({**doc, "terrain": {"mode": "off"}})
    try:
        res = plan_check.assess(lot, p, {"exclusionsConfirmed": doc.get("exclusions_confirmed"), "mirror": p.get("mirror"),
                                         "mode": p.get("mode"), "x": p.get("x"), "y": p.get("y")}, meta)
    except InputError as e:
        raise Problem(422, str(e))
    for r in res["rows"]:
        lim = [doc["limits"].get(k) or {} for k in r["limits"]]
        r["source"] = "; ".join(dict.fromkeys(l.get("source") or "no source" for l in lim)) if lim else "No-build zones"
        r["rule_ids"] = [l["rule_id"] for l in lim if l.get("rule_id")]
    res |= {"run_by": who(user)["name"], "run_at": now().isoformat(), "training": row["training"]}
    conn.execute(db.assessments.update().where(db.assessments.c.id == aid).values(
        plan_result=res, plan_of=row["version"], updated_at=now()))
    record(conn, aid, user, "Floor plan review", res["outcome_text"])


def current_result(row) -> dict:
    if not row["result"]:
        raise Problem(409, "Match the designs first.")
    if row["result_of"] != row["version"]:
        raise Problem(409, "The lot changed since the designs were matched: match them again first.")
    return row["result"]


def choose(conn, aid: str, expected: int, name: str, user: dict | None) -> None:
    row = get(conn, aid, lock=True)
    _check_version(row, expected)
    result = current_result(row)
    hit = next((r for r in result["results"] if r["product"]["name"] == name), None)
    if hit is None:
        raise Problem(404, "That design is not in the matched results.")
    if not hit["best"]:
        raise Problem(409, "That design is not suitable as supplied: " + "; ".join(hit["failures"]))
    me = who(user)
    chosen = {"name": name, "product": hit["product"], "best": hit["best"], "status": hit["status"],
              "status_text": hit["status_text"], "range": hit["range"], "footprint": hit["footprint"],
              "coverage": hit["coverage"], "permeability": hit["permeability"], "chosen_by": me["name"],
              "chosen_at": now().isoformat()}
    conn.execute(db.assessments.update().where(db.assessments.c.id == aid).values(
        chosen=chosen, chosen_of=row["version"], updated_at=now()))
    record(conn, aid, user, "Chose a design", f"{name}{' (mirrored)' if hit['best']['mirrored'] else ''}")


# ------------------------------------------------------------------ links to the other modules
def apply_designguard(conn, aid: str, expected: int, found: dict, user: dict | None) -> dict:
    """Limits from DesignGuard's applicable rules. Unresolved measures keep what the person entered."""
    row = get(conn, aid, lock=True)
    _check_version(row, expected)
    doc = row["doc"]
    limits = dict(doc["limits"])
    applied = []
    for measure, keys in DG_MEASURES.items():
        m = (found.get("limits") or {}).get(measure)
        if not m:
            continue
        state = "validated" if m.get("validated") else "draft rule"
        for k in keys:
            limits[k] = {"value": m["value"], "source": f"DesignGuard {m['rule_id']}: {m.get('clause') or ''} ({state})"[:300],
                         "from": "DESIGNGUARD", "rule_id": m["rule_id"], "clause": m.get("clause"),
                         "validated": bool(m.get("validated")), "on_breach": m.get("on_breach")}
            applied.append({"limit": k, "label": LIMIT_LABELS[k], "value": m["value"], "rule_id": m["rule_id"],
                            "validated": bool(m.get("validated"))})
    unresolved = [{**u, "limits": list(DG_MEASURES.get(u["measure"], ()))} for u in found.get("unresolved") or []
                  if u["measure"] not in (found.get("limits") or {})]
    if applied:
        _save_doc(conn, row, {**doc, "limits": limits})
        record(conn, aid, user, "Limits from DesignGuard", f"{len(applied)} limits; {len(unresolved)} need a person")
    return {"applied": applied, "unresolved": unresolved, "rules_considered": found.get("rules_considered", 0)}


def apply_rate_library(conn, aid: str, expected: int, lib: dict, user: dict | None) -> None:
    """Excavation (BOQ line 020) and imported fill (021) rates from a reviewed AI Estimating rate library."""
    row = get(conn, aid, lock=True)
    _check_version(row, expected)
    if lib.get("status") != "REVIEWED":
        raise Problem(409, "Only a reviewed AI Estimating rate library can set rates.")
    rates = lib.get("rates") or {}

    def rate(code: str) -> float:
        r = rates.get(code) or {}
        if not isinstance(r.get("material"), (int, float)) or not isinstance(r.get("labour"), (int, float)):
            raise Problem(409, f"The rate library has no rate for line {code}.")
        return round(float(r["material"]) + float(r["labour"]), 2)

    cut, imp = rate("020"), rate("021")
    doc = row["doc"]
    t = dict(doc["terrain"])
    t["rates"] = {**(t.get("rates") or {}), "cutRate": cut, "importRate": imp}
    label = (f"AI Estimating rate library {lib.get('client')} {lib.get('region')} v{lib.get('version')}, reviewed by "
             f"{lib.get('reviewed_by')}" + (f", effective {lib['effective_date']}" if lib.get("effective_date") else ""))
    t["rate_library"] = {"id": lib.get("id"), "label": label, "cutRate": cut, "importRate": imp}
    t["rate_source"] = (f"Excavation and imported fill: {label}. Other rates: {t.get('rate_source') or 'not stated'}")[:500]
    _save_doc(conn, row, {**doc, "terrain": t})
    record(conn, aid, user, "Rates from AI Estimating", label)


def concept(row) -> dict:
    """What a concept estimate (AI Rapid Estimate) starts from: the chosen design and its site allowance."""
    current_result(row)
    ch = row["chosen"]
    if not ch or row["chosen_of"] != row["version"]:
        raise Problem(409, "Choose a design from the current results first.")
    p, best = ch["product"], ch["best"]
    site = best["breakdown"]["earthworksOrSlope"]
    earth = best.get("earthworks")
    notes = [f"Design {p['name']}{' (mirrored)' if best['mirrored'] else ''} chosen in Land-to-Home on "
             f"{ch['chosen_at'][:10]} by {ch['chosen_by']}.",
             ("Additional site allowance = indicative earthworks and retaining from the lot's levels "
              f"({earth['source']})." if earth else
              "Additional site allowance = the lot's fall x slope allowance (no levels entered).")]
    values = {"siteExtra": round(site)}
    if p["storeys"] == 1:
        values["ground"] = p["area"]
        notes.append("Ground floor living = the design's catalogue area: check it leaves out the garage and porch.")
    else:
        notes.append("Two-storey design: split the floor area between ground and upper floor.")
    budget = row["doc"]["brief"].get("budget")
    lot = row["doc"]["lot"]
    return {"title": f"{p['name']} concept - {row['title']}"[:150], "client": row["client"],
            "region": lot.get("state") or "", "job_ref": row["job_ref"], "training": row["training"],
            "scenario": {"name": f"{p['name']}{' (mirrored)' if best['mirrored'] else ''}"[:80], "values": values},
            "target": budget or None, "notes": notes}


def record_handover(conn, aid: str, rapid_id: str, user: dict | None) -> None:
    row = get(conn, aid, lock=True)
    concept(row)
    me = who(user)
    conn.execute(db.assessments.update().where(db.assessments.c.id == aid).values(
        rapid={"id": rapid_id, "by": me["name"], "at": now().isoformat(), "design": row["chosen"]["name"]},
        updated_at=now()))
    record(conn, aid, user, "Started a concept estimate", f"AI Rapid Estimate {rapid_id[:8]} for {row['chosen']['name']}")


def set_consent(conn, aid: str, scope: str, user: dict | None) -> None:
    get(conn, aid, lock=True)
    conn.execute(db.assessments.update().where(db.assessments.c.id == aid).values(ai_consent_scope=scope))
    record(conn, aid, user, "AI consent", scope)
