"""RCN DesignGuard v0.1 - FastAPI app (localhost-only controlled test build)."""
import json
import re
import shutil
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from . import annotate, engine, extraction, reporting, rules, storage
from .config import DATA_DIR, MAX_UPLOAD_MB, OVERLAYS, SAMPLES_DIR, STATES, STATIC_DIR, VERSION, ZONES
from .measures import DERIVED, MEASURES

app = FastAPI(title="RCN DesignGuard", version=VERSION)
SLUG = r"^[a-z0-9-]*$"


class ProjectIn(BaseModel):
    name: str = Field("", max_length=200)
    state: str
    suburb: str = Field("", max_length=120)
    address: str = Field("", max_length=200)
    lot: str = Field("", max_length=60)
    council: str = Field("", pattern=SLUG, max_length=80)
    zone: str = Field("", max_length=20)
    overlays: list[str] = []
    estate: str = Field("", pattern=SLUG, max_length=80)
    client: str = Field("", pattern=SLUG, max_length=80)
    drafter: str = Field("", max_length=120)
    revision: str = Field("", max_length=20)

    @field_validator("state")
    @classmethod
    def _state(cls, v):
        if v not in STATES:
            raise ValueError(f"state must be one of {', '.join(STATES)}")
        return v


def _get(pid: str) -> dict:
    try:
        return storage.load(pid)
    except KeyError:
        raise HTTPException(404, "Project not found")


def _ingest(p: dict, src: Path, original_name: str) -> dict:
    fid = uuid.uuid4().hex[:8]
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", Path(original_name).name)[:80] or "drawing"
    fdir = storage.pdir(p["id"]) / "files"
    fdir.mkdir(parents=True, exist_ok=True)
    stored = fdir / f"{fid}_{safe}"
    shutil.copyfile(src, stored) if src != stored else None
    try:
        ex = extraction.extract(stored)
    except Exception as e:  # noqa: BLE001 - surface any parser error to the user
        stored.unlink(missing_ok=True)
        raise HTTPException(422, f"Could not read {safe}: {e}")
    (fdir / f"{fid}.text.json").write_text(json.dumps(ex["page_text"]), encoding="utf-8")
    rec = {"id": fid, "name": safe, "stored": stored.name, "type": stored.suffix[1:].lower(), "pages": ex["pages"],
           "measures": ex["measures"], "warnings": ex["warnings"],
           "uploaded": datetime.now().isoformat(timespec="seconds")}
    p["files"].append(rec)
    p["results"] = None
    storage.save(p)
    return rec


# ------------------------------------------------------------------ metadata
@app.get("/api/meta")
def meta():
    return {"version": VERSION, "states": STATES, "zones": ZONES, "overlays": OVERLAYS,
            "libraries": rules.catalog(),
            "measures": {k: {"label": v["label"], "unit": v["unit"]} for k, v in MEASURES.items()},
            "derived": {k: {"label": v["label"], "unit": v["unit"]} for k, v in DERIVED.items()}}


# ------------------------------------------------------------------ projects
@app.get("/api/projects")
def list_projects():
    return storage.list_all()


@app.post("/api/projects")
def create_project(body: ProjectIn):
    return storage.create(body.model_dump())


@app.get("/api/projects/{pid}")
def get_project(pid: str):
    return _get(pid)


@app.put("/api/projects/{pid}")
def update_project(pid: str, body: ProjectIn):
    p = _get(pid)
    p.update(body.model_dump())
    p["results"] = None
    storage.save(p)
    return p


@app.delete("/api/projects/{pid}")
def delete_project(pid: str):
    _get(pid)
    storage.delete(pid)
    return {"deleted": pid}


@app.get("/api/projects/{pid}/rules")
def project_rules(pid: str):
    p = _get(pid)
    return [{"id": r["id"], "title": r["title"], "layer": r.get("layer"), "library": r["library"],
             "validated": r["validated"], "clause": r.get("clause"), "applies": engine.applies(r, p)}
            for r in rules.load_for_project(p)]


# ------------------------------------------------------------------ drawings
@app.post("/api/projects/{pid}/files")
async def upload(pid: str, file: UploadFile = File(...)):
    p = _get(pid)
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".pdf", ".dxf"):
        raise HTTPException(400, "Upload a PDF or DXF drawing.")
    data = await file.read()
    if len(data) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"File is larger than {MAX_UPLOAD_MB} MB.")
    tmp = storage.pdir(pid) / f"upload_{uuid.uuid4().hex[:6]}{ext}"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_bytes(data)
    try:
        return _ingest(p, tmp, file.filename or f"drawing{ext}")
    finally:
        tmp.unlink(missing_ok=True)


@app.delete("/api/projects/{pid}/files/{fid}")
def delete_file(pid: str, fid: str):
    p = _get(pid)
    rec = next((f for f in p["files"] if f["id"] == fid), None)
    if not rec:
        raise HTTPException(404, "File not found")
    fdir = storage.pdir(pid) / "files"
    (fdir / rec["stored"]).unlink(missing_ok=True)
    (fdir / f"{fid}.text.json").unlink(missing_ok=True)
    p["files"] = [f for f in p["files"] if f["id"] != fid]
    p["results"] = None
    storage.save(p)
    return {"deleted": fid}


# ------------------------------------------------------------------ measurements + assessment
@app.get("/api/projects/{pid}/measurements")
def get_measurements(pid: str):
    return engine.resolve(_get(pid))


@app.put("/api/projects/{pid}/measurements")
def set_measurements(pid: str, body: dict[str, Optional[float]]):
    p = _get(pid)
    unknown = [k for k in body if k not in MEASURES]
    if unknown:
        raise HTTPException(400, f"Unknown measures: {', '.join(unknown)}")
    if any(v is not None and v < 0 for v in body.values()):
        raise HTTPException(400, "Measurements cannot be negative.")
    p["manual"] = {k: v for k, v in body.items() if v is not None}
    p["results"] = None
    storage.save(p)
    return engine.resolve(p)


@app.post("/api/projects/{pid}/assess")
def assess(pid: str):
    p = _get(pid)
    p["results"] = engine.assess(p, storage.texts(p))
    storage.save(p)
    return p["results"]


def _results(p):
    if not p.get("results"):
        raise HTTPException(409, "Run the assessment first.")
    return p["results"]


@app.get("/api/projects/{pid}/report.pdf")
def report_pdf(pid: str):
    p = _get(pid)
    data = reporting.pdf_report(p, _results(p))
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="DesignGuard_{pid}.pdf"'})


@app.get("/api/projects/{pid}/report.csv")
def report_csv(pid: str):
    p = _get(pid)
    return Response(reporting.csv_report(_results(p)), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="DesignGuard_{pid}.csv"'})


@app.get("/api/projects/{pid}/annotated/{fid}.pdf")
def annotated(pid: str, fid: str):
    p = _get(pid)
    res = _results(p)
    rec = next((f for f in p["files"] if f["id"] == fid and f["type"] == "pdf"), None)
    if not rec:
        raise HTTPException(404, "PDF drawing not found")
    data = annotate.annotate_pdf(storage.pdir(pid) / "files" / rec["stored"], rec["name"], res)
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="Markup_{rec["name"]}"'})


@app.get("/api/projects/{pid}/files/{fid}")
def original(pid: str, fid: str):
    p = _get(pid)
    rec = next((f for f in p["files"] if f["id"] == fid), None)
    if not rec:
        raise HTTPException(404, "File not found")
    return FileResponse(storage.pdir(pid) / "files" / rec["stored"], filename=rec["name"])


# ------------------------------------------------------------------ training example
@app.post("/api/demo")
def demo():
    p = storage.create({
        "name": "Training - Lot 214 Example Court (fictional)", "state": "VIC", "suburb": "Riverbend (fictional)",
        "address": "214 Example Court, Riverbend VIC (fictional)", "lot": "Lot 214 PS000000",
        "council": "sample-city-council", "zone": "GRZ1", "overlays": ["BMO"], "estate": "riverbend-estate",
        "client": "demo-builder", "drafter": "Training", "revision": "B"})
    _ingest(p, SAMPLES_DIR / "RCN_training_drawings.pdf", "RCN_training_drawings.pdf")
    return storage.load(p["id"])


# ------------------------------------------------------------------ rule library (read-only)
@app.get("/api/rules")
def all_rules():
    return [{k: r.get(k) for k in ("id", "title", "layer", "library", "library_status", "library_version",
                                   "validated", "validated_by", "validated_on", "clause", "source")}
            for r in rules.load_all()]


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
def list_actions():
    out = []
    for item in storage.list_all():
        p = storage.load(item["id"])
        out += [{**a, "project_id": p["id"], "project": item["name"]} for a in p.get("actions", [])]
    return out


@app.post("/api/projects/{pid}/actions")
def create_action(pid: str, body: ActionIn):
    p = _get(pid)
    f = next((f for f in (p.get("results") or {}).get("findings", []) if f["fid"] == body.fid), None)
    if not f:
        raise HTTPException(409, "Finding not found. Re-run the assessment first.")
    a = {"id": uuid.uuid4().hex[:8], "fid": f["fid"], "rule_id": f["rule_id"], "title": f["title"],
         "finding_status": f["status"], "clause": f.get("clause"), "location": f.get("location"),
         "action": f.get("corrective_action"), "status": "Open", **body.model_dump(exclude={"fid"}),
         "signed_off_by": "", "created": datetime.now().isoformat(timespec="seconds")}
    p.setdefault("actions", []).append(a)
    storage.save(p)
    return a


@app.put("/api/projects/{pid}/actions/{aid}")
def update_action(pid: str, aid: str, body: ActionUpdate):
    p = _get(pid)
    a = next((a for a in p.get("actions", []) if a["id"] == aid), None)
    if not a:
        raise HTTPException(404, "Action not found")
    if body.status == "Closed" and not (body.signed_off_by or a.get("signed_off_by")).strip():
        raise HTTPException(422, "Closing an action needs a named reviewer sign-off.")
    a.update({k: v for k, v in body.model_dump().items() if v or k == "status"})
    storage.save(p)
    return a


# ------------------------------------------------------------------ RCN AI Quality Gate (sister product, mounted at /qg)
# Own package, SQLite store and data folder; shares this server and port. Mounted sub-apps skip lifespan, so init here.
import os  # noqa: E402
os.environ.setdefault("RCN_DATA_DIR", str(DATA_DIR.parent / "quality_gate"))
os.environ.setdefault("RCN_BASE_URL", "http://127.0.0.1:8765/qg")
from quality_gate import db as qg_db  # noqa: E402
from quality_gate.main import app as qg_app  # noqa: E402
qg_db.init()
app.mount("/qg", qg_app)

app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
