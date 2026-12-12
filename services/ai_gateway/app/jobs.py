"""The two AI jobs: read redlines from a sheet, and check a change against original + revised sheets.

Guards run in a fixed order and every refusal or failure is logged in `calls` (hashes, counts, cost only).
"""
import hashlib
import time
from datetime import datetime, timezone

from pydantic import BaseModel, Field

from . import consent, db, filestore, pages, prompts, providers, validate
from .config import settings
from .providers import ProviderError

LONG_EDGE = {"LOCAL": 1280, "EXTERNAL": 2000}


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


class CheckRequest(_Base):
    change: Change
    original: FileRef
    revised: list[FileRef] = Field(min_length=1, max_length=2)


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
        # Calls that finished before the failure were billed: count them toward the cap.
        used_in, used_out = sum(r.tokens_in for r in results), sum(r.tokens_out for r in results)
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


def check_change(body: dict, user: dict | None) -> dict:
    req = CheckRequest(**body)
    b = req.model_dump()
    refs = [b["original"], *b["revised"]]
    labels = ["O"] + [f"R{i}" for i in range(1, len(req.revised) + 1)]
    names = {"O": "Original"} | {f"R{i}": "Revised" for i in range(1, len(refs))}
    where = {lab: f"{names[lab]} ({r['filename']} p.{r['page']})" for lab, r in zip(labels, refs)}
    desc = req.change.description

    def calls(p, images, results):
        out = []
        for prompt in (prompts.check_prompt(desc, labels), prompts.second_prompt(desc, labels)):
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
