"""Client rate libraries: material and labour rates, waste and pack size for the 51 BOQ lines, each with its source.
An edit makes the library a draft again (version + 1); someone other than the last editor reviews it, and only a
reviewed library can price an estimate."""
import copy
from datetime import date

import sqlalchemy as sa

from . import db
from . import measured as M
from .estimates import STALE, Problem, new_id, now, who

RATE_KEYS = ("material", "labour", "waste", "pack")


def blank_rates() -> dict:
    return {code: {"material": None, "labour": None, "waste": w, "pack": p, "source": ""}
            for code, _t, _d, _u, _f, w, p, _m, _l in M.RULES}


def missing(rates: dict) -> list[str]:
    """BOQ codes whose rate is incomplete: a number missing, waste over 100 %, pack not positive or no source."""
    out = []
    for code in M.RULE_CODES:
        r = rates.get(code) or {}
        if (not all(M.valid(r.get(k)) for k in RATE_KEYS) or r["waste"] > 100 or r["pack"] <= 0
                or not (r.get("source") or "").strip()):
            out.append(code)
    return out


def _view(row) -> dict:
    return {**dict(row), "missing": missing(row["rates"])}


def get(conn, lid: str, lock: bool = False):
    q = sa.select(db.rate_libraries).where(db.rate_libraries.c.id == lid)
    row = conn.execute(q.with_for_update() if lock else q).mappings().first()
    if row is None:
        raise Problem(404, "Rate library not found.")
    return row


def list_all(conn) -> list[dict]:
    rows = conn.execute(sa.select(db.rate_libraries).order_by(db.rate_libraries.c.client)).mappings()
    return [{k: v for k, v in _view(r).items() if k != "rates"} for r in rows]


def view(conn, lid: str) -> dict:
    return _view(get(conn, lid))


def create(conn, client: str, region: str, from_estimate: dict | None, user: dict | None) -> str:
    rates = blank_rates()
    if from_estimate is not None:
        for code in M.RULE_CODES:
            src = from_estimate["doc"]["rates"].get(code) or {}
            rates[code] = {k: src.get(k) for k in RATE_KEYS} | {"source": src.get("source") or ""}
    me, lid, t = who(user), new_id(), now()
    conn.execute(db.rate_libraries.insert().values(
        id=lid, client=client, region=region, rates=rates, status="DRAFT", version=1, last_editor=me["name"],
        last_editor_id=me["id"], created_at=t, updated_at=t))
    return lid


def update(conn, lid: str, expected: int, client: str | None, region: str | None, effective: date | None,
           rates: dict | None, user: dict | None) -> None:
    row = get(conn, lid, lock=True)
    if expected != row["version"]:
        raise Problem(409, STALE.replace("estimate", "rate library"))
    new_rates = copy.deepcopy(row["rates"])
    for code, r in (rates or {}).items():
        if code not in new_rates:
            raise Problem(400, f"Unknown BOQ line: {code}")
        new_rates[code] = {**new_rates[code], **r}
    me = who(user)
    conn.execute(db.rate_libraries.update().where(db.rate_libraries.c.id == lid).values(
        client=client or row["client"], region=region if region is not None else row["region"],
        effective_date=effective if effective is not None else row["effective_date"], rates=new_rates,
        status="DRAFT", version=row["version"] + 1, last_editor=me["name"], last_editor_id=me["id"],
        reviewed_by=None, reviewed_by_id=None, reviewed_at=None, updated_at=now()))


def review(conn, lid: str, expected: int, user: dict | None) -> None:
    row = get(conn, lid, lock=True)
    if expected != row["version"]:
        raise Problem(409, STALE.replace("estimate", "rate library"))
    if row["status"] == "REVIEWED":
        raise Problem(409, "This version is already reviewed.")
    gaps = missing(row["rates"])
    if gaps:
        raise Problem(409, f"{len(gaps)} BOQ line{'s' if len(gaps) != 1 else ''} still need a complete rate and "
                           f"source: {', '.join(gaps[:8])}{'…' if len(gaps) > 8 else ''}.")
    if not row["effective_date"]:
        raise Problem(409, "Set the date these rates take effect first.")
    if user and user["id"] == row["last_editor_id"]:
        raise Problem(403, "You made the last change, so another estimator must review it.")
    me = who(user)
    conn.execute(db.rate_libraries.update().where(db.rate_libraries.c.id == lid).values(
        status="REVIEWED", reviewed_by=me["name"], reviewed_by_id=me["id"], reviewed_at=now()))
