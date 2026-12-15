"""RCN DesignGuard v0.1 - FastAPI app (localhost-only controlled test build)."""
import json
import logging
import re
import tempfile
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from . import activity, annotate, identity, engine, limits, extraction, filestore, gate, guide_accuracy, guide_pdf, guide_sources, guides, issue, rcodes_ref, reporting, revisions, rule_fields, rule_versions, rules, service_auth, source_watch, sources, state_guide, storage
from . import guide_report as guide_report_mod
from .identity import actor, require, reviewer_name
from .config import (BUILDING_CLASSES, BUILDING_TYPES, MAX_UPLOAD_MB, OVERLAYS, SAMPLES_DIR, STATES,
                     STATIC_DIR, VERSION, ZONES)
from .measures import DERIVED, MEASURES

app = FastAPI(title="RCN DesignGuard", version=VERSION)
log = logging.getLogger(__name__)
SLUG = r"^[a-z0-9-]*$"
JOB_REF = r"^([A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?)?$"


class ProjectIn(BaseModel):
    name: str = Field("", max_length=200)
    state: str
    suburb: str = Field("", max_length=120)
    address: str = Field("", max_length=200)
    lot: str = Field("", max_length=60)
    council: str = Field("", pattern=SLUG, max_length=80)
    zone: str = Field("", max_length=20)
    density_code: str = Field("", pattern=r"^(R-MD\d+|R\d+(\.\d)?)?$", max_length=10)
    overlays: list[str] = []
    estate: str = Field("", pattern=SLUG, max_length=80)
    client: str = Field("", pattern=SLUG, max_length=80)
    # "Other": a council, estate or client typed by name that has no rule library yet (no rules come from it).
    council_other: str = Field("", max_length=120)
    estate_other: str = Field("", max_length=120)
    client_other: str = Field("", max_length=120)
    drafter: str = Field("", max_length=120)
    revision: str = Field("", max_length=20)
    job_ref: str = Field("", pattern=JOB_REF, max_length=40)  # used on create only; immutable afterwards
    building_class: str = ""  # NCC class; empty = unknown (rules limited by class still apply)
    building_type: str = ""

    @field_validator("state")
    @classmethod
    def _state(cls, v):
        if v not in STATES:
            raise ValueError(f"state must be one of {', '.join(STATES)}")
        return v

    @field_validator("building_class")
    @classmethod
    def _building_class(cls, v):
        if v and v not in BUILDING_CLASSES:
            raise ValueError(f"building_class must be one of {', '.join(BUILDING_CLASSES)}")
        return v

    @field_validator("building_type")
    @classmethod
    def _building_type(cls, v):
        if v and v not in BUILDING_TYPES:
            raise ValueError(f"building_type must be one of {', '.join(BUILDING_TYPES)}")
        return v


def _get(pid: str) -> dict:
    try:
        return storage.load(pid)
    except KeyError:
        raise HTTPException(404, "Project not found")


def _platform_mode() -> bool:
    return service_auth.configured_token() is not None


def _refuse_direct_upload() -> None:
    if _platform_mode():
        raise HTTPException(403, "Upload drawings through RDMS Modules")


def _update(pid: str, mutate, texts: Optional[dict] = None):
    """storage.update (row-locked read-modify-write) with a missing project as 404."""
    try:
        return storage.update(pid, mutate, texts)
    except KeyError:
        raise HTTPException(404, "Project not found")


def _record_upload(text: str, p: dict, user) -> None:
    """The drawing is already saved: an activity-log failure is logged, never turned into an error response
    (the platform cleans up the stored bytes when registration fails)."""
    try:
        activity.record("upload", text, p, actor=actor(user))
    except Exception:  # noqa: BLE001
        log.exception("upload saved but its activity record failed")


def _add_file(doc: dict, rec: dict) -> dict:
    """Runs under the project lock: idempotent per file id, and never records bytes that are gone."""
    existing = next((f for f in doc["files"] if f["id"] == rec["id"]), None)
    if existing:
        return existing  # a concurrent or retried registration of the same file
    if not filestore.path_for(rec["key"]).is_file():
        raise HTTPException(409, "Stored drawing no longer exists")
    doc["files"].append(rec)
    doc["results"] = None
    return rec


def _ingest(p: dict, src: Path, original_name: str, fid: Optional[str] = None, key: Optional[str] = None) -> dict:
    """Extract (slow, unlocked), then register the drawing under the project lock.

    With `key` the bytes are already in the file store, so they are not rewritten.
    """
    fid = fid or uuid.uuid4().hex[:8]
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", Path(original_name).name)[:80] or "drawing"
    try:
        ex = extraction.extract(src)
    except Exception as e:  # noqa: BLE001 - surface any parser error to the user
        raise HTTPException(422, f"Could not read {safe}: {e}")
    standalone = key is None
    if standalone:
        key = filestore.standalone_key(p["id"], fid)
        filestore.write(key, src.read_bytes())
    rec = {"id": fid, "name": safe, "key": key, "type": src.suffix[1:].lower(), "pages": ex["pages"],
           "measures": ex["measures"], "warnings": ex["warnings"], "ocr_pages": ex.get("ocr_pages", []),
           "uploaded": datetime.now().isoformat(timespec="seconds")}
    try:
        return _update(p["id"], lambda doc: _add_file(doc, rec), {fid: ex["page_text"]})
    except HTTPException:
        if standalone:
            filestore.delete(key)
        raise


# ------------------------------------------------------------------ metadata
@app.get("/api/meta")
def meta():
    return {"version": VERSION, "states": STATES, "zones": ZONES, "overlays": OVERLAYS,
            "building_classes": BUILDING_CLASSES, "building_types": BUILDING_TYPES,
            "rule_types": list(rule_fields.RULE_TYPES), "severities": list(rule_fields.SEVERITIES),
            "applies_keys": list(rule_fields.APPLIES_KEYS), "value_by_keys": list(rule_fields.VALUE_BY_KEYS),
            "source_jurisdictions": list(sources.JURISDICTIONS), "source_statuses": list(sources.STATUSES),
            "rule_libraries": rules.rule_libraries(),
            "libraries": rules.catalog(),
            "measures": {k: {"label": v["label"], "unit": v["unit"]} for k, v in MEASURES.items()},
            "derived": {k: {"label": v["label"], "unit": v["unit"]} for k, v in DERIVED.items()}}


# ------------------------------------------------------------------ projects
@app.get("/api/projects")
def list_projects(user=require("designguard.view")):
    return storage.list_all()


@app.post("/api/projects")
def create_project(body: ProjectIn, user=require("designguard.assess")):
    if _platform_mode() and not body.job_ref:
        raise HTTPException(422, "job_ref is required")
    try:
        p = storage.create({**body.model_dump(), "job_ref": body.job_ref or None})
    except storage.DuplicateJob:
        raise HTTPException(409, "This job already has a DesignGuard project")
    activity.record("project_created", "Created the project", p, actor=actor(user))
    return p


@app.get("/api/jobs/{job_ref}/project")
def project_for_job(job_ref: str, user=require("designguard.view")):
    p = storage.find_by_job(job_ref) if re.fullmatch(JOB_REF, job_ref) else None
    if p is None:
        raise HTTPException(404, "No DesignGuard project for this job")
    return p


@app.get("/api/projects/{pid}")
def get_project(pid: str, user=require("designguard.view")):
    doc = _get(pid)
    if doc.get("results"):
        doc["results"]["guides_outdated"] = rules.outdated_guides(doc)
    return doc


@app.put("/api/projects/{pid}")
def update_project(pid: str, body: ProjectIn, user=require("designguard.assess")):
    fields = body.model_dump(exclude={"job_ref"})  # job_ref is immutable

    def change(doc):
        # Once revisions exist the label belongs to the revision flow, not to the details form.
        doc.update({k: v for k, v in fields.items() if k != "revision" or not doc["revisions"]}, results=None)
        return doc

    p = _update(pid, change)
    activity.record("project_updated", "Updated the property and client details", p, actor=actor(user))
    return p


@app.delete("/api/projects/{pid}")
def delete_project(pid: str, user=require("designguard.assess")):
    p = _get(pid)
    for f in p["files"] + [f for r in p.get("revisions", []) for f in r["files"]]:
        if f.get("key", "").startswith("standalone/"):
            filestore.delete(f["key"])
    storage.delete(pid)
    activity.record("project_deleted", "Deleted the project", {"name": p.get("name") or p.get("address")}, actor=actor(user))
    return {"deleted": pid}


@app.get("/api/projects/{pid}/rules")
def project_rules(pid: str, user=require("designguard.view")):
    p = _get(pid)
    return [{"id": r["id"], "title": r["title"], "layer": r.get("layer"), "library": r["library"],
             "validated": r["validated"], "clause": r.get("clause"), "applies": engine.applies(r, p)}
            for r in rules.load_for_project(p)]


# ------------------------------------------------------------------ drawings
@app.post("/api/projects/{pid}/files")
async def upload(pid: str, file: UploadFile = File(...), user=require("designguard.assess")):
    _refuse_direct_upload()
    p = _get(pid)
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".pdf", ".dxf"):
        raise HTTPException(400, "Upload a PDF or DXF drawing.")
    data = await file.read()
    if len(data) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"File is larger than {MAX_UPLOAD_MB} MB.")
    tmp = Path(tempfile.gettempdir()) / f"dg_upload_{uuid.uuid4().hex[:8]}{ext}"
    tmp.write_bytes(data)
    try:
        rec = _ingest(p, tmp, file.filename or f"drawing{ext}")
        found = sum(len(v) for v in rec["measures"].values())
        _record_upload(f"Uploaded {rec['name']} ({rec['pages']} page(s), {found} value(s) read)", p, user)
        return rec
    finally:
        tmp.unlink(missing_ok=True)


class StoredFileIn(BaseModel):
    file_id: str = Field(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
    key: str
    name: str = Field(max_length=200)


@app.post("/api/projects/{pid}/stored-files")
def register_stored_file(pid: str, body: StoredFileIn, user=require("designguard.assess")):
    p = _get(pid)
    if not p.get("job_ref") or body.key != filestore.job_key(p["job_ref"], body.file_id):
        raise HTTPException(400, "File key does not belong to this project's job")
    existing = next((f for f in p["files"] if f["id"] == body.file_id), None)
    if existing:
        return existing  # idempotent: a retried registration does not re-extract or duplicate
    ext = Path(body.name).suffix.lower()
    if ext not in (".pdf", ".dxf"):
        raise HTTPException(400, "Upload a PDF or DXF drawing.")
    stored = filestore.path_for(body.key)
    if not stored.is_file():
        raise HTTPException(404, "File not found in the file store")
    tmp = Path(tempfile.gettempdir()) / f"dg_stored_{uuid.uuid4().hex[:8]}{ext}"
    tmp.write_bytes(stored.read_bytes())  # extraction dispatches on the file suffix; store keys have none
    try:
        rec = _ingest(p, tmp, body.name, fid=body.file_id, key=body.key)
        found = sum(len(v) for v in rec["measures"].values())
        _record_upload(f"Registered {rec['name']} ({rec['pages']} page(s), {found} value(s) read)", p, user)
        return rec
    finally:
        tmp.unlink(missing_ok=True)


def _old_revision_file(doc: dict, fid: str) -> Optional[dict]:
    return next((f for r in doc.get("revisions", []) for f in r["files"] if f["id"] == fid), None)


def _remove_file(doc: dict, fid: str) -> dict:
    rec = next((f for f in doc["files"] if f["id"] == fid), None)
    if not rec:
        if _old_revision_file(doc, fid):
            raise HTTPException(409, "This drawing belongs to an earlier revision and is kept as a record.")
        raise HTTPException(404, "File not found")
    doc["files"] = [f for f in doc["files"] if f["id"] != fid]
    doc["results"] = None
    return rec


@app.delete("/api/projects/{pid}/files/{fid}")
def delete_file(pid: str, fid: str, user=require("designguard.assess")):
    rec, p = _update(pid, lambda doc: (_remove_file(doc, fid), doc))
    if rec.get("key", "").startswith("standalone/"):
        filestore.delete(rec["key"])
    storage.delete_text(pid, fid)
    activity.record("file_removed", f"Removed drawing {rec['name']}", p, actor=actor(user))
    return {"deleted": fid}


# ------------------------------------------------------------------ measurements + assessment
@app.get("/api/projects/{pid}/measurements")
def get_measurements(pid: str, user=require("designguard.view")):
    return engine.resolve(_get(pid))


@app.put("/api/projects/{pid}/measurements")
def set_measurements(pid: str, body: dict[str, Optional[float]], user=require("designguard.assess")):
    unknown = [k for k in body if k not in MEASURES]
    if unknown:
        raise HTTPException(400, f"Unknown measures: {', '.join(unknown)}")
    if any(v is not None and v < 0 for v in body.values()):
        raise HTTPException(400, "Measurements cannot be negative.")
    manual = {k: v for k, v in body.items() if v is not None}
    p = _update(pid, lambda doc: doc.update(manual=manual, results=None) or doc)
    activity.record("measurements", f"Saved measurements ({len(p['manual'])} entered by hand)", p, actor=actor(user))
    return engine.resolve(p)


def _file_ids(p: dict) -> set:
    return {f["id"] for f in p["files"]}


@app.post("/api/projects/{pid}/assess")
def assess(pid: str, user=require("designguard.assess")):
    p = _get(pid)  # snapshot: the assessment runs unlocked
    results = engine.assess(p, storage.texts(p))

    def keep(doc):
        if _file_ids(doc) != _file_ids(p):
            raise HTTPException(409, "Drawings changed, run the assessment again")
        doc["results"] = results

    _update(pid, keep)
    p["results"] = results
    r, s = p["results"], p["results"]["summary"]
    activity.record("assess", f"Ran the assessment: {s['FAIL']} FAIL, {s['REVIEW']} REVIEW, {s['VERIFY']} VERIFY",
                    p, actor=actor(user), outcome=r["outcome"])
    return r


def _results(p):
    if not p.get("results"):
        raise HTTPException(409, "Run the assessment first.")
    return p["results"]


@app.get("/api/projects/{pid}/report.pdf")
def report_pdf(pid: str, user=require("designguard.view")):
    p = _get(pid)
    data = reporting.pdf_report(p, _results(p))
    activity.record("report", "Opened the PDF report", p, actor=actor(user))
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="DesignGuard_{pid}.pdf"'})


@app.get("/api/projects/{pid}/report.csv")
def report_csv(pid: str, user=require("designguard.view")):
    p = _get(pid)
    return Response(reporting.csv_report(_results(p)), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="DesignGuard_{pid}.csv"'})


@app.get("/api/projects/{pid}/annotated/{fid}.pdf")
def annotated(pid: str, fid: str, user=require("designguard.view")):
    p = _get(pid)
    res = _results(p)
    rec = next((f for f in p["files"] if f["id"] == fid and f["type"] == "pdf"), None)
    if not rec:
        raise HTTPException(404, "PDF drawing not found")
    data = annotate.annotate_pdf(filestore.path_for(rec["key"]), rec["name"], res)
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="Markup_{rec["name"]}"'})


@app.get("/api/projects/{pid}/files/{fid}")
def original(pid: str, fid: str, user=require("designguard.view")):
    p = _get(pid)
    rec = next((f for f in p["files"] if f["id"] == fid), None) or _old_revision_file(p, fid)
    if not rec:
        raise HTTPException(404, "File not found")
    # PDFs open in the browser tab; DXF (no browser viewer) stays a download.
    inline = rec["name"].lower().endswith(".pdf")
    return FileResponse(filestore.path_for(rec["key"]), filename=rec["name"],
                        media_type="application/pdf" if inline else None,
                        content_disposition_type="inline" if inline else "attachment")


# ------------------------------------------------------------------ training example
@app.post("/api/demo")
def demo(user=require("designguard.assess")):
    _refuse_direct_upload()
    p = storage.create({
        "name": "Training - Lot 214 Example Court (fictional)", "state": "VIC", "suburb": "Riverbend (fictional)",
        "address": "214 Example Court, Riverbend VIC (fictional)", "lot": "Lot 214 PS000000",
        "council": "sample-city-council", "zone": "GRZ1", "overlays": ["BMO"], "estate": "riverbend-estate",
        "client": "demo-builder", "drafter": "Training", "revision": "B"})
    _ingest(p, SAMPLES_DIR / "RCN_training_drawings.pdf", "RCN_training_drawings.pdf")
    activity.record("project_created", "Loaded the training example", p, actor=actor(user))
    return storage.load(p["id"])


# ------------------------------------------------------------------ rule library and rule review
class LimitsIn(BaseModel):
    """A lot before any drawing exists (Land-to-Home): where it is and its size."""
    state: str
    council: str = Field("", pattern=SLUG, max_length=80)
    estate: str = Field("", pattern=SLUG, max_length=80)
    client: str = Field("", pattern=SLUG, max_length=80)
    zone: str = Field("", max_length=20)
    density_code: str = Field("", pattern=r"^(R-MD\d+|R\d+(\.\d)?)?$", max_length=10)
    overlays: list[str] = Field(default_factory=list, max_length=20)
    building_type: str = Field("", max_length=40)
    building_class: str = Field("", max_length=10)
    site_area_m2: Optional[float] = Field(None, gt=0, le=1_000_000)
    frontage_m: Optional[float] = Field(None, gt=0, le=10_000)

    @field_validator("state")
    @classmethod
    def _state(cls, v):
        if v not in STATES:
            raise ValueError(f"state must be one of {', '.join(STATES)}")
        return v


@app.post("/api/limits")
def lot_limits(body: LimitsIn, user=require("designguard.view")):
    """Setback, height, storeys, coverage and permeability limits for a lot from the applicable rules."""
    return limits.limits_for(body.model_dump())


@app.get("/api/rules")
def all_rules(user=require("designguard.library.view")):
    return [{k: r.get(k) for k in RULE_LIST_FIELDS} for r in rules.load_all()]


RULE_LIST_FIELDS = ("id", "library_id", "title", "layer", "library", "library_status", "library_version", "type",
                    "validated", "validated_by", "validated_on", "clause", "source", "source_id", "source_ref",
                    "edition", "last_verified_on", "last_verified_by", "stale", "stale_reason", "archived", "db_only",
                    "value", "value_by", "value_table", "applies_when", "rule_version", "open_version")


class ByIn(BaseModel):
    by: str = Field("", max_length=120)
    expected_log: Optional[int] = Field(None, ge=0)  # the version's log length as the user saw it


class RuleChangeIn(BaseModel):
    changes: dict
    note: str = Field(min_length=1, max_length=500)
    effective_from: Optional[str] = None
    by: str = Field("", max_length=120)


class RuleRejectIn(BaseModel):
    note: str = Field(min_length=1, max_length=500)
    by: str = Field("", max_length=120)
    expected_log: Optional[int] = Field(None, ge=0)


class NewRuleIn(BaseModel):
    rule: dict
    note: str = Field(min_length=1, max_length=500)
    by: str = Field("", max_length=120)


class VerifyIn(BaseModel):
    note: str = Field(min_length=1, max_length=500)
    by: str = Field("", max_length=120)
    expected_log: Optional[int] = Field(None, ge=0)  # the live version's log length as the user saw it


def _find_rule(library_id: str, rule_id: str, apply_versions: bool = True, required: bool = True) -> Optional[dict]:
    r = next((r for r in rules.load_all(apply_versions) if r["library_id"] == library_id and r["id"] == rule_id), None)
    if r is None and required:
        raise HTTPException(404, "Rule not found")
    return r


def _rule_call(fn, *args, **kw):
    try:
        return fn(*args, **kw)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except (rule_versions.StateError, sources.StateError) as e:
        raise HTTPException(409, str(e))
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))


def _rule_by(user: dict | None, typed: str) -> dict:
    name = reviewer_name(user, typed)
    if not name:
        raise HTTPException(422, "Your name is required.")
    return {"id": user["id"] if user else None, "name": name}


@app.get("/api/rules/{library_id}/{rule_id}")
def get_rule(library_id: str, rule_id: str, user=require("designguard.library.view")):
    rule = _find_rule(library_id, rule_id)
    block = rule_versions.verify_block(rule)
    return {"rule": rule, "file_rule": _find_rule(library_id, rule_id, apply_versions=False, required=False),
            "versions": rule_versions.history(library_id, rule_id), "editable": rule_versions.editable_for(rule),
            "verify": {"allowed": block is None, "reason": block[0] if block else None}}


@app.post("/api/rules/{library_id}")
def create_rule(library_id: str, body: NewRuleIn, user=require("designguard.rules.edit")):
    if library_id not in {lib["id"] for lib in rules.rule_libraries()}:
        raise HTTPException(404, "Library not found")
    by = _rule_by(user, body.by)
    v = _rule_call(rule_versions.create_rule, library_id, body.rule, body.note, by, {r["id"] for r in rules.load_all()})
    return _rule_event(user, by, "created", v["rule_id"], v)


@app.post("/api/rules/{library_id}/{rule_id}/verify")
def verify_rule(library_id: str, rule_id: str, body: VerifyIn, user=require("designguard.rules.validate")):
    by = _rule_by(user, body.by)
    rule = _find_rule(library_id, rule_id)
    v = _rule_call(rule_versions.verify, library_id, rule_id, rule, by, body.note, body.expected_log)
    return _rule_event(user, by, "re-verified", rule_id, v)


def _rule_event(user, by: dict, verb: str, rule_id: str, version: dict) -> dict:
    activity.record("rule_change", f"{by['name']} {verb} {rule_id} v{version['version']}", actor=actor(user))
    return version


@app.post("/api/rules/{library_id}/{rule_id}/versions")
def propose_rule_version(library_id: str, rule_id: str, body: RuleChangeIn, user=require("designguard.rules.edit")):
    by = _rule_by(user, body.by)
    base = _find_rule(library_id, rule_id)
    eff = {"effective_from": body.effective_from} if "effective_from" in body.model_fields_set else {}  # explicit null clears
    v = _rule_call(rule_versions.propose, library_id, rule_id, base, body.changes, body.note, by, **eff)
    return _rule_event(user, by, "proposed", rule_id, v)


@app.post("/api/rules/{library_id}/{rule_id}/versions/{n}/submit")
def submit_rule_version(library_id: str, rule_id: str, n: int, body: ByIn, user=require("designguard.rules.edit")):
    by = _rule_by(user, body.by)
    return _rule_event(user, by, "submitted", rule_id, _rule_call(rule_versions.submit, library_id, rule_id, n, by, body.expected_log))


@app.post("/api/rules/{library_id}/{rule_id}/versions/{n}/validate")
def validate_rule_version(library_id: str, rule_id: str, n: int, body: ByIn, user=require("designguard.rules.validate")):
    by = _rule_by(user, body.by)
    return _rule_event(user, by, "validated", rule_id, _rule_call(rule_versions.validate, library_id, rule_id, n, by, expected_log=body.expected_log))


@app.post("/api/rules/{library_id}/{rule_id}/versions/{n}/reject")
def reject_rule_version(library_id: str, rule_id: str, n: int, body: RuleRejectIn, user=require("designguard.rules.validate")):
    by = _rule_by(user, body.by)
    return _rule_event(user, by, "rejected", rule_id,
                       _rule_call(rule_versions.reject, library_id, rule_id, n, by, body.note, body.expected_log))


# ------------------------------------------------------------------ source register
class SourceIn(BaseModel):
    id: str = Field(max_length=80)
    title: str = Field(max_length=200)
    issuer: str = Field(max_length=200)
    jurisdiction: str = Field(max_length=20)
    edition: str = Field(max_length=200)
    published_on: Optional[str] = None
    in_force_from: Optional[str] = None
    url: Optional[str] = Field(None, max_length=500)
    notes: str = Field("", max_length=2000)
    by: str = Field("", max_length=120)


class SourceEditIn(BaseModel):
    changes: dict
    by: str = Field("", max_length=120)


class SupersedeIn(BaseModel):
    superseded_by: str = Field(max_length=80)
    note: str = Field(min_length=1, max_length=500)
    by: str = Field("", max_length=120)


@app.get("/api/state-guides")
def list_state_guides(user=require("designguard.view")):
    return state_guide.state_guides()


@app.get("/api/state-guides/{state}")
def get_state_guide(state: str, user=require("designguard.view")):
    return _rule_call(state_guide.state_guide, state)


@app.get("/api/state-guides/{state}/guide.pdf")
def state_guide_pdf(state: str, user=require("designguard.view")):
    g = _rule_call(state_guide.state_guide, state)
    pdf = state_guide.state_guide_pdf(g, user["name"] if user else "Standalone user")
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="state-guide-{g["state"]}.pdf"'})


@app.get("/api/sources")
def list_sources(user=require("designguard.library.view")):
    cites: dict[str, int] = {}
    for r in rules.load_all():
        if r.get("source_id"):
            cites[r["source_id"]] = cites.get(r["source_id"], 0) + 1
    return [s | {"rule_count": cites.get(s["id"], 0)} for s in sources.list_sources()]


@app.get("/api/source-watch")
def source_watch_status(user=require("designguard.library.view")):
    return source_watch.status()


@app.post("/api/source-watch", status_code=202)
def source_watch_run(user=require("designguard.rules.edit")):
    """Check every current source's official page now (in the background). Flags only; changes no rule."""
    return {"started": source_watch.run_in_background()} | source_watch.status()


@app.get("/api/sources/{sid}")
def get_source(sid: str, user=require("designguard.library.view")):
    s = _rule_call(sources.get, sid)
    cited = [{k: r.get(k) for k in ("library_id", "id", "title", "validated", "stale", "archived")}
             for r in rules.load_all() if r.get("source_id") == sid]
    return s | {"rules": cited}


@app.post("/api/sources")
def create_source(body: SourceIn, user=require("designguard.rules.edit")):
    return _rule_call(sources.create, body.model_dump(exclude={"by"}), _rule_by(user, body.by))


@app.patch("/api/sources/{sid}")
def edit_source(sid: str, body: SourceEditIn, user=require("designguard.rules.edit")):
    return _rule_call(sources.update, sid, body.changes, _rule_by(user, body.by))


@app.post("/api/sources/{sid}/checked")
def check_source(sid: str, body: ByIn, user=require("designguard.rules.edit")):
    return _rule_call(sources.mark_checked, sid, _rule_by(user, body.by))


@app.post("/api/sources/{sid}/watch/reviewed")
def source_watch_reviewed(sid: str, body: ByIn, user=require("designguard.rules.edit")):
    return _rule_call(source_watch.mark_reviewed, sid, _rule_by(user, body.by))


@app.post("/api/sources/{sid}/supersede")
def supersede_source(sid: str, body: SupersedeIn, user=require("designguard.rules.validate")):
    return _rule_call(sources.supersede, sid, _rule_by(user, body.by), body.superseded_by, body.note)


# ------------------------------------------------------------------ drawing revisions
class RevisionIn(BaseModel):
    note: Optional[str] = Field(None, max_length=300)


@app.post("/api/projects/{pid}/revisions")
def start_revision(pid: str, body: RevisionIn, user=require("designguard.assess")):
    by = user["name"] if user else "Standalone user"
    label = _update(pid, lambda doc: (revisions.start(doc, by, body.note), doc)[0])
    p = _get(pid)
    activity.record("revision", f"{by} started revision {label}", p, actor=actor(user))
    return p


@app.get("/api/projects/{pid}/compare/{frm}/{to}")
def compare_revisions(pid: str, frm: str, to: str, user=require("designguard.view")):
    return revisions.compare(_get(pid), frm, to)


# ------------------------------------------------------------------ ready for issue
class IssueIn(BaseModel):
    by: str = Field("", max_length=120)
    note: str = Field("", max_length=500)


@app.get("/api/projects/{pid}/issue")
def issue_status(pid: str, user=require("designguard.view")):
    return issue.status(_get(pid))


@app.post("/api/projects/{pid}/issue")
def sign_issue(pid: str, body: IssueIn, user=require("designguard.action.signoff")):
    by = reviewer_name(user, body.by)
    s = _update(pid, lambda doc: issue.sign(doc, by, body.note))
    p = _get(pid)
    activity.record("issue_signoff", f"{s['by']} signed off revision {s['revision']} as ready for issue", p,
                    actor=actor(user))
    return issue.status(p)


@app.get("/api/projects/{pid}/issue-pack.pdf")
def issue_pack(pid: str, user=require("designguard.view")):
    p = _get(pid)
    data = issue.pack(p)
    activity.record("issue_pack", "Downloaded the issue pack", p, actor=actor(user))
    return Response(data, media_type="application/pdf", headers={
        "Content-Disposition": f'inline; filename="IssuePack_{p.get("job_ref") or pid}_Rev{issue.status(p)["revision"]}.pdf"'})


# ------------------------------------------------------------------ Gate 2 accuracy runs
@app.post("/api/accuracy/runs")
def run_accuracy(user=require("designguard.accuracy.run")):
    by = user["name"] if user else "Standalone user"
    run = gate.run(by)
    s = run["summary"]
    activity.record("accuracy_run", f"{by} ran the accuracy check: gate {'met' if s['gate_met'] else 'not met'}, "
                    f"{s['false_passes']} false passes", actor=actor(user))
    return run


@app.get("/api/accuracy/runs")
def list_accuracy_runs(user=require("designguard.library.view")):
    return gate.list_runs()


@app.get("/api/accuracy/runs/{run_id}")
def get_accuracy_run(run_id: int, user=require("designguard.library.view")):
    run = gate.get_run(run_id)
    if run is None:
        raise HTTPException(404, "Run not found")
    return run


# ------------------------------------------------------------------ activity log (notifications)
CLIENT_EVENTS = {"sign_in": "Signed in", "sign_out": "Signed out"}


class ClientEvent(BaseModel):
    kind: str

    @field_validator("kind")
    @classmethod
    def _kind(cls, v):
        if v not in CLIENT_EVENTS:
            raise ValueError(f"kind must be one of {', '.join(CLIENT_EVENTS)}")
        return v


@app.get("/api/activity")
def list_activity(limit: int = 100, user=require("designguard.view")):
    return activity.recent(min(max(limit, 1), 500))


@app.post("/api/activity")
def client_activity(body: ClientEvent, user=require("designguard.assess")):
    return activity.record(body.kind, CLIENT_EVENTS[body.kind], actor=actor(user))


# ------------------------------------------------------------------ tracked actions
STAGES = ("Open", "In progress", "Re-check", "Sign-off", "Closed")


class ActionIn(BaseModel):
    fid: str = Field(max_length=20)
    owner: str = Field("", max_length=120)
    due: str = Field("", max_length=20)
    note: str = Field("", max_length=1000)


class ActionUpdate(BaseModel):
    status: str
    owner: str = Field("", max_length=120)
    due: str = Field("", max_length=20)
    note: str = Field("", max_length=1000)
    signed_off_by: str = Field("", max_length=120)

    @field_validator("status")
    @classmethod
    def _status(cls, v):
        if v not in STAGES:
            raise ValueError(f"status must be one of {', '.join(STAGES)}")
        return v


@app.get("/api/actions")
def list_actions(user=require("designguard.view")):
    out = []
    for item in storage.list_all():
        p = storage.load(item["id"])
        out += [{**a, "project_id": p["id"], "project": item["name"]} for a in p.get("actions", [])]
    return out


@app.post("/api/projects/{pid}/actions")
def create_action(pid: str, body: ActionIn, user=require("designguard.assess")):
    def add(doc):
        f = next((f for f in (doc.get("results") or {}).get("findings", []) if f["fid"] == body.fid), None)
        if not f:
            raise HTTPException(409, "Finding not found. Re-run the assessment first.")
        a = {"id": uuid.uuid4().hex[:8], "fid": f["fid"], "rule_id": f["rule_id"], "title": f["title"],
             "finding_status": f["status"], "clause": f.get("clause"), "location": f.get("location"),
             "action": f.get("corrective_action"), "status": "Open", **body.model_dump(exclude={"fid"}),
             "signed_off_by": "", "created": datetime.now().isoformat(timespec="seconds")}
        doc.setdefault("actions", []).append(a)
        return a, doc

    a, p = _update(pid, add)
    activity.record("action_created", f"Created a tracked action: {a['title']}", p, actor=actor(user))
    return a


def _action_fields(a: dict, body: ActionUpdate, user) -> dict:
    fields = body.model_dump()
    if body.status == "Closed":
        identity.check(user, "designguard.action.signoff")
        fields["signed_off_by"] = reviewer_name(user, body.signed_off_by)
        stored = "" if user is not None else a.get("signed_off_by", "")  # platform: never reuse a stored name
        if not (fields["signed_off_by"] or stored).strip():
            raise HTTPException(422, "Closing an action needs a named reviewer sign-off.")
    elif user is not None:
        if a.get("status") == "Closed":
            identity.check(user, "designguard.action.signoff")  # reopening a signed-off action is a sign-off decision
        fields["signed_off_by"] = ""  # platform mode: only a sign-off by the signed-in reviewer is recorded
    return fields


@app.put("/api/projects/{pid}/actions/{aid}")
def update_action(pid: str, aid: str, body: ActionUpdate, user=require("designguard.assess")):
    def change(doc):
        a = next((a for a in doc.get("actions", []) if a["id"] == aid), None)
        if not a:
            raise HTTPException(404, "Action not found")
        fields, before = _action_fields(a, body, user), a["status"]
        a.update({k: v for k, v in fields.items() if v or k == "status"})
        return a, before, doc

    a, before, p = _update(pid, change)
    if a["status"] == "Closed" and before != "Closed":
        activity.record("action_closed", f"Closed action \"{a['title']}\", signed off by {a['signed_off_by']}", p, actor=actor(user))
    elif a["status"] != before:
        activity.record("action_moved", f"Moved action \"{a['title']}\" to {a['status']}", p, actor=actor(user))
    return a


# ------------------------------------------------------------------ WA compliance guides
class RowsIn(BaseModel):
    rows: list[dict]
    by: str = Field("", max_length=120)


class ReviewIn(BaseModel):
    row_id: str = Field(max_length=20)
    code: str = Field(max_length=12)
    decision: str = Field(max_length=20)
    by: str = Field("", max_length=120)
    value: Optional[str] = Field(None, max_length=40)
    citation: Optional[str] = Field(None, max_length=300)
    note: Optional[str] = Field(None, max_length=1000)


class GuideEditIn(BaseModel):
    by: str = Field("", max_length=120)
    name: Optional[str] = Field(None, max_length=200)
    authority: Optional[str] = None
    authority_slug: Optional[str] = Field(None, max_length=80)
    state: Optional[str] = None
    links: Optional[list[dict]] = None
    dwelling: Optional[str] = Field(None, max_length=40)


def _check_guide_fields(authority, authority_slug, state) -> None:
    if authority is not None and authority not in ("council", "estate", "state"):
        raise HTTPException(422, "Authority must be council, estate or state.")
    if authority_slug is not None and not re.fullmatch(r"[a-z0-9-]+", authority_slug):
        raise HTTPException(422, "Short name: lower-case letters, numbers and hyphens only.")
    if state is not None and state not in STATES:
        raise HTTPException(422, "Unknown state.")


def _clean_links(items) -> list[dict]:
    try:
        return [{"label": str(l.get("label", ""))[:120], "url": str(l["url"])[:500]}
                for l in items if str(l.get("url", "")).startswith(("http://", "https://"))]
    except (TypeError, AttributeError, KeyError):
        raise HTTPException(422, "Links must be a list of {label, url}.")


def _guide_call(fn, *args, **kw):
    try:
        return fn(*args, **kw)
    except KeyError:
        raise HTTPException(404, "Guide or row not found")
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.get("/api/reference/wa-rcodes")
def wa_reference(user=require("designguard.view")):
    d = rcodes_ref.load()
    return {**d, "verified": rcodes_ref.is_verified(d)}


@app.post("/api/reference/wa-rcodes/verify")
def wa_reference_verify(body: ByIn, user=require("designguard.guide.verify")):
    by = reviewer_name(user, body.by)
    lib = _guide_call(rcodes_ref.verify, by)
    activity.record("reference_verify", f"Verified the R-Codes reference library ({lib.get('edition', '')})", actor=actor(user))
    return {**lib, "verified": True}


@app.get("/api/guides")
def list_guides(user=require("designguard.view")):
    return guides.list_all()


@app.get("/api/guides/accuracy")
def guides_accuracy(user=require("designguard.view")):
    """How well DesignGuard read and checked the guides, scored against reviewers' confirmed rows and decisions."""
    return guide_accuracy.overview()


@app.get("/api/guides/{gid}/accuracy")
def guide_accuracy_detail(gid: str, user=require("designguard.view")):
    return _guide_call(guide_accuracy.guide, gid)


@app.post("/api/guides")
async def upload_guide(file: UploadFile = File(...), name: str = Form(..., max_length=200),
                       authority: str = Form(...), authority_slug: str = Form(..., max_length=80),
                       state: str = Form(...), links: str = Form("[]"), user=require("designguard.guide.verify")):
    _check_guide_fields(authority, authority_slug, state)
    try:
        link_list = _clean_links(json.loads(links or "[]"))
    except ValueError:
        raise HTTPException(422, "Links must be a JSON list of {label, url}.")
    data = await file.read()
    if not (file.filename or "").lower().endswith(".pdf") or not data.startswith(b"%PDF"):
        raise HTTPException(400, "Upload the guide as a PDF.")
    if len(data) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"File is larger than {MAX_UPLOAD_MB} MB.")
    g = _guide_call(guides.create, name, authority, authority_slug, state, data, link_list)
    activity.record("guide_upload", f'Uploaded the guide "{name}" ({len(g["rows"])} rows read)', actor=actor(user))
    return g


@app.post("/api/guides/{gid}/edition")
async def upload_guide_edition(gid: str, file: UploadFile = File(...), by: str = Form("", max_length=120),
                               user=require("designguard.guide.verify")):
    data = await file.read()
    if not (file.filename or "").lower().endswith(".pdf") or not data.startswith(b"%PDF"):
        raise HTTPException(400, "Upload the guide as a PDF.")
    if len(data) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"File is larger than {MAX_UPLOAD_MB} MB.")
    g = _guide_call(guides.new_edition, gid, data, reviewer_name(user, by))
    activity.record("guide_edition", f'Uploaded edition {g["edition"]} of "{g["name"]}" '
                                     f'({len(g["edition_changes"])} cell(s) changed)', actor=actor(user))
    return g


@app.get("/api/guides/{gid}")
def get_guide(gid: str, user=require("designguard.view")):
    g = _guide_call(guides.get, gid)
    return g | {"local_documents": guide_sources.local_documents(g, sources.fetch_all())}


@app.patch("/api/guides/{gid}")
def edit_guide(gid: str, body: GuideEditIn, user=require("designguard.guide.verify")):
    by = reviewer_name(user, body.by)
    _check_guide_fields(body.authority, body.authority_slug, body.state)
    links = None if body.links is None else _clean_links(body.links)
    g = _guide_call(guides.update_meta, gid, by, name=body.name, links=links, authority=body.authority,
                    authority_slug=body.authority_slug, state=body.state, dwelling=body.dwelling)
    activity.record("guide_edit", f'{by} edited the details of "{g["name"]}"', actor=actor(user))
    return g


@app.delete("/api/guides/{gid}")
def delete_guide(gid: str, body: ByIn, user=require("designguard.guide.verify")):
    by = reviewer_name(user, body.by)
    g = _guide_call(guides.delete, gid, by)
    activity.record("guide_delete", f'{by} deleted the guide "{g["name"]}"'
                    + (" and its published rules stopped applying" if g.get("rules_withdrawn") else ""), actor=actor(user))
    return {"deleted": gid}


@app.get("/api/guides/{gid}/file")
def guide_file(gid: str, user=require("designguard.view")):
    _guide_call(guides.get, gid)
    return FileResponse(guides.pdf_path(gid), media_type="application/pdf")


@app.get("/api/guides/{gid}/report.pdf")
def guide_report(gid: str, code: Optional[str] = None, format: Optional[str] = None,
                 user=require("designguard.view")):
    """The guide in the compliance team's own format with DesignGuard's check; format=detailed is the long
    comparison report (every figure, R-Codes table and clause, local documents)."""
    g = _guide_call(guides.get, gid)
    if code is not None and code not in g.get("codes", []):
        raise HTTPException(422, f"This guide has no density code {code}.")
    if format not in (None, "detailed"):
        raise HTTPException(422, "format must be 'detailed' or left out.")
    by = user["name"] if user else "Standalone user"
    if format == "detailed":
        pdf = guide_report_mod.guide_report_pdf(g, by, code=code,
                                                local=guide_sources.local_documents(g, sources.fetch_all()))
        name = f"guide-check-{gid}"
    else:
        pdf = guide_pdf.guide_pdf(guides.with_layout(g), by, code=code)
        name = f"{g.get('authority_slug') or gid}-compliance-guide"
    name += f"-{re.sub(r'[^A-Za-z0-9.-]+', '-', code)}" if code else ""
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{name}.pdf"'})


@app.put("/api/guides/{gid}/rows")
def confirm_guide_rows(gid: str, body: RowsIn, user=require("designguard.guide.verify")):
    by = reviewer_name(user, body.by)
    g = _guide_call(guides.confirm_rows, gid, body.rows, by)
    activity.record("guide_rows", f'Confirmed {len(g["rows"])} rows of "{g["name"]}"', actor=actor(user))
    return g


@app.post("/api/guides/{gid}/compare")
def compare_guide(gid: str, user=require("designguard.guide.verify")):
    g = _guide_call(guides.get, gid)
    guides.save(guides.compare(g))
    activity.record("guide_compare", f'Checked "{g["name"]}" against the R-Codes', actor=actor(user))
    return g


@app.put("/api/guides/{gid}/review")
def review_guide_cell(gid: str, body: ReviewIn, user=require("designguard.guide.verify")):
    by = reviewer_name(user, body.by)
    g = _guide_call(guides.decide, gid, body.row_id, body.code, body.decision, by,
                    value=body.value, citation=body.citation, note=body.note)
    activity.record("guide_review", f'{by} decided {body.row_id} {body.code} ({body.decision}) in "{g["name"]}"', actor=actor(user))
    return g


@app.post("/api/guides/{gid}/accept-matches")
def accept_guide_matches(gid: str, body: ByIn, user=require("designguard.guide.verify")):
    by = reviewer_name(user, body.by)
    g, n = _guide_call(guides.accept_matches, gid, by)
    activity.record("guide_review", f'{by} accepted {n} figure(s) matching the R-Codes in "{g["name"]}"', actor=actor(user))
    return g | {"accepted": n}


@app.post("/api/guides/{gid}/publish")
def publish_guide(gid: str, body: ByIn, user=require("designguard.guide.publish")):
    by = reviewer_name(user, body.by)
    path = _guide_call(guides.publish, gid, by)
    g = guides.get(gid)
    n = len(json.loads(path.read_text(encoding="utf-8"))["rules"])
    activity.record("guide_publish", f'Published {n} verified rule(s) from "{g["name"]}"', actor=actor(user))
    return g | {"published_rules": n}



@app.middleware("http")
async def revalidate_pages(request, call_next):
    """Pages, scripts and styles: browser must re-check (cheap 304) so testers never mix old and new files."""
    resp = await call_next(request)
    if "/api/" not in request.url.path:
        resp.headers.setdefault("Cache-Control", "no-cache")
    return resp


service_auth.configured_token()  # a too-short DG_SERVICE_TOKEN stops startup


@app.middleware("http")
async def service_token_guard(request, call_next):
    """Platform mode (DG_SERVICE_TOKEN set): /api/* needs X-Service-Token; optional X-Acting-User is parsed."""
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


app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
