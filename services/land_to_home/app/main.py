"""RCN Land-to-Home Intelligence engine - FastAPI routes. Calculations live in screening.py, terrain.py and
plan_check.py (ported from the V4 prototype); the workflow in assessments.py and catalogues.py.

Browsers never call this engine: the web app calls it server-side with X-Service-Token and X-Acting-User. Limits
come from DesignGuard and earthworks rates from AI Estimating, server to server as the signed-in person; the AI
explanation goes through the AI gateway only."""
import threading
from contextlib import asynccontextmanager, contextmanager

import sqlalchemy as sa
from fastapi import FastAPI, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response

from . import ai_client, ai_notes, assessments, catalogues, db, links, report, screening, service_auth
from .assessments import LIMIT_LABELS
from .common import Problem, now
from .config import VERSION
from .identity import require
from .models import (STATES, AssessmentIn, AssessmentUpdate, BatchIn, CatalogueIn, CatalogueUpdate, ChooseIn,
                     ConsentIn, HandoverIn, JobLinkIn, LibraryIn, Versioned)
from .numbers import InputError
from .terrain import RATE_BOUNDS, _label

ID = r"^[0-9a-f]{32}$"


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    with db.get_engine().begin() as conn:   # AI notes a restart interrupted
        for r in conn.execute(sa.select(db.assessments.c.id, db.assessments.c.ai_note)).mappings():
            if (r["ai_note"] or {}).get("status") == "RUNNING":
                conn.execute(db.assessments.update().where(db.assessments.c.id == r["id"]).values(
                    ai_note={**r["ai_note"], "status": "FAILED", "error": "Stopped when the engine restarted."}))
    yield


app = FastAPI(title="RCN Land-to-Home Intelligence", version=VERSION, lifespan=_lifespan)
LABELS = {"expected_version": "Version", "job_ref": "Job", "catalogue_id": "Product range", "maxStoreys": "Storeys"}


@app.exception_handler(Problem)
async def _problem(request, exc: Problem):
    return JSONResponse({"detail": exc.msg}, status_code=exc.status)


@app.exception_handler(RequestValidationError)
async def _invalid(request, exc: RequestValidationError):
    err = (exc.errors() or [{}])[0]
    if err.get("type") == "json_invalid":
        return JSONResponse({"detail": "The request body is not valid JSON."}, status_code=422)
    names = [str(p) for p in err.get("loc", ()) if not str(p).isdigit() and p not in ("body", "query", "path")]
    field = names[-1] if names else ""
    label = LABELS.get(field, field.replace("_", " ").capitalize()) or "Request"
    msg = str(err.get("msg", "is not valid")).removeprefix("Value error, ")
    return JSONResponse({"detail": f"{label}: {msg[0].lower() + msg[1:] if msg else 'is not valid'}."}, status_code=422)


@contextmanager
def _tx():
    with db.get_engine().begin() as conn:
        yield conn


@app.middleware("http")
async def service_token_guard(request, call_next):
    """Platform mode (L2H_SERVICE_TOKEN set): /api/* needs X-Service-Token, except /api/health."""
    request.state.acting_user = None
    token = service_auth.configured_token()
    if token is not None and request.url.path.startswith("/api/") and request.url.path != "/api/health":
        if not service_auth.token_matches(token, request.headers.get("x-service-token")):
            return JSONResponse({"detail": "Service token required"}, status_code=401)
        try:
            request.state.acting_user = service_auth.parse_acting_user(request.headers.get("x-acting-user"))
        except ValueError:
            return JSONResponse({"detail": "Bad X-Acting-User header"}, status_code=400)
    return await call_next(request)


# ------------------------------------------------------------------ general
@app.get("/api/health")
def health():
    return {"ok": True, "version": VERSION}


@app.get("/api/meta")
def meta(user=require("l2h.view")):
    return {"states": list(STATES), "limits": LIMIT_LABELS, "statuses": screening.STATUS,
            "rates": [{"key": k, "label": _label(k), "min": lo, "max": hi} for k, lo, hi in RATE_BOUNDS],
            "disclaimer": screening.DISCLAIMER}


@app.get("/api/ai/status")
def ai_status(user=require("l2h.view")):
    return ai_client.status()


# ------------------------------------------------------------------ product ranges
@app.get("/api/catalogues")
def list_catalogues(user=require("l2h.view")):
    with _tx() as conn:
        return catalogues.list_all(conn)


@app.post("/api/catalogues", status_code=201)
def create_catalogue(body: CatalogueIn, user=require("l2h.edit")):
    with _tx() as conn:
        cid = catalogues.create(conn, body.name, body.client.strip(), [p.model_dump() for p in body.products], user)
        return catalogues.view(conn, cid)


@app.get("/api/catalogues/{cid}")
def get_catalogue(cid: str, user=require("l2h.view")):
    with _tx() as conn:
        return catalogues.view(conn, cid)


@app.put("/api/catalogues/{cid}")
def update_catalogue(cid: str, body: CatalogueUpdate, user=require("l2h.edit")):
    with _tx() as conn:
        catalogues.update(conn, cid, body.expected_version, body.name, body.client.strip(),
                          [p.model_dump() for p in body.products], user)
        return catalogues.view(conn, cid)


@app.post("/api/catalogues/{cid}/review")
def review_catalogue(cid: str, body: Versioned, user=require("l2h.review")):
    with _tx() as conn:
        catalogues.review(conn, cid, body.expected_version, user)
        return catalogues.view(conn, cid)


@app.delete("/api/catalogues/{cid}")
def delete_catalogue(cid: str, user=require("l2h.edit")):
    with _tx() as conn:
        catalogues.delete(conn, cid)
    return {"deleted": cid}


# ------------------------------------------------------------------ assessments
@app.get("/api/assessments")
def list_assessments(job_ref: str | None = Query(None, max_length=40), user=require("l2h.view")):
    with _tx() as conn:
        return assessments.list_all(conn, job_ref)


@app.post("/api/assessments", status_code=201)
def create_assessment(body: AssessmentIn, user=require("l2h.edit")):
    with _tx() as conn:
        aid = assessments.create(conn, body.title, body.client.strip(), body.job_ref, body.training, user)
        return assessments.view(conn, aid)


@app.get("/api/assessments/{aid}")
def get_assessment(aid: str, user=require("l2h.view")):
    with _tx() as conn:
        return assessments.view(conn, aid)


@app.put("/api/assessments/{aid}")
def update_assessment(aid: str, body: AssessmentUpdate, user=require("l2h.edit")):
    with _tx() as conn:
        assessments.update(conn, aid, body, user)
        return assessments.view(conn, aid)


@app.put("/api/assessments/{aid}/job")
def link_job(aid: str, body: JobLinkIn, user=require("l2h.edit")):
    with _tx() as conn:
        assessments.link_job(conn, aid, body.job_ref, user)
        return assessments.view(conn, aid)


@app.delete("/api/assessments/{aid}")
def delete_assessment(aid: str, user=require("l2h.edit")):
    with _tx() as conn:
        assessments.delete(conn, aid)
    return {"deleted": aid}


@app.post("/api/assessments/{aid}/run")
def run_assessment(aid: str, body: Versioned, user=require("l2h.edit")):
    with _tx() as conn:
        assessments.run(conn, aid, body.expected_version, user)
        return assessments.view(conn, aid)


@app.post("/api/assessments/{aid}/plan-review")
def plan_review(aid: str, body: Versioned, user=require("l2h.edit")):
    with _tx() as conn:
        assessments.plan_review(conn, aid, body.expected_version, user)
        return assessments.view(conn, aid)


@app.post("/api/assessments/{aid}/choose")
def choose(aid: str, body: ChooseIn, user=require("l2h.edit")):
    with _tx() as conn:
        assessments.choose(conn, aid, body.expected_version, body.product, user)
        return assessments.view(conn, aid)


@app.post("/api/assessments/{aid}/limits/designguard")
def limits_from_designguard(aid: str, body: Versioned, user=require("l2h.edit")):
    with _tx() as conn:
        row = assessments.get(conn, aid)
    found = links.designguard_limits(row["doc"]["lot"], row["client"], user)
    with _tx() as conn:
        out = assessments.apply_designguard(conn, aid, body.expected_version, found, user)
        return {**out, "assessment": assessments.view(conn, aid)}


@app.post("/api/assessments/{aid}/rates/from-library")
def rates_from_library(aid: str, body: LibraryIn, user=require("l2h.edit")):
    with _tx() as conn:
        row = assessments.get(conn, aid)
        if row["training"]:
            raise Problem(409, "Training assessments keep their fictional rates.")
    lib = links.rate_library(body.library_id, user)
    with _tx() as conn:
        assessments.apply_rate_library(conn, aid, body.expected_version, lib, user)
        return assessments.view(conn, aid)


@app.put("/api/assessments/{aid}/consent")
def consent(aid: str, body: ConsentIn, user=require("l2h.edit")):
    with _tx() as conn:
        assessments.set_consent(conn, aid, body.scope, user)
        return assessments.view(conn, aid)


@app.post("/api/assessments/{aid}/ai/explain", status_code=202)
def ai_explain(aid: str, body: Versioned, user=require("l2h.edit")):
    with _tx() as conn:
        payload, note = ai_notes.start(conn, aid, body.expected_version, user)
    threading.Thread(target=ai_notes.run, args=(aid, payload, note, user), daemon=True).start()
    with _tx() as conn:
        return assessments.view(conn, aid)


@app.post("/api/assessments/{aid}/ai/stop")
def ai_stop(aid: str, user=require("l2h.edit")):
    with _tx() as conn:
        ai_notes.stop(conn, aid, user)
        return assessments.view(conn, aid)


@app.get("/api/assessments/{aid}/concept")
def concept(aid: str, user=require("l2h.view")):
    with _tx() as conn:
        return assessments.concept(assessments.get(conn, aid))


@app.post("/api/assessments/{aid}/handover")
def handover(aid: str, body: HandoverIn, user=require("l2h.edit")):
    with _tx() as conn:
        assessments.record_handover(conn, aid, body.rapid_id, user)
        return assessments.view(conn, aid)


@app.get("/api/assessments/{aid}/report.pdf")
def report_pdf(aid: str, user=require("l2h.view")):
    with _tx() as conn:
        row = assessments.get(conn, aid)
    name = f"land-to-home-{aid[:8]}.pdf"
    return Response(report.report_pdf(row), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.get("/api/assessments/{aid}/shortlist.csv")
def shortlist_csv(aid: str, user=require("l2h.view")):
    with _tx() as conn:
        row = assessments.get(conn, aid)
    if not row["result"]:
        raise Problem(409, "Match the designs first.")
    return Response("﻿" + report.shortlist_csv(row), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="shortlist-{aid[:8]}.csv"'})


@app.delete("/api/jobs/{job_ref}/assessments")
def delete_job_assessments(job_ref: str, user=require("l2h.edit")):
    with _tx() as conn:
        return {"deleted": assessments.delete_for_job(conn, job_ref)}


# ------------------------------------------------------------------ estate batch
@app.post("/api/batch")
def batch(body: BatchIn, user=require("l2h.edit")):
    """Many lots against one range (land developers): per lot, each design's result or the lot's input error.
    Nothing is stored; each lot carries its own full inputs."""
    with _tx() as conn:
        c = catalogues.get(conn, body.catalogue_id)
    if not c["training"] and c["status"] != "REVIEWED":
        raise Problem(409, "Only a reviewed product range is matched to real lots.")
    out = []
    for i, lot in enumerate(body.lots, start=1):
        ref = str(lot.get("ref") or lot.get("lot") or i)[:40]
        try:
            res = screening.analyze(lot, list(c["products"]))
        except (InputError, TypeError, AttributeError) as e:
            out.append({"ref": ref, "error": str(e) if isinstance(e, InputError) else "The lot record is not valid."})
            continue
        out.append({"ref": ref, "designs": [
            {"name": r["product"]["name"], "status": r["status"], "status_text": r["status_text"],
             "failures": r["failures"], "build": (r["best"] or {}).get("build"),
             "earthworks": ((r["best"] or {}).get("earthworks") or {}).get("cost")} for r in res["results"]]})
    return {"catalogue": {k: c[k] for k in ("id", "name", "status", "training", "version")}, "training": c["training"],
            "lots": out, "run_at": now().isoformat(), "disclaimer": screening.DISCLAIMER}
