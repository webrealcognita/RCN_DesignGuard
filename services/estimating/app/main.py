"""AI Estimating engine - FastAPI routes. Calculations live in measured.py and rapid.py, workflow rules in
estimates.py, rates.py and rapid_store.py.

Browsers never call this engine: the web app calls it server-side with X-Service-Token and X-Acting-User.
"""
import re
from contextlib import asynccontextmanager, contextmanager
from datetime import date
from typing import Literal

from fastapi import BackgroundTasks, FastAPI, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, field_validator

from . import ai_client, db, estimates, handover, rapid, rapid_store, rates, service_auth
from . import measured as M
from .config import VERSION
from .estimates import Problem
from .identity import require


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    with db.get_engine().begin() as conn:
        estimates.recover(conn)
    yield


app = FastAPI(title="RCN AI Estimating", version=VERSION, lifespan=_lifespan)

JOB_REF = re.compile(r"^[A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?$")
ID = r"^[0-9a-f]{32}$"
LABELS = {"expected_version": "Version", "ai_consent_scope": "AI consent", "job_ref": "Job", "rateSource": "Rate source",
          "desc": "Description", "net": "Net quantity", "qty": "Order quantity", "effective_date": "Effective date"}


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
    return JSONResponse({"detail": f"{label}: {msg[0].lower() + msg[1:] if msg else 'is not valid'}."},
                        status_code=422)


@contextmanager
def _tx():
    with db.get_engine().begin() as conn:
        yield conn


@app.middleware("http")
async def service_token_guard(request, call_next):
    """Platform mode (EST_SERVICE_TOKEN set): /api/* needs X-Service-Token; optional X-Acting-User is parsed."""
    request.state.acting_user = None
    token = service_auth.configured_token()
    if token is not None and request.url.path.startswith("/api/"):
        if not service_auth.token_matches(token, request.headers.get("x-service-token")):
            return JSONResponse({"detail": "Service token required"}, status_code=401)
        try:
            request.state.acting_user = service_auth.parse_acting_user(request.headers.get("x-acting-user"))
        except ValueError:
            return JSONResponse({"detail": "Bad X-Acting-User header"}, status_code=400)
    return await call_next(request)


# ------------------------------------------------------------------ request bodies

def _text(value: str, lo: int, hi: int) -> str:
    value = (value or "").strip()
    if not lo <= len(value) <= hi:
        raise ValueError(f"use {lo} to {hi} characters")
    return value


Consent = Literal["NONE", "LOCAL", "EXTERNAL"]
Num = float | None


class EstimateIn(BaseModel):
    job_ref: str
    title: str = "Master estimate"
    client: str = Field("", max_length=150)
    project: str = Field("", max_length=200)
    region: str = Field("", max_length=50)
    training: bool = False
    ai_consent_scope: Consent = "NONE"

    @field_validator("job_ref")
    @classmethod
    def _ref(cls, v: str) -> str:
        if not JOB_REF.match(v):
            raise ValueError("use a job number like A1-0001-26")
        return v

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        return _text(v, 3, 150)


class MetaIn(BaseModel):
    client: str | None = Field(None, max_length=150)
    project: str | None = Field(None, max_length=200)
    region: str | None = Field(None, max_length=50)
    revision: str | None = Field(None, max_length=10)
    estimator: str | None = Field(None, max_length=120)
    currency: str | None = Field(None, max_length=3)
    margin: Num = Field(None, ge=0, lt=100)
    tax: Num = Field(None, ge=0, le=100)
    contingency: Num = Field(None, ge=0, le=100)


class InputIn(BaseModel):
    value: Num = Field(None, ge=0, le=1e7)
    source: str | None = Field(None, max_length=300)
    verified: bool | None = None


class RateIn(BaseModel):
    material: Num = Field(None, ge=0, le=1e7)
    labour: Num = Field(None, ge=0, le=1e7)
    waste: Num = Field(None, ge=0, le=100)
    pack: Num = Field(None, gt=0, le=1e6)
    source: str | None = Field(None, max_length=300)
    verified: bool | None = None


class CustomLine(BaseModel):
    code: str = Field(max_length=20)
    trade: str = Field(max_length=60)
    desc: str = Field(max_length=200)
    unit: str = Field(max_length=12)
    net: Num = Field(None, ge=0, le=1e7)
    qty: Num = Field(None, ge=0, le=1e7)
    material: Num = Field(None, ge=0, le=1e7)
    labour: Num = Field(None, ge=0, le=1e7)
    source: str = Field("", max_length=300)
    rateSource: str = Field("", max_length=300)
    verified: bool = False


class Delta(BaseModel):
    code: str = Field(max_length=20)
    net: float = Field(ge=-1e7, le=1e7)
    qty: float = Field(ge=-1e7, le=1e7)
    reason: str = Field(max_length=300)
    verified: bool = False


class EstimateUpdate(BaseModel):
    expected_version: int
    title: str | None = None
    ai_consent_scope: Consent | None = None
    meta: MetaIn | None = None
    inputs: dict[str, InputIn] | None = Field(None, max_length=60)
    rates: dict[str, RateIn] | None = Field(None, max_length=60)
    custom: list[CustomLine] | None = Field(None, max_length=100)
    deltas: list[Delta] | None = Field(None, max_length=200)
    checks: dict[str, bool] | None = None

    @field_validator("title")
    @classmethod
    def _title(cls, v: str | None) -> str | None:
        return None if v is None else _text(v, 3, 150)

    def as_changes(self) -> dict:
        out = {"expected_version": self.expected_version, "title": self.title,
               "ai_consent_scope": self.ai_consent_scope, "checks": self.checks}
        if self.meta is not None:
            out["meta"] = self.meta.model_dump(exclude_unset=True)
        for key in ("inputs", "rates"):
            if getattr(self, key) is not None:
                out[key] = {k: v.model_dump(exclude_unset=True) for k, v in getattr(self, key).items()}
        for key in ("custom", "deltas"):
            if getattr(self, key) is not None:
                out[key] = [x.model_dump() for x in getattr(self, key)]
        return out


class Versioned(BaseModel):
    expected_version: int


class ForkIn(BaseModel):
    kind: Literal["SALES", "PRODUCTION"]


class OptionIn(BaseModel):
    expected_version: int
    option: dict
    apply: bool = False


class LibraryUse(BaseModel):
    expected_version: int
    library_id: str = Field(pattern=ID)


class CandidateItem(BaseModel):
    field: str = Field(max_length=40)
    value: float = Field(ge=0, le=1e7)
    source: str = Field(min_length=1, max_length=500)
    reason: str = Field("", max_length=500)


class CandidatesIn(BaseModel):
    origin: Literal["DESIGNGUARD"]
    items: list[CandidateItem] = Field(max_length=60)


class DecideIn(BaseModel):
    expected_version: int | None = None


class ReadIn(BaseModel):
    file_key: str = Field(min_length=3, max_length=200, pattern=r"^[A-Za-z0-9/_.-]+$")
    filename: str = Field(min_length=1, max_length=250)
    page: int = Field(ge=1, le=2000)


class LibraryIn(BaseModel):
    client: str
    region: str = Field("", max_length=50)
    from_estimate: str | None = Field(None, pattern=ID)

    @field_validator("client")
    @classmethod
    def _client(cls, v: str) -> str:
        return _text(v, 2, 150)


class LibraryRate(BaseModel):
    material: Num = Field(None, ge=0, le=1e7)
    labour: Num = Field(None, ge=0, le=1e7)
    waste: Num = Field(None, ge=0, le=100)
    pack: Num = Field(None, gt=0, le=1e6)
    source: str | None = Field(None, max_length=300)


class LibraryUpdate(BaseModel):
    expected_version: int
    client: str | None = Field(None, min_length=2, max_length=150)
    region: str | None = Field(None, max_length=50)
    effective_date: date | None = None
    rates: dict[str, LibraryRate] | None = Field(None, max_length=60)


class RapidIn(BaseModel):
    title: str
    client: str = Field("", max_length=150)
    region: str = Field("", max_length=50)
    job_ref: str | None = None
    training: bool = False

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        return _text(v, 3, 150)

    @field_validator("job_ref")
    @classmethod
    def _ref(cls, v: str | None) -> str | None:
        if v and not JOB_REF.match(v):
            raise ValueError("use a job number like A1-0001-26")
        return v or None


class Scenario(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    values: dict[str, Num]

    @field_validator("values")
    @classmethod
    def _known(cls, v: dict) -> dict:
        unknown = [k for k in v if k not in rapid.VARIABLE_KEYS]
        if unknown:
            raise ValueError(f"unknown design variable {unknown[0]}")
        return {k: v.get(k) for k in rapid.VARIABLE_KEYS}


class Reference(BaseModel):
    name: str = Field("", max_length=120)
    date: str = Field("", max_length=10)
    source: str = Field("", max_length=300)
    client: str = Field("", max_length=150)
    region: str = Field("", max_length=50)
    currency: str = Field("AUD", max_length=3)
    area: Num = Field(None, ge=0)
    cost: Num = Field(None, ge=0)
    factor: Num = Field(None, ge=0)


class RapidDoc(BaseModel):
    client: str = Field("", max_length=150)
    region: str = Field("", max_length=50)
    currency: str = Field("AUD", max_length=3)
    rateSource: str = Field("", max_length=300)
    rateDate: str = Field("", max_length=10)
    basis: Literal["Illustrative", "Builder-approved"] = "Illustrative"
    scope: str = Field("", max_length=1000)
    margin: Num = None
    tax: Num = None
    overhead: Num = None
    contingency: Num = None
    low: Num = None
    high: Num = None
    target: Num = None
    market: Num = None
    marketSource: str = Field("", max_length=300)
    rateFactor: Num = None
    rates: dict[str, Num]
    scenarios: list[Scenario] = Field(min_length=1, max_length=rapid.MAX_SCENARIOS)
    references: list[Reference] = Field(default_factory=list, max_length=20)

    @field_validator("rates")
    @classmethod
    def _rates(cls, v: dict) -> dict:
        unknown = [k for k in v if k not in rapid.ELEMENT_KEYS]
        if unknown:
            raise ValueError(f"unknown element {unknown[0]}")
        return {k: v.get(k) for k in rapid.ELEMENT_KEYS}


class RapidUpdate(BaseModel):
    expected_version: int
    title: str | None = None
    doc: RapidDoc

    @field_validator("title")
    @classmethod
    def _title(cls, v: str | None) -> str | None:
        return None if v is None else _text(v, 3, 150)


# ------------------------------------------------------------------ meta and status

@app.get("/api/health")
def health():
    return {"ok": True, "service": "estimating", "version": VERSION}


@app.get("/api/meta")
def meta(user=require("est.view")):
    first_trade = {}
    for code, trade, _d, _u, (deps, _f), *_ in M.RULES:
        for k in deps:
            first_trade.setdefault(k, trade)
    return {
        "fields": [{"key": k, "label": label, "unit": unit, "group": first_trade.get(k, "Other")}
                   for k, label, unit, _ in M.FIELDS],
        "rules": [{"code": code, "trade": trade, "desc": desc, "unit": unit, "inputs": deps, "waste": w, "pack": p}
                  for code, trade, desc, unit, (deps, _f), w, p, _m, _l in M.RULES],
        "checks": M.CHECKS,
        "ai_fields": [k for k, _l, _u in estimates.AI_FIELDS],
        "rapid": {"variables": [{"key": k, "label": label, "unit": unit} for k, label, unit, _ in rapid.VARIABLES],
                  "elements": [{"key": k, "label": label, "unit": unit} for k, label, unit, _ in rapid.ELEMENTS],
                  "max_scenarios": rapid.MAX_SCENARIOS, "scope": rapid.SCOPE},
    }


@app.get("/api/ai/status")
def ai_status(user=require("est.view")):
    return ai_client.status()


# ------------------------------------------------------------------ estimates

@app.get("/api/estimates")
def list_estimates(job_ref: str | None = Query(None, max_length=40), user=require("est.view")):
    with _tx() as conn:
        return estimates.list_estimates(conn, job_ref)


@app.post("/api/estimates", status_code=201)
def create_estimate(body: EstimateIn, user=require("est.edit")):
    with _tx() as conn:
        eid = estimates.create(conn, job_ref=body.job_ref, title=body.title, client=body.client.strip(),
                               project=body.project.strip(), region=body.region.strip(), training=body.training,
                               consent=body.ai_consent_scope, user=user)
        return estimates.detail(conn, eid)


@app.get("/api/estimates/{eid}")
def get_estimate(eid: str, user=require("est.view")):
    with _tx() as conn:
        return estimates.detail(conn, eid)


@app.put("/api/estimates/{eid}")
def update_estimate(eid: str, body: EstimateUpdate, user=require("est.edit")):
    with _tx() as conn:
        estimates.update(conn, eid, body.as_changes(), user)
        return estimates.detail(conn, eid)


@app.delete("/api/estimates/{eid}")
def delete_estimate(eid: str, user=require("est.edit")):
    with _tx() as conn:
        estimates.delete(conn, eid)
    return {"deleted": eid}


@app.post("/api/estimates/{eid}/approve")
def approve_estimate(eid: str, body: Versioned, user=require("est.review")):
    with _tx() as conn:
        estimates.approve(conn, eid, body.expected_version, user)
        return estimates.detail(conn, eid)


@app.post("/api/estimates/{eid}/fork", status_code=201)
def fork_estimate(eid: str, body: ForkIn, user=require("est.edit")):
    with _tx() as conn:
        nid = estimates.fork(conn, eid, body.kind, user)
        return estimates.detail(conn, nid)


@app.post("/api/estimates/{eid}/options")
def option(eid: str, body: OptionIn, user=require("est.edit")):
    with _tx() as conn:
        out = estimates.apply_option(conn, eid, body.option, body.expected_version, body.apply, user)
        return out | ({"estimate": estimates.detail(conn, eid)} if body.apply else {})


@app.post("/api/estimates/{eid}/rates/from-library")
def rates_from_library(eid: str, body: LibraryUse, user=require("est.edit")):
    with _tx() as conn:
        estimates.rates_from_library(conn, eid, rates.get(conn, body.library_id), body.expected_version, user)
        return estimates.detail(conn, eid)


@app.get("/api/estimates/{eid}/boq.csv")
def boq_csv(eid: str, user=require("est.view")):
    with _tx() as conn:
        row = estimates.get_row(conn, eid)
    rows = M.evaluate(row["doc"])["rows"]
    name = f"{row['job_ref']}_{row['kind'].lower()}_BOQ{'_TRAINING' if row['doc']['meta'].get('demo') else ''}.csv"
    return Response("﻿" + M.boq_csv(rows), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.post("/api/estimates/{eid}/candidates")
def add_candidates(eid: str, body: CandidatesIn, user=require("est.edit")):
    with _tx() as conn:
        estimates.add_candidates(conn, eid, body.origin, [i.model_dump() for i in body.items], user)
        return estimates.detail(conn, eid)


@app.post("/api/estimates/{eid}/candidates/{cid}/{action}")
def decide_candidate(eid: str, cid: str, action: Literal["apply", "dismiss"], body: DecideIn,
                     user=require("est.edit")):
    with _tx() as conn:
        estimates.decide_candidate(conn, eid, cid, action == "apply", body.expected_version, user)
        return estimates.detail(conn, eid)


@app.post("/api/estimates/{eid}/ai/read", status_code=202)
def ai_read(eid: str, body: ReadIn, background: BackgroundTasks, user=require("est.edit")):
    with _tx() as conn:
        rid = estimates.start_read(conn, eid, body.file_key, body.filename, body.page, user)
    background.add_task(estimates.run_read, rid, user)
    with _tx() as conn:
        return estimates.detail(conn, eid)


@app.delete("/api/jobs/{job_ref}/estimating")
def delete_job(job_ref: str, user=require("jobs.delete")):
    with _tx() as conn:
        return estimates.delete_job(conn, job_ref)


# ------------------------------------------------------------------ rate libraries

@app.get("/api/rate-libraries")
def list_libraries(user=require("est.view")):
    with _tx() as conn:
        return rates.list_all(conn)


@app.post("/api/rate-libraries", status_code=201)
def create_library(body: LibraryIn, user=require("est.edit")):
    with _tx() as conn:
        source = estimates.get_row(conn, body.from_estimate) if body.from_estimate else None
        lid = rates.create(conn, body.client, body.region.strip(), source, user)
        return rates.view(conn, lid)


@app.get("/api/rate-libraries/{lid}")
def get_library(lid: str, user=require("est.view")):
    with _tx() as conn:
        return rates.view(conn, lid)


@app.put("/api/rate-libraries/{lid}")
def update_library(lid: str, body: LibraryUpdate, user=require("est.edit")):
    with _tx() as conn:
        changes = {k: v.model_dump(exclude_unset=True) for k, v in (body.rates or {}).items()}
        rates.update(conn, lid, body.expected_version, body.client, body.region, body.effective_date, changes, user)
        return rates.view(conn, lid)


@app.post("/api/rate-libraries/{lid}/review")
def review_library(lid: str, body: Versioned, user=require("est.review")):
    with _tx() as conn:
        rates.review(conn, lid, body.expected_version, user)
        return rates.view(conn, lid)


# ------------------------------------------------------------------ rapid concept estimates

@app.get("/api/rapid")
def list_rapid(job_ref: str | None = Query(None, max_length=40), user=require("est.view")):
    with _tx() as conn:
        return rapid_store.list_all(conn, job_ref)


@app.post("/api/rapid", status_code=201)
def create_rapid(body: RapidIn, user=require("est.edit")):
    with _tx() as conn:
        pid = rapid_store.create(conn, title=body.title, client=body.client.strip(), region=body.region.strip(),
                                 job_ref=body.job_ref, training=body.training, user=user)
        return rapid_store.view(conn, pid)


@app.get("/api/rapid/{pid}")
def get_rapid(pid: str, user=require("est.view")):
    with _tx() as conn:
        return rapid_store.view(conn, pid)


@app.put("/api/rapid/{pid}")
def update_rapid(pid: str, body: RapidUpdate, user=require("est.edit")):
    with _tx() as conn:
        rapid_store.update(conn, pid, body.expected_version, body.title, {"version": 2} | body.doc.model_dump())
        return rapid_store.view(conn, pid)


@app.delete("/api/rapid/{pid}")
def delete_rapid(pid: str, user=require("est.edit")):
    with _tx() as conn:
        rapid_store.delete(conn, pid)
    return {"deleted": pid}


class HandoverIn(BaseModel):
    scenario: int = Field(ge=0, lt=rapid.MAX_SCENARIOS)


@app.post("/api/rapid/{pid}/handover")
def rapid_handover(pid: str, body: HandoverIn, user=require("est.edit")):
    """The chosen option's figures go to the job's master estimate as suggestions (created if there is none)."""
    with _tx() as conn:
        return handover.handover(conn, pid, body.scenario, user)


@app.get("/api/rapid/{pid}/export.csv")
def rapid_csv(pid: str, user=require("est.view")):
    with _tx() as conn:
        row = rapid_store.get(conn, pid)
    return Response("﻿" + rapid.export_csv(row["doc"]), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="concept_estimate.csv"'})
