"""R-Codes Volume 1 (WA) reference library: table values by density code, with source table and page.

Items carry "code" (e.g. "R40"), "part" ("B" or "C", applies to every code that part governs), or both (an R30-R40
row from a Part B or a Part C table). Since the April 2026 edition, R30-R40 is Part B for single houses and Part C for
grouped/multiple dwellings, so a lookup there without the dwelling type gives a value only when both parts agree.
Verification is valid only while the items are unchanged (sha256 of the items at verification time).
"""
import hashlib
import json
import re
from datetime import date

from .config import REFERENCE_FILE, REFERENCE_VERIFY_FILE

_SIGN_OFF = ("verified_by", "verified_on", "verified_hash")


def load() -> dict:
    """The library file, with the reviewer sign-off from the data dir laid over its header."""
    data = json.loads(REFERENCE_FILE.read_text(encoding="utf-8"))
    if REFERENCE_VERIFY_FILE.exists():
        sign_off = json.loads(REFERENCE_VERIFY_FILE.read_text(encoding="utf-8"))
        data["library"].update({k: sign_off.get(k) for k in _SIGN_OFF})
    return data


def save(data: dict) -> None:
    """Store only the sign-off: the library file itself is read-only content (edited in the repo, not the app)."""
    REFERENCE_VERIFY_FILE.parent.mkdir(parents=True, exist_ok=True)
    REFERENCE_VERIFY_FILE.write_text(json.dumps({k: data["library"].get(k) for k in _SIGN_OFF}, indent=1), encoding="utf-8")


def base_code(code: str) -> str:
    """'R-MD40' -> 'R40'; normalises case and spaces."""
    c = re.sub(r"\s+", "", str(code or "")).upper()
    return re.sub(r"^R-?MD", "R", c)


SINGLE = "single house"


def parts_for(code: str, dwelling: str | None = None) -> set[str]:
    """Parts that govern a density code (April 2026 edition): Part B for R25 and below, Part C for R50 and above;
    R30-R40 is Part B for a single house and Part C for grouped/multiple dwellings, so both when the type is unknown.
    A code range takes every part of its codes."""
    if _RANGE_RE.match(base_code(code)):
        return set().union(*(parts_for(c, dwelling) for c in codes_in(code))) or {"B"}
    m = re.match(r"R(\d+(?:\.\d+)?)", base_code(code))
    n = float(m.group(1)) if m else 999
    if n <= 25:
        return {"B"}
    if n > 40:
        return {"C"}
    if not dwelling:
        return {"B", "C"}
    return {"B"} if dwelling.strip().lower() == SINGLE else {"C"}


def _lookup_part(items: list, key: str, c: str, part: str, given: dict) -> dict | None:
    cands = [i for i in items if i["key"] == key and (
        (i.get("code") == c and i.get("part", part) == part) or (not i.get("code") and i.get("part") == part))]
    if not cands:
        return None
    for cond in ("wall_height", "wall_length"):
        if any(cond in i.get("conditions", {}) for i in cands):
            if given[cond] is None:
                return None
            higher = sorted({i["conditions"][cond] for i in cands if i["conditions"][cond] >= given[cond]})
            if not higher:
                return None
            cands = [i for i in cands if i["conditions"][cond] == higher[0]]
    if any("site_area_max" in i.get("conditions", {}) for i in cands):
        return None   # banded by site area, not by code (Table 1.1a)
    return cands[0]


def by_part(key: str, code: str, wall_height: float | None = None, wall_length: float | None = None,
            data: dict | None = None, dwelling: str | None = None) -> dict:
    """{part: item or None} for every part that may govern the code."""
    items, given = (data or load())["items"], {"wall_height": wall_height, "wall_length": wall_length}
    return {p: _lookup_part(items, key, base_code(code), p, given) for p in sorted(parts_for(code, dwelling))}


_RANGE_RE = re.compile(r"^R(\d+(?:\.\d+)?)-R(\d+(?:\.\d+)?)$")


def codes_in(code: str, data: dict | None = None) -> list[str]:
    """The reference's density codes a guide column covers: 'R40-R60' -> ['R40', 'R50', 'R60']; a single code -> [it]."""
    m = _RANGE_RE.match(base_code(code))
    if not m:
        return [base_code(code)]
    lo, hi = sorted((float(m.group(1)), float(m.group(2))))
    known = {i["code"] for i in (data or load())["items"] if re.fullmatch(r"R\d+(?:\.\d+)?", i.get("code") or "")}
    return sorted((c for c in known if lo <= float(c[1:]) <= hi), key=lambda c: float(c[1:]))


def spread(key: str, code: str, wall_height: float | None = None, wall_length: float | None = None,
           data: dict | None = None, dwelling: str | None = None) -> list[tuple[str, dict | None]]:
    """(code, item or None) for every code a range column covers."""
    data = data or load()
    return [(c, lookup(key, c, wall_height, wall_length, data, dwelling)) for c in codes_in(code, data)]


def lookup(key: str, code: str, wall_height: float | None = None, wall_length: float | None = None,
           data: dict | None = None, dwelling: str | None = None) -> dict | None:
    """Value for a key and density code. Table-driven keys (2a/2b, 3.4a) take the nearest higher row/column;
    returns None when a condition the table needs is not given, or when the value depends on the dwelling type
    (R30-R40 without a dwelling type, and Part B and Part C differ). A code range ('R40-R60') has a value only
    when every code in it has the same one."""
    if _RANGE_RE.match(base_code(code)):
        found = [i for _, i in spread(key, code, wall_height, wall_length, data, dwelling)]
        return found[0] if found and None not in found and len({i["value"] for i in found}) == 1 else None
    found = list(by_part(key, code, wall_height, wall_length, data, dwelling).values())
    if any(i is None for i in found) or len({i["value"] for i in found}) != 1:
        return None
    return found[0]


def dwelling_dependent(key: str, code: str, wall_height: float | None = None, wall_length: float | None = None,
                       data: dict | None = None) -> bool:
    """True when a single house and a grouped dwelling at this code get different answers (one may have none)."""
    if _RANGE_RE.match(base_code(code)):
        return any(dwelling_dependent(key, c, wall_height, wall_length, data) for c in codes_in(code, data))
    found = list(by_part(key, code, wall_height, wall_length, data).values())
    return len(found) > 1 and any(i is not None for i in found) and (
        any(i is None for i in found) or len({i["value"] for i in found}) > 1)


def _hash(items: list) -> str:
    return hashlib.sha256(json.dumps(items, sort_keys=True).encode()).hexdigest()


def is_verified(data: dict | None = None) -> bool:
    d = data or load()
    lib = d["library"]
    return bool(lib.get("verified_by") and lib.get("verified_on") and lib.get("verified_hash") == _hash(d["items"]))


def verify(name: str) -> dict:
    name = (name or "").strip()
    if not name:
        raise ValueError("A named reviewer is required to verify the R-Codes reference library.")
    d = load()
    d["library"].update(verified_by=name, verified_on=date.today().isoformat(), verified_hash=_hash(d["items"]))
    save(d)
    return d["library"]
