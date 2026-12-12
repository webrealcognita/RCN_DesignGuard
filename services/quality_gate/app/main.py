"""RCN AI Quality Gate engine - FastAPI routes. Business rules live in rounds.py.

Browsers never call this engine: the web app calls it server-side with X-Service-Token and X-Acting-User.
Client approval routes (/api/client/...) need the service token only; they never return notification bodies,
email addresses, files or internal notes.
"""
import mimetypes
import re
from contextlib import asynccontextmanager, contextmanager
from datetime import date
from typing import Literal

from fastapi import BackgroundTasks, FastAPI, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field, field_validator, model_validator

from . import (accuracy, ai, ai_client, ai_notes, ai_worker, db, documents, knowledge, measures, rdms, reports,
               rounds, service_auth)
from .config import VERSION
from .identity import require, require_any


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    """Runs left RUNNING by a stopped engine are marked FAILED, then the AI worker thread starts."""
    with db.get_engine().begin() as conn:
        ai.recover(conn)
        accuracy.recover(conn)
    ai_worker.start()
    yield


app = FastAPI(title="RCN AI Quality Gate", version=VERSION, lifespan=_lifespan)

JOB_REF = re.compile(r"^[A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?$")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
FIELD_LABELS = {"job_ref": "Job ref", "job_name": "Job name", "client_email": "Client email", "due_date": "Due date",
                "rdms_job_id": "RDMS job id", "ai_consent_scope": "AI consent", "source_file": "Sheet file",
                "review_evidence": "QA/QC evidence", "review_due": "Review date", "expected_version": "Version",
                "body": "Text"}


# ------------------------------------------------------------------ errors

@app.exception_handler(rounds.Problem)
async def _problem(request, exc: rounds.Problem):
    return JSONResponse({"detail": exc.msg}, status_code=exc.status)


def _error_text(err: dict) -> str:
    kind, ctx = str(err.get("type", "")), err.get("ctx") or {}
    if kind == "missing":
        return "this field is required"
    if kind.startswith("date") or kind.startswith("datetime"):
        return "use the format YYYY-MM-DD"
    if kind in ("greater_than_equal", "less_than_equal"):
        return f"must be at {'least' if kind == 'greater_than_equal' else 'most'} {ctx.get('ge', ctx.get('le'))}"
    msg = str(err.get("msg", "is not valid")).removeprefix("Value error, ")
    return msg[0].lower() + msg[1:] if len(msg) > 1 and msg[1].islower() else msg


def _readable(errors: list[dict]) -> str:
    """First validation error as one plain sentence, e.g. 'Description: use 3 to 2000 characters.'"""
    if not errors:
        return "The request is not valid."
    err = errors[0]
    if err.get("type") == "json_invalid":
        return "The request body is not valid JSON."
    loc = list(err.get("loc", ()))
    parts = [str(p) for p in (loc[1:] if loc and loc[0] in ("body", "query", "path") else loc)]   # a field may be "body"
    names = [p for p in parts if not p.isdigit()]
    field = names[-1] if names else ""
    label = FIELD_LABELS.get(field, field.replace("_", " ").capitalize()) or "Request"
    return f"{label}: {_error_text(err).rstrip('.')}."


@app.exception_handler(RequestValidationError)
async def _invalid(request, exc: RequestValidationError):
    return JSONResponse({"detail": _readable(exc.errors())}, status_code=422)


@contextmanager
def _tx():
    """One transaction per request. AI runs started in it (ai.start_*, accuracy.start) go to the worker only after
    it commits, so the worker always sees their rows."""
    with db.get_engine().begin() as conn:
        try:
            yield conn
        finally:
            started = conn.info.pop("ai_submit", [])  # conn.info outlives the checkout: always clear it
            checks = conn.info.pop("accuracy_submit", [])
    for run_id in started:
        ai_worker.submit(run_id)
    for run_id in checks:
        ai_worker.submit(run_id, ai_worker.ACCURACY)


# ------------------------------------------------------------------ request bodies

def _text(value: str, lo: int, hi: int) -> str:
    value = (value or "").strip()
    if not lo <= len(value) <= hi:
        raise ValueError(f"use {lo} to {hi} characters")
    return value


class FileIn(BaseModel):
    key: str = Field(max_length=200)
    filename: str = Field(max_length=250)


class RoundIn(BaseModel):
    job_ref: str
    client: str
    job_name: str
    region: str
    client_email: str
    due_date: date | None = None
    rdms_job_id: str | None = Field(None, max_length=100)
    ai_consent: bool = False   # legacy: true means LOCAL
    ai_consent_scope: str | None = None
    follows_missed: bool = False   # the round follows up changes the client says we missed (pilot measure)
    files: list[FileIn]

    @field_validator("job_ref")
    @classmethod
    def _job_ref(cls, v):
        if not JOB_REF.fullmatch(v or ""):
            raise ValueError("use the RDMS format, for example A1-0001-26")
        return v

    @field_validator("client", "job_name", "region")
    @classmethod
    def _names(cls, v):
        return _text(v, 1, 150)

    @field_validator("ai_consent_scope")
    @classmethod
    def _scope(cls, v):
        if v is not None and v not in ("NONE", "LOCAL", "EXTERNAL"):
            raise ValueError("choose NONE, LOCAL or EXTERNAL")
        return v

    @field_validator("client_email")
    @classmethod
    def _email(cls, v):
        v = (v or "").strip()
        if not EMAIL.fullmatch(v) or len(v) > 254:
            raise ValueError("enter a valid email address")
        return v


class ScanIn(BaseModel):
    use_ai: bool = False   # accepted for v0.4 compatibility and ignored: the AI read follows consent and the gateway


class TaskIn(BaseModel):
    page: int = Field(ge=1, le=1000)
    description: str
    source_file: str | None = Field(None, max_length=250)
    evidence: str | None = Field(None, max_length=1500)

    @field_validator("description")
    @classmethod
    def _description(cls, v):
        return _text(v, 3, 2000)


class TaskPatch(BaseModel):
    description: str | None = None
    page: int | None = Field(None, ge=1, le=1000)
    done: bool | None = None
    note: str | None = Field(None, max_length=2000)
    ai_rewrite: bool | None = None   # with done: true, "The AI instruction needed rewriting"

    @field_validator("description")
    @classmethod
    def _description(cls, v):
        return None if v is None else _text(v, 3, 2000)


class ApprovalRequest(BaseModel):
    reconciled: bool = False
    note: str = Field("", max_length=3000)


class ClientDecision(BaseModel):
    approved: bool
    comment: str = Field("", max_length=3000)


class FilesIn(BaseModel):
    files: list[FileIn]


class LeadDecision(BaseModel):
    approved: bool
    note: str = Field("", max_length=3000)


class QaDecision(BaseModel):
    approved: bool
    note: str = Field("", max_length=3000)
    review_evidence: dict[str, str] = Field(default_factory=dict)

    @field_validator("review_evidence")
    @classmethod
    def _evidence(cls, v):
        if len(v) > 500 or any(len(k) > 64 or len(t) > 3000 for k, t in v.items()):
            raise ValueError("keep each entry under 3000 characters")
        return v


class NoteIn(BaseModel):
    note: str = Field("", max_length=3000)


class SentIn(BaseModel):
    note: str

    @field_validator("note")
    @classmethod
    def _note(cls, v):
        return _text(v, 3, 500)


class StopIn(BaseModel):
    kind: Literal["read", "check", "plan", "handover"] | None = None   # None: the latest running run


def _optional(value: str | None, hi: int) -> str | None:
    value = (value or "").strip()
    if len(value) > hi:
        raise ValueError(f"use at most {hi} characters")
    return value or None


class KbIn(BaseModel):
    """A knowledge entry's editable fields. Blank client or region = every client or region."""
    kind: Literal["CLIENT_STANDARD", "REGIONAL_REQUIREMENT", "INTERNAL_PROCEDURE", "HISTORICAL_ERROR"]
    client: str | None = None
    region: str | None = None
    title: str
    body: str
    source: str
    owner: str | None = None
    review_due: date | None = None   # new entries: a year from today when not given; edits: unchanged

    @field_validator("client", "region")
    @classmethod
    def _scope(cls, v):
        return _optional(v, 150)

    @field_validator("owner")
    @classmethod
    def _owner(cls, v):
        return _optional(v, 120)

    @field_validator("title")
    @classmethod
    def _title(cls, v):
        return _text(v, 3, 200)

    @field_validator("body")
    @classmethod
    def _body(cls, v):
        return _text(v, 3, 4000)

    @field_validator("source")
    @classmethod
    def _source(cls, v):
        return _text(v, 2, 500)


class KbEdit(KbIn):
    expected_version: int = Field(ge=1)


class KbAction(BaseModel):
    expected_version: int = Field(ge=1)


class TargetIn(BaseModel):
    target: str = Field(max_length=200)


class KbFromRound(BaseModel):
    """Exactly one: a FAIL/REVIEW check of the round, or a Team Leader / QA return event of the round."""
    check_id: str | None = Field(None, max_length=64)
    event_id: int | None = Field(None, ge=1)

    @model_validator(mode="after")
    def _one(self):
        if (self.check_id is None) == (self.event_id is None):
            raise ValueError("give a check or a return, not both")
        return self


# ------------------------------------------------------------------ routes

@app.get("/api/health")
def health():
    return {"ok": True, "service": "quality_gate", "version": VERSION}


@app.get("/api/rounds")
def list_rounds(job_ref: str | None = Query(None, max_length=40), status: str | None = Query(None),
                user=require("qg.view")):
    if status and status not in rounds.STATUSES:
        raise rounds.Invalid(f"Unknown status: {status}.")
    with _tx() as conn:
        return rounds.list_rounds(conn, user, job_ref or None, status or None)


@app.post("/api/rounds", status_code=201)
def create_round(body: RoundIn, user=require("qg.intake")):
    with _tx() as conn:
        rid = rounds.create(conn, user, body.model_dump())
        return rounds.detail(conn, user, rid)


@app.get("/api/rounds/{rid}")
def get_round(rid: str, user=require("qg.view")):
    with _tx() as conn:
        return rounds.detail(conn, user, rid)


def _then_detail(user, rid: str, action, *args) -> dict:
    with _tx() as conn:
        action(conn, user, rid, *args)
        return rounds.detail(conn, user, rid)


@app.post("/api/rounds/{rid}/scan")
def scan_round(rid: str, body: ScanIn | None = None, user=require("qg.intake")):
    return _then_detail(user, rid, rounds.scan)


@app.post("/api/rounds/{rid}/tasks")
def add_task(rid: str, body: TaskIn, user=require("qg.intake")):
    return _then_detail(user, rid, rounds.add_task, body.model_dump())


@app.patch("/api/rounds/{rid}/tasks/{tid}")
def update_task(rid: str, tid: str, body: TaskPatch, user=require_any("qg.intake", "qg.draft")):
    return _then_detail(user, rid, rounds.update_task, tid, body.model_dump())


@app.delete("/api/rounds/{rid}/tasks/{tid}")
def delete_task(rid: str, tid: str, user=require("qg.intake")):
    return _then_detail(user, rid, rounds.delete_task, tid)


@app.post("/api/rounds/{rid}/request-approval")
def request_approval(rid: str, body: ApprovalRequest, user=require("qg.intake")):
    with _tx() as conn:
        link = rounds.request_approval(conn, user, rid, body.reconciled, body.note)
        return rounds.detail(conn, user, rid) | {"approval_link": link}


@app.post("/api/rounds/{rid}/start")
def start_drafting(rid: str, user=require("qg.draft")):
    return _then_detail(user, rid, rounds.start)


@app.post("/api/rounds/{rid}/tasks/{tid}/clock/start")
def clock_start(rid: str, tid: str, user=require("qg.draft")):
    return _then_detail(user, rid, rounds.clock_start, tid)


@app.post("/api/rounds/{rid}/tasks/{tid}/clock/stop")
def clock_stop(rid: str, tid: str, background: BackgroundTasks, user=require("qg.draft")):
    """The stop commits first; with an RDMS webhook the queued entries are then sent after the response (best effort)."""
    out = _then_detail(user, rid, rounds.clock_stop, tid)
    if rdms.mode() == "webhook":
        background.add_task(rdms.push_after_stop, user)
    return out


@app.post("/api/rounds/{rid}/revisions")
def add_revisions(rid: str, body: FilesIn, user=require("qg.draft")):
    return _then_detail(user, rid, rounds.add_revisions, [f.model_dump() for f in body.files])


@app.post("/api/rounds/{rid}/verify")
def verify(rid: str, user=require("qg.draft")):
    return _then_detail(user, rid, rounds.verify)


@app.post("/api/rounds/{rid}/lead-decision")
def lead_decision(rid: str, body: LeadDecision, user=require("qg.lead")):
    return _then_detail(user, rid, rounds.lead_decision, body.approved, body.note)


@app.post("/api/rounds/{rid}/qa-decision")
def qa_decision(rid: str, body: QaDecision, user=require("qg.signoff")):
    return _then_detail(user, rid, rounds.qa_decision, body.approved, body.note, body.review_evidence)


@app.post("/api/rounds/{rid}/notify-client")
def notify_client(rid: str, body: NoteIn | None = None, user=require_any("qg.signoff", "qg.lead")):
    return _then_detail(user, rid, rounds.notify_client, body.note if body else "")


@app.post("/api/rounds/{rid}/notifications/{nid}/sent")
def notification_sent(rid: str, nid: str, body: SentIn, user=require_any("qg.intake", "qg.signoff", "qg.lead")):
    """qg.intake may record a client_approval message; client_completion needs qg.signoff or qg.lead (rounds.py)."""
    return _then_detail(user, rid, rounds.mark_sent, nid, body.note)


@app.post("/api/rounds/{rid}/ai/read")
def ai_read(rid: str, user=require("qg.intake")):
    return _then_detail(user, rid, ai.read_again)


@app.post("/api/rounds/{rid}/ai/check")
def ai_check(rid: str, user=require_any("qg.draft", "qg.lead")):
    return _then_detail(user, rid, ai.check_again)


@app.post("/api/rounds/{rid}/ai/plan")
def ai_plan(rid: str, user=require_any("qg.intake", "qg.lead")):
    return _then_detail(user, rid, ai_notes.start_plan)


@app.post("/api/rounds/{rid}/ai/handover")
def ai_handover(rid: str, user=require("qg.lead")):
    return _then_detail(user, rid, ai_notes.start_handover)


@app.post("/api/rounds/{rid}/ai/stop")
def ai_stop(rid: str, body: StopIn | None = None, user=require_any("qg.intake", "qg.draft", "qg.lead")):
    """Stops the running run of `kind` (else the latest). Read needs qg.intake, check qg.draft or qg.lead, plan
    qg.intake or qg.lead, handover qg.lead (ai.stop)."""
    kind = ai.KINDS[body.kind] if body and body.kind else None
    return _then_detail(user, rid, ai.stop, kind)


@app.post("/api/rounds/{rid}/suggestions/{sid}/add")
def add_suggestion(rid: str, sid: str, user=require("qg.intake")):
    return _then_detail(user, rid, ai.add_suggestion, sid)


@app.post("/api/rounds/{rid}/suggestions/{sid}/dismiss")
def dismiss_suggestion(rid: str, sid: str, user=require("qg.intake")):
    return _then_detail(user, rid, ai.dismiss_suggestion, sid)


@app.get("/api/rounds/{rid}/documents/{docid}")
def download_document(rid: str, docid: str, user=require("qg.view")):
    with _tx() as conn:
        path, filename = rounds.document_file(conn, user, rid, docid)
    media = mimetypes.guess_type(filename)[0] or "application/octet-stream"
    return FileResponse(path, media_type=media, filename=filename)


def _report_name(d: dict, ext: str) -> str:
    return f"quality_gate_{d['job_ref']}_R{d['round_no']}.{ext}"


@app.get("/api/rounds/{rid}/report.csv")
def report_csv(rid: str, user=require("qg.view")):
    with _tx() as conn:
        d = rounds.detail(conn, user, rid)
    return Response(reports.csv_bytes(d), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{_report_name(d, "csv")}"'})


@app.get("/api/rounds/{rid}/report.pdf")
def report_pdf(rid: str, user=require("qg.view")):
    with _tx() as conn:
        d = rounds.detail(conn, user, rid)
    return Response(reports.pdf_bytes(d), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{_report_name(d, "pdf")}"'})


@app.get("/api/rdms/export.csv")
def rdms_export(user=require("qg.lead")):
    with _tx() as conn:
        entries = rounds.rdms_export(conn, user)
    return Response(reports.rdms_csv(entries), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="rdms_time_entries.csv"'})


@app.get("/api/rdms/status")
def rdms_status(user=require_any("qg.view", "qg.intake", "qg.draft", "qg.lead", "qg.signoff")):
    with _tx() as conn:
        return rdms.status(conn)


@app.post("/api/rdms/retry")
def rdms_retry(user=require("qg.lead")):
    """Send the queued entries now (webhook mode only); returns {sent, failed}; entries not reached stay queued."""
    if rdms.mode() != "webhook":
        raise rounds.Conflict(rdms.NOT_SET_UP)
    return rdms.push_pending(user=user)  # sends with no DB transaction open, at most ~60 s


@app.get("/api/ai/status")
def ai_status(user=require("qg.view")):
    return ai_client.status()


@app.post("/api/accuracy/runs", status_code=201)
def start_accuracy(user=require("qg.accuracy.run")):
    """Score the AI on the synthetic test set (fictional), in the background. 409 while a run is going or when AI is
    not ready. Inline test runs (ai_worker.SYNC) are already finished when this returns."""
    with _tx() as conn:
        run_id = accuracy.start(conn, user)
    with _tx() as conn:
        return accuracy.detail(conn, run_id)


@app.get("/api/accuracy/runs")
def list_accuracy(user=require("qg.view")):
    with _tx() as conn:
        return accuracy.list_runs(conn)


@app.get("/api/accuracy/runs/{run_id}")
def get_accuracy(run_id: str, user=require("qg.view")):
    with _tx() as conn:
        return accuracy.detail(conn, run_id)


@app.post("/api/accuracy/runs/{run_id}/stop")
def stop_accuracy(run_id: str, user=require("qg.accuracy.run")):
    with _tx() as conn:
        accuracy.stop(conn, user, run_id)
        return accuracy.detail(conn, run_id)


@app.get("/api/kb")
def list_kb(kind: str | None = Query(None, max_length=40), client: str | None = Query(None, max_length=150),
            status: str | None = Query(None, max_length=20), user=require("qg.view")):
    """Knowledge entries, newest change first. `status` filters by state (DRAFT, REVIEWED, OVERDUE, RETIRED)."""
    if kind and kind not in knowledge.KINDS:
        raise rounds.Invalid(f"Unknown kind: {kind}.")
    if status and status not in knowledge.STATES:
        raise rounds.Invalid(f"Unknown status: {status}.")
    with _tx() as conn:
        return knowledge.list_entries(conn, kind or None, (client or "").strip() or None, status or None)


@app.post("/api/kb", status_code=201)
def create_kb(body: KbIn, user=require("qg.kb.edit")):
    with _tx() as conn:
        return knowledge.get(conn, knowledge.create(conn, user, body.model_dump()))


@app.get("/api/kb/{eid}")
def get_kb(eid: str, user=require("qg.view")):
    with _tx() as conn:
        return knowledge.get(conn, eid)


@app.put("/api/kb/{eid}")
def update_kb(eid: str, body: KbEdit, user=require("qg.kb.edit")):
    """A saved edit is a new version, back to DRAFT. 409 when the entry changed since `expected_version` or is retired."""
    with _tx() as conn:
        knowledge.update(conn, user, eid, body.model_dump(), body.expected_version)
        return knowledge.get(conn, eid)


@app.post("/api/kb/{eid}/review")
def review_kb(eid: str, body: KbAction, user=require("qg.kb.review")):
    """409 when the reviewer is the entry's last editor, the review date has passed, or the page is stale."""
    with _tx() as conn:
        knowledge.review(conn, user, eid, body.expected_version)
        return knowledge.get(conn, eid)


@app.post("/api/kb/{eid}/retire")
def retire_kb(eid: str, body: KbAction, user=require("qg.kb.review")):
    with _tx() as conn:
        knowledge.retire(conn, user, eid, body.expected_version)
        return knowledge.get(conn, eid)


@app.get("/api/kb/{eid}/history")
def kb_history(eid: str, user=require("qg.view")):
    with _tx() as conn:
        return knowledge.history(conn, eid)


@app.post("/api/rounds/{rid}/kb-from-check", status_code=201)
def kb_from_round(rid: str, body: KbFromRound, user=require("qg.kb.edit")):
    """A DRAFT historical error from a FAIL/REVIEW check or a Team Leader / QA return of the round (no person names)."""
    with _tx() as conn:
        return knowledge.get(conn, knowledge.from_check(conn, user, rid, body.check_id, body.event_id))


@app.get("/api/rule-packs")
def rule_packs(user=require("qg.view")):
    return documents.installed_packs()


@app.get("/api/metrics")
def metrics(user=require("qg.view")):
    with _tx() as conn:
        return rounds.metrics(conn, user)


@app.get("/api/measures")
def pilot_measures(days: int | None = Query(None), client: str | None = Query(None, max_length=150),
                   user=require("qg.view")):
    """Pilot success measures. `days` (30 or 90; none = all time) and `client` filter the pilot-round figures; the
    synthetic test set figures always come from the latest finished accuracy run."""
    if days is not None and days not in measures.PERIODS:
        raise rounds.Invalid("Period: choose 30 or 90 days, or leave it out for all time.")
    with _tx() as conn:
        return measures.compute(conn, user, days, (client or "").strip() or None)


@app.put("/api/measures/targets/{key}")
def set_measure_target(key: str, body: TargetIn, user=require("qg.lead")):
    with _tx() as conn:
        return measures.set_target(conn, user, key, body.target)


@app.delete("/api/jobs/{job_ref}/rounds")
def delete_job_rounds(job_ref: str, user=require("jobs.delete")):
    if not JOB_REF.fullmatch(job_ref):
        raise rounds.Invalid("Job ref: use the RDMS format, for example A1-0001-26.")
    with _tx() as conn:
        return rounds.delete_job_rounds(conn, user, job_ref)


@app.get("/api/client/rounds/{token}")
def client_view(token: str):
    with _tx() as conn:
        return rounds.client_view(conn, token)


@app.post("/api/client/rounds/{token}/decision")
def client_decision(token: str, body: ClientDecision):
    with _tx() as conn:
        return {"state": rounds.client_decide(conn, token, body.approved, body.comment)}


# ------------------------------------------------------------------ service token guard

service_auth.configured_token()  # a too-short QG_SERVICE_TOKEN stops startup


@app.middleware("http")
async def service_token_guard(request, call_next):
    """Platform mode (QG_SERVICE_TOKEN set): /api/* needs X-Service-Token; optional X-Acting-User is parsed."""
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
