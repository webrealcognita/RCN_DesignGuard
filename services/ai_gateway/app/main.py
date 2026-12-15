"""AI gateway - FastAPI routes. The one place that talks to AI providers.

Browsers never call this service: the engines call it server-side with X-Service-Token (and X-Acting-User).
Every job is logged in `calls` (no page content, only file hashes, counts, tokens and cost).
"""
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from . import db, jobs, providers, service_auth
from .config import VERSION, settings

app = FastAPI(title="AI gateway", version=VERSION)


@app.middleware("http")
async def service_token_guard(request: Request, call_next):
    """Platform mode (AI_SERVICE_TOKEN set): /api/* needs X-Service-Token, except /api/health."""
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


@app.get("/api/health")
def health():
    return {"ok": True, "version": VERSION}


@app.get("/api/status")
def status():
    s = settings()
    provider = providers.get_provider(s)
    if provider is None:
        return {"provider": "off", "model": None, "location": None, "ready": False,
                "reason": "AI is switched off on the gateway.", "month_spend_usd": 0.0, "cap_usd": None}
    ready, reason = provider.status()
    with db.get_engine().connect() as conn:
        spend = db.month_spend(conn, datetime.now(timezone.utc))
    if ready and provider.paid and spend >= s.cap_usd:
        ready, reason = False, "The monthly AI spending cap has been reached."
    return {"provider": provider.name, "model": provider.model, "location": provider.location, "ready": ready,
            "reason": reason, "month_spend_usd": round(spend, 6), "cap_usd": s.cap_usd if provider.paid else None}


def _job(fn, body, request: Request):
    try:
        return fn(body.model_dump(), request.state.acting_user)
    except jobs.Refused as exc:
        raise HTTPException(exc.status, exc.msg)


@app.post("/api/jobs/read-redlines")
def read_redlines(body: jobs.ReadRequest, request: Request):
    return _job(jobs.read_redlines, body, request)


@app.post("/api/jobs/read-quantities")
def read_quantities(body: jobs.QuantityRequest, request: Request):
    return _job(jobs.read_quantities, body, request)


@app.post("/api/jobs/check-change")
def check_change(body: jobs.CheckRequest, request: Request):
    return _job(jobs.check_change, body, request)


@app.post("/api/jobs/plan-tasks")
def plan_tasks(body: jobs.PlanRequest, request: Request):
    return _job(jobs.plan_tasks, body, request)


@app.post("/api/jobs/explain-feasibility")
def explain_feasibility(body: jobs.FeasibilityRequest, request: Request):
    return _job(jobs.explain_feasibility, body, request)


@app.post("/api/jobs/handover")
def handover(body: jobs.HandoverRequest, request: Request):
    return _job(jobs.handover, body, request)
