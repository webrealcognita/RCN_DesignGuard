"""The AI jobs: read redlines from a sheet, check a change against original + revised sheets, read candidate
quantities from a sheet for an estimate, and the text-only plan-tasks, handover and explain-feasibility jobs.

Guards run in a fixed order and every refusal or failure is logged in `calls` (hashes, counts, cost only).
check-change and plan-tasks may carry reviewed Realcognita knowledge (`knowledge`, reference only); without it their
prompts are exactly as before. The rule pack and the knowledge together are capped at CONTEXT_CAP characters.
"""
import hashlib
import json
import time
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from . import consent, db, filestore, pages, prompts, providers, validate
from .config import settings
from .providers import ProviderError

LONG_EDGE = {"LOCAL": 1280, "EXTERNAL": 2000}
CONTEXT_CAP = 20000   # characters of JSON: the approved rule pack and the reviewed knowledge together


class Refused(Exception):
    def __init__(self, status: int, msg: str):
        super().__init__(msg)
        self.status, self.msg = status, msg


class FileRef(BaseModel):
    file_key: str
    filename: str = Field(min_length=1, max_length=255)
    page: int = Field(ge=1)


class _Base(BaseModel):
    module: str = Field(min_length=1, max_length=100)
    job_ref: str = Field(min_length=1, max_length=100)
    round_id: str | None = Field(default=None, max_length=100)
    consent_scope: str


class ReadRequest(_Base, FileRef):
    pass


class Change(BaseModel):
    description: str = Field(min_length=1, max_length=2000)
    page: int = Field(ge=1)
    source_file: str | None = None


class KnowledgeItem(BaseModel):
    """One reviewed Realcognita knowledge entry (the Quality Gate sends only reviewed, in-date, matching entries)."""
    kind: Literal["CLIENT_STANDARD", "REGIONAL_REQUIREMENT", "INTERNAL_PROCEDURE", "HISTORICAL_ERROR"]
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=1000)
    source: str = Field(min_length=1, max_length=500)
    version: int = Field(ge=1)


def _context_size(pack: dict | None, knowledge: list[KnowledgeItem]) -> int:
    size = len(json.dumps(pack)) if pack is not None else 0
    return size + (len(json.dumps([k.model_dump() for k in knowledge])) if knowledge else 0)


def _within_cap(pack: dict | None, knowledge: list[KnowledgeItem]) -> None:
    if _context_size(pack, knowledge) > CONTEXT_CAP:
        raise ValueError(f"the rule pack and knowledge are over {CONTEXT_CAP} characters")


class CheckRequest(_Base):
    change: Change
    original: FileRef
    revised: list[FileRef] = Field(min_length=1, max_length=2)
    knowledge: list[KnowledgeItem] = Field(default_factory=list, max_length=30)

    @model_validator(mode="after")
    def _cap(self):
        _within_cap(None, self.knowledge)
        return self


class Context(BaseModel):
    client: str = Field(max_length=200)
    region: str = Field(max_length=200)


class PlanTask(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    seq: int = Field(ge=1)
    page: int = Field(ge=1)
    source_file: str | None = None
    description: str = Field(min_length=1, max_length=2000)


class PlanRequest(_Base):
    context: Context
    pack: dict
    tasks: list[PlanTask] = Field(min_length=1, max_length=200)
    knowledge: list[KnowledgeItem] = Field(default_factory=list, max_length=30)

    @field_validator("pack")
    @classmethod
    def _pack_size(cls, v: dict) -> dict:
        if len(json.dumps(v)) > CONTEXT_CAP:
            raise ValueError(f"pack is over {CONTEXT_CAP} characters")
        return v

    @model_validator(mode="after")
    def _cap(self):
        _within_cap(self.pack, self.knowledge)
        return self


class QuantityField(BaseModel):
    key: str = Field(pattern=r"^[A-Za-z][A-Za-z0-9_]{0,39}$")
    label: str = Field(min_length=1, max_length=120)
    unit: str = Field(min_length=1, max_length=12)


class QuantityRequest(_Base, FileRef):
    """read-quantities: one sheet and the estimate's allowed fields (the estimating engine sends them)."""
    fields: list[QuantityField] = Field(min_length=1, max_length=80)

    @model_validator(mode="after")
    def _unique_keys(self):
        keys = [f.key for f in self.fields]
        if len(set(keys)) != len(keys):
            raise ValueError("field keys must be unique")
        return self


class HandoverCheck(BaseModel):
    ref: str = Field(min_length=1, max_length=10)
    description: str = Field(max_length=2000)
    result: str = Field(pattern="^(PASS|FAIL|REVIEW)$")
    explanation: str = Field(max_length=2000)


class HandoverRequest(_Base):
    context: Context
    checks: list[HandoverCheck] = Field(min_length=1, max_length=300)

    @model_validator(mode="after")
    def _unique_refs(self):
        refs = [c.ref for c in self.checks]
        if len(set(refs)) != len(refs):
            raise ValueError("check refs must be unique")
        return self


class FeasibilityLot(BaseModel):
    """Land-to-Home: the lot as numbers only (no address, client, coordinates or free text)."""
    width: float | None = None
    depth: float | None = None
    facing: Literal["N", "E", "S", "W"] | None = None
    front: float | None = None
    rear: float | None = None
    left: float | None = None
    right: float | None = None
    coverage: float | None = None
    permeable: float | None = None
    height: float | None = None
    maxStoreys: float | None = None
    budget: float | None = None
    bedrooms: float | None = None
    productType: str = Field("Any", max_length=40)


class FeasibilityDesign(BaseModel):
    reference: int = Field(ge=1, le=30)
    type: str = Field("", max_length=40)
    width: float
    depth: float
    area: float
    height: float
    storeys: float
    beds: float
    status: Literal["FITS", "OVER_BUDGET", "RETAINING_REVIEW", "NOT_SUITABLE"]
    failures: list[str] = Field(default_factory=list, max_length=12)
    coverage: float
    permeability: float
    build: float | None = None
    score: float | None = None
    solar: float | None = None
    mirrored: bool | None = None
    earthworks_cost: float | None = None
    retaining_review: bool = False

    @field_validator("failures")
    @classmethod
    def _short(cls, v: list[str]) -> list[str]:
        if any(len(f) > 300 for f in v):
            raise ValueError("a failure reason is over 300 characters")
        return v


class FeasibilityRequest(_Base):
    """explain-feasibility: Land-to-Home's design match for one lot, calculated by its deterministic engine."""
    lot: FeasibilityLot
    limits_confirmed: bool = False
    terrain: bool = False
    designs: list[FeasibilityDesign] = Field(min_length=1, max_length=30)

    @model_validator(mode="after")
    def _unique_refs(self):
        refs = [d.reference for d in self.designs]
        if len(set(refs)) != len(refs):
            raise ValueError("design references must be unique")
        return self


def _log(body: dict, job: str, user: dict | None, p, outcome: str, started: float, *, pages_n=0, sha=(),
         tokens=(0, 0), cost=0.0, error: str | None = None) -> None:
    with db.get_engine().begin() as conn:
        db.record_call(
            conn, ts=datetime.now(timezone.utc), module=body["module"], job=job, job_ref=body["job_ref"],
            round_id=body.get("round_id"), actor_id=(user or {}).get("id"), actor_name=(user or {}).get("name"),
            provider=p.name if p else "off", model=p.model if p else "", pages=pages_n, file_sha256=list(sha),
            tokens_in=tokens[0], tokens_out=tokens[1], cost_usd=cost,
            duration_ms=int((time.monotonic() - started) * 1000), outcome=outcome, error=error)


def _guard(body: dict, job: str, user: dict | None, started: float):
    """Checks 1-4 in order; returns the provider or raises Refused (already logged)."""
    s = settings()
    p = providers.get_provider(s)

    def refuse(status: int, msg: str):
        _log(body, job, user, p, "refused", started, error=msg)
        raise Refused(status, msg)

    if p is None:
        refuse(503, "AI is switched off on the gateway.")
    if not consent.covers(body["consent_scope"], p.location):
        refuse(403, "The client's AI consent does not cover this provider.")
    ready, reason = p.status()
    if not ready:
        refuse(503, reason or "The AI provider is not ready.")
    if p.paid:
        with db.get_engine().connect() as conn:
            spend = db.month_spend(conn, datetime.now(timezone.utc))
        if spend >= s.cap_usd:
            refuse(429, f"This month's AI spend cap (${s.cap_usd:.2f}) is reached.")
    return s, p


def _load(refs: list[dict], long_edge: int) -> tuple[list[bytes], list[str]]:
    images, shas = [], []
    for r in refs:
        try:
            path = filestore.path_for(r["file_key"])
            data = path.read_bytes()
            images.append(pages.render(path, r["filename"], r["page"], long_edge))
        except FileNotFoundError:
            raise pages.PageError(f"{r['filename']} could not be found.")
        except ValueError as exc:
            raise pages.PageError(str(exc))
        shas.append(hashlib.sha256(data).hexdigest())
    return images, shas


def _run(body: dict, job: str, user: dict | None, refs: list[dict], make_calls):
    """Shared flow: guards, render, provider calls (`make_calls(p, images)` -> (payload, [RunResult])), log."""
    started = time.monotonic()
    s, p = _guard(body, job, user, started)
    try:
        images, shas = _load(refs, LONG_EDGE[p.location])
    except pages.PageError as exc:
        _log(body, job, user, p, "refused", started, error=str(exc))
        raise Refused(400, str(exc))
    results: list = []
    try:
        payload = make_calls(p, images, results)
    except ProviderError as exc:
        # Calls that finished before the failure were billed, and so was a failed call that reached the model
        # (refused, cut off, unreadable answer): count them all toward the cap.
        used_in = sum(r.tokens_in for r in results) + exc.tokens_in
        used_out = sum(r.tokens_out for r in results) + exc.tokens_out
        _log(body, job, user, p, "error", started, pages_n=len(images), sha=shas, tokens=(used_in, used_out),
             cost=providers.cost_usd(s, p, used_in, used_out), error=str(exc))
        raise Refused(502, str(exc))
    t_in, t_out = sum(r.tokens_in for r in results), sum(r.tokens_out for r in results)
    _log(body, job, user, p, "ok", started, pages_n=len(images), sha=shas, tokens=(t_in, t_out),
         cost=providers.cost_usd(s, p, t_in, t_out))
    return {**payload, "provider": p.name, "model": p.model}


def read_redlines(body: dict, user: dict | None) -> dict:
    req = ReadRequest(**body)
    b = req.model_dump()

    def calls(p, images, results):
        r = p.run(prompts.SYSTEM, prompts.read_prompt(req.filename, req.page), images, prompts.READ_SCHEMA)
        results.append(r)
        return {"items": validate.clean_items(r.data)}

    return _run(b, "read-redlines", user, [b], calls)


def read_quantities(body: dict, user: dict | None) -> dict:
    req = QuantityRequest(**body)
    b = req.model_dump()
    units = {f["key"]: f["unit"] for f in b["fields"]}

    def calls(p, images, results):
        r = p.run(prompts.SYSTEM, prompts.quantity_prompt(req.filename, req.page, b["fields"]), images,
                  prompts.quantity_schema(list(units)))
        results.append(r)
        return validate.clean_quantities(r.data, units)

    return _run(b, "read-quantities", user, [b], calls)


def check_change(body: dict, user: dict | None) -> dict:
    req = CheckRequest(**body)
    b = req.model_dump()
    refs = [b["original"], *b["revised"]]
    labels = ["O"] + [f"R{i}" for i in range(1, len(req.revised) + 1)]
    names = {"O": "Original"} | {f"R{i}": "Revised" for i in range(1, len(refs))}
    where = {lab: f"{names[lab]} ({r['filename']} p.{r['page']})" for lab, r in zip(labels, refs)}
    desc, knowledge = req.change.description, b["knowledge"]

    def calls(p, images, results):
        out = []
        for prompt in (prompts.check_prompt(desc, labels, knowledge), prompts.second_prompt(desc, labels, knowledge)):
            r = p.run(prompts.SYSTEM, prompt, images, prompts.CHECK_SCHEMA)
            results.append(r)
            out.append(validate.clean_check(r.data, labels))
        first, second = out
        evidence = []
        for e in first["evidence"] + second["evidence"]:
            line = f"{where[e['image']]}: {e['note']}"
            if line not in evidence:
                evidence.append(line)
        short = lambda c: {"result": c["result"], "explanation": c["explanation"]}
        result = validate.combine(first, second)
        if result == "REVIEW" and first["result"] == second["result"] == "PASS":
            explanation = ("Unsure: the AI did not cite evidence from both the original markup and the "
                           "revised drawing.")
        else:
            explanation = (first if first["result"] == result else second)["explanation"]
        return {"result": result, "explanation": explanation,
                "evidence": evidence, "first": short(first), "second": short(second)}

    return _run(b, "check-change", user, refs, calls)


def plan_tasks(body: dict, user: dict | None) -> dict:
    req = PlanRequest(**body)
    b = req.model_dump()
    ids = [t["id"] for t in b["tasks"]]

    def calls(p, images, results):
        r = p.run(prompts.SYSTEM, prompts.plan_prompt(b["context"], b["pack"], b["tasks"], b["knowledge"]), images,
                  prompts.PLAN_SCHEMA)
        results.append(r)
        return {**validate.clean_plan(r.data, ids), "prompt_version": prompts.PROMPT_VERSION}

    return _run(b, "plan-tasks", user, [], calls)


def handover(body: dict, user: dict | None) -> dict:
    req = HandoverRequest(**body)
    b = req.model_dump()
    refs = [c["ref"] for c in b["checks"]]
    open_refs = [c["ref"] for c in b["checks"] if c["result"] != "PASS"]

    def calls(p, images, results):
        r = p.run(prompts.SYSTEM, prompts.handover_prompt(b["context"], b["checks"]), images,
                  prompts.HANDOVER_SCHEMA)
        results.append(r)
        return {**validate.clean_handover(r.data, refs, open_refs), "prompt_version": prompts.PROMPT_VERSION}

    return _run(b, "handover", user, [], calls)


def explain_feasibility(body: dict, user: dict | None) -> dict:
    req = FeasibilityRequest(**body)
    b = req.model_dump()
    fits = [d["reference"] for d in b["designs"] if d["status"] != "NOT_SUITABLE"]
    data = {k: b[k] for k in ("lot", "limits_confirmed", "terrain", "designs")}

    def calls(p, images, results):
        r = p.run(prompts.SYSTEM, prompts.feasibility_prompt(data), images, prompts.FEASIBILITY_SCHEMA)
        results.append(r)
        return {**validate.clean_feasibility(r.data, fits), "prompt_version": prompts.L2H_PROMPT_VERSION}

    return _run(b, "explain-feasibility", user, [], calls)
