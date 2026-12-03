"""R-Codes Volume 1 (WA) reference library: table values by density code, with source table and page.

Items carry either "code" (e.g. "R40") or "part" ("B" = R25 and below, "C" = R30 and above).
Verification is valid only while the items are unchanged (sha256 of the items at verification time).
"""
import hashlib
import json
import re
from datetime import date

from .config import REFERENCE_FILE


def load() -> dict:
    return json.loads(REFERENCE_FILE.read_text(encoding="utf-8"))


def save(data: dict) -> None:
    REFERENCE_FILE.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")


def base_code(code: str) -> str:
    """'R-MD40' -> 'R40'; normalises case and spaces."""
    c = re.sub(r"\s+", "", str(code or "")).upper()
    return re.sub(r"^R-?MD", "R", c)


def part_for(code: str) -> str:
    m = re.match(r"R(\d+(?:\.\d+)?)", base_code(code))
    return "B" if m and float(m.group(1)) <= 25 else "C"


def lookup(key: str, code: str, wall_height: float | None = None, wall_length: float | None = None,
           data: dict | None = None) -> dict | None:
    """Value for a key and density code. Table-driven keys (2a/2b, 3.4a) take the nearest higher row/column;
    returns None when a condition the table needs is not given."""
    c = base_code(code)
    cands = [i for i in (data or load())["items"]
             if i["key"] == key and (i.get("code") == c or (i.get("part") and i["part"] == part_for(c)))]
    if not cands:
        return None
    given = {"wall_height": wall_height, "wall_length": wall_length}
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
