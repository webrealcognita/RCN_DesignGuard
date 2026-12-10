"""Limit tables: a min/max rule's limit picked by drawing values such as lot area, lot width or building height.

value_table = {"rows": [{"when": {<measure>: {"from"|"over": n, "upto": n}, ...},
                         "value": <number or formula>, "on_breach"?: "VERIFY", "firm"?: <number>}, ...]}
A range runs from (inclusive) or over (exclusive) a lower figure, up to (inclusive) an upper one; either end may be
open. The value is a number or a formula over measures (app/exprs.py), e.g. "0.25 * site_area_m2 + 150". The first
row whose ranges all hold gives the limit; a row's on_breach "VERIFY" marks a band where the clause has exceptions
the drawings cannot settle (a shortfall there is VERIFY, never a confirmed breach). Its optional `firm` figure holds
whatever the exceptions (e.g. the setback every part of the building needs): a shortfall past it is a breach.
"""
import ast
import math
import re

from .exprs import eval_expr
from .measures import DERIVED, MEASURES, label, unit

MAX_ROWS = 50
BOUNDS = ("from", "over", "upto")


def _num(v) -> str:
    return f"{v:g}"


def inputs(table: dict) -> list[str]:
    """The measures a table reads: the range keys, then any formula variables, in order of first use."""
    out = []
    for row in table["rows"]:
        out += list(row["when"])
        if isinstance(row["value"], str):
            out += [n.id for n in ast.walk(ast.parse(row["value"], mode="eval")) if isinstance(n, ast.Name)
                    and n.id not in ("min", "max", "abs", "round")]
    return list(dict.fromkeys(out))


def _holds(v: float, r: dict) -> bool:
    return (("from" not in r or v >= r["from"]) and ("over" not in r or v > r["over"])
            and ("upto" not in r or v <= r["upto"]))


def find_row(table: dict, values: dict) -> dict | None:
    for row in table["rows"]:
        if all(values.get(k) is not None and _holds(values[k], r) for k, r in row["when"].items()):
            return row
    return None


def limit(row: dict, values: dict) -> float:
    """MissingInput when a formula needs a value that is not available."""
    v = row["value"]
    return float(v) if not isinstance(v, str) else eval_expr(v, values)


def range_text(key: str, r: dict) -> str:
    def n(x):
        return f"{_num(x)} {unit(key)}".strip()
    if "upto" in r:
        if "from" in r:
            return f"{_num(r['from'])} to {n(r['upto'])}"
        return f"over {_num(r['over'])} up to {n(r['upto'])}" if "over" in r else f"up to {n(r['upto'])}"
    return f"over {n(r['over'])}" if "over" in r else f"{n(r['from'])} or more"


def row_text(row: dict) -> str:
    return ", ".join(f"{label(k).lower()} {range_text(k, r)}" for k, r in row["when"].items())


def value_text(row: dict, measure: str) -> str:
    v = row["value"]
    if not isinstance(v, str):
        return f"{_num(v)} {unit(measure)}".strip()
    words = re.sub(r"[a-z_][a-z0-9_]*", lambda m: label(m.group(0)).lower() if m.group(0) in MEASURES or
                   m.group(0) in DERIVED else m.group(0), v)
    return f"{words.replace('*', '×')} ({unit(measure)})" if unit(measure) else words.replace("*", "×")


def check(table) -> None:
    """ValueError when the table is malformed (an edit or a library file)."""
    if not isinstance(table, dict) or set(table) != {"rows"} or not isinstance(table["rows"], list):
        raise ValueError("value_table must be {\"rows\": [...]}.")
    if not 0 < len(table["rows"]) <= MAX_ROWS:
        raise ValueError(f"value_table must have 1-{MAX_ROWS} rows.")
    for i, row in enumerate(table["rows"], start=1):
        if not isinstance(row, dict) or not {"when", "value"} <= set(row) <= {"when", "value", "on_breach", "firm"}:
            raise ValueError(f"Row {i}: needs 'when' and 'value' (and optionally on_breach and firm).")
        if not isinstance(row["when"], dict) or not row["when"]:
            raise ValueError(f"Row {i}: 'when' must name at least one measure.")
        for k, r in row["when"].items():
            if k not in MEASURES and k not in DERIVED:
                raise ValueError(f"Row {i}: '{k}' is not a measure.")
            if (not isinstance(r, dict) or not r or set(r) - set(BOUNDS) or {"from", "over"} <= set(r)
                    or not all(isinstance(n, (int, float)) and not isinstance(n, bool) and math.isfinite(n)
                               for n in r.values())):
                raise ValueError(f"Row {i}: the range for '{k}' must use from or over, and/or upto, with numbers.")
        v = row["value"]
        if isinstance(v, str):
            try:
                names = inputs({"rows": [row]})
                eval_expr(v, {n: 1.0 for n in names})
            except (SyntaxError, ValueError, ZeroDivisionError) as e:
                raise ValueError(f"Row {i}: the formula '{v}' is not valid ({e}).") from None
            bad = [n for n in names if n not in MEASURES and n not in DERIVED]
            if bad:
                raise ValueError(f"Row {i}: '{bad[0]}' in the formula is not a measure.")
        elif isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            raise ValueError(f"Row {i}: 'value' must be a number or a formula.")
        if row.get("on_breach", "VERIFY") != "VERIFY":
            raise ValueError(f"Row {i}: on_breach can only be VERIFY.")
        if "firm" in row and ("on_breach" not in row or isinstance(row["firm"], bool)
                              or not isinstance(row["firm"], (int, float)) or not math.isfinite(row["firm"])):
            raise ValueError(f"Row {i}: firm must be a number, on a row with on_breach VERIFY.")
