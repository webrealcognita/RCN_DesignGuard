"""Validation of rule fields (edits and new rules) and project-value matching shared with the engine.

Patterns are exact or end in `*` (prefix), case-insensitive, as in `applies_when`.
"""
import math
import re

from . import sources, value_table
from .measures import DERIVED, MEASURES

SEVERITIES = ("high", "medium", "low")
RULE_TYPES = ("min", "max", "text_present")
# applies_when keys: project fields (plus overlays_any). value_by keys: single-valued project fields.
VALUE_BY_KEYS = ("zone", "density_code", "council", "estate", "client", "suburb", "building_class", "building_type")
APPLIES_KEYS = ("state", *VALUE_BY_KEYS, "overlays_any")
MAX_LEN = {"title": 200, "clause": 1000, "source": 1000, "corrective_action": 1000, "edition": 200,
           "requirement": 300}
RULE_ID = re.compile(r"^[A-Z0-9][A-Z0-9-]{1,39}$")
MAX_ITEMS, ITEM_LEN = 50, 40
NEW_RULE_KEYS = ("id", "title", "type", "measure", "value", "value_by", "clause", "source_id", "source", "edition",
                 "corrective_action", "severity", "applies_when", "patterns", "requirement")


def is_number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def matches(value: str, pattern: str) -> bool:
    v, p = str(value).upper(), str(pattern).upper()
    return v == p or (p.endswith("*") and v.startswith(p[:-1]))


def pick(values: dict, value: str):
    """The number for `value`: an exact pattern first, then the longest matching prefix; None when nothing matches."""
    hits = [(p, n) for p, n in values.items() if matches(value, p)]
    if not str(value).strip() or not hits:
        return None
    return max(hits, key=lambda h: (not h[0].endswith("*"), len(h[0])))[1]


def _patterns(v, what: str) -> None:
    if (not isinstance(v, list) or not 0 < len(v) <= MAX_ITEMS
            or not all(isinstance(x, str) and x.strip() and len(x) <= ITEM_LEN for x in v)):
        raise ValueError(f"{what} must be a list of 1-{MAX_ITEMS} values of at most {ITEM_LEN} characters.")


def check_applies_when(v) -> None:
    if not isinstance(v, dict):
        raise ValueError("applies_when must be an object of field -> list of values.")
    for k, allowed in v.items():
        if k not in APPLIES_KEYS:
            raise ValueError(f"applies_when key '{k}' is not a project field. Allowed: {', '.join(APPLIES_KEYS)}.")
        _patterns(allowed, f"applies_when.{k}")


def check_value_by(v) -> None:
    if not isinstance(v, dict) or set(v) != {"key", "values"}:
        raise ValueError("value_by must be {\"key\": <project field>, \"values\": {<pattern>: <number>}}.")
    if v["key"] not in VALUE_BY_KEYS:
        raise ValueError(f"value_by key must be one of {', '.join(VALUE_BY_KEYS)}.")
    vals = v["values"]
    if not isinstance(vals, dict) or not 0 < len(vals) <= MAX_ITEMS:
        raise ValueError(f"value_by values must have 1-{MAX_ITEMS} entries.")
    _patterns(list(vals), "value_by patterns")
    if not all(is_number(n) for n in vals.values()):
        raise ValueError("value_by values must be finite numbers.")


def _text(k: str, v) -> None:
    if not isinstance(v, str) or not v.strip():
        raise ValueError(f"'{k}' must be non-empty text.")
    if k in MAX_LEN and len(v) > MAX_LEN[k]:
        raise ValueError(f"'{k}' must be at most {MAX_LEN[k]} characters.")


def check_field(k: str, v) -> None:
    """One editable field's value (ValueError when bad)."""
    if k == "value":
        if not is_number(v):
            raise ValueError("'value' must be a finite number.")
    elif k == "severity":
        if v not in SEVERITIES:
            raise ValueError(f"severity must be one of {', '.join(SEVERITIES)}.")
    elif k == "archived":
        if not isinstance(v, bool):
            raise ValueError("'archived' must be true or false.")
    elif k == "applies_when":
        check_applies_when(v)
    elif k == "value_by":
        check_value_by(v)
    elif k == "value_table":
        value_table.check(v)
    elif k == "source_id":
        if not isinstance(v, str) or not sources.ID.match(v) or not sources.exists(v):
            raise ValueError(f"source_id '{v}' is not in the source register.")
    else:
        _text(k, v)


def exclusive_value(changes: dict, base: dict) -> dict:
    """`value` and `value_by` are mutually exclusive: setting one clears the other when the rule has it."""
    if changes.get("value") is not None and changes.get("value_by") is not None:
        raise ValueError("Set either 'value' or 'value_by', not both.")
    if "value_by" in changes and base.get("value") is not None:
        return {**changes, "value": None}
    if "value" in changes and base.get("value_by") is not None:
        return {**changes, "value_by": None}
    return changes


def _check_patterns(v) -> None:
    if not isinstance(v, list) or not 0 < len(v) <= 20 or not all(isinstance(p, str) and 0 < len(p) <= 200 for p in v):
        raise ValueError("patterns must be a list of 1-20 search patterns (at most 200 characters each).")
    for p in v:
        try:
            re.compile(p)
        except re.error as e:
            raise ValueError(f"Pattern '{p}' is not a valid search pattern: {e}.")


def _check_kind(d: dict) -> None:
    t = d.get("type")
    if t not in RULE_TYPES:
        raise ValueError(f"type must be one of {', '.join(RULE_TYPES)}.")
    if t == "text_present":
        if any(k in d for k in ("measure", "value", "value_by")):
            raise ValueError("A text_present rule has patterns, not a measure or value.")
        _check_patterns(d.get("patterns"))
        return
    if d.get("measure") not in MEASURES and d.get("measure") not in DERIVED:
        raise ValueError("measure must be one of the measurement catalogue keys.")
    if "patterns" in d or "requirement" in d:
        raise ValueError("patterns and requirement are only for text_present rules.")
    if (d.get("value") is None) == (d.get("value_by") is None):
        raise ValueError("A min/max rule needs exactly one of 'value' or 'value_by'.")


def check_definition(d: dict) -> tuple[str, dict]:
    """A new rule: (rule_id, fields to store). Draft until validated through the normal review flow."""
    if not isinstance(d, dict):
        raise ValueError("rule must be an object.")
    unknown = [k for k in d if k not in NEW_RULE_KEYS]
    if unknown:
        raise ValueError(f"Unknown field(s): {', '.join(unknown)}.")
    rid = d.get("id")
    if not isinstance(rid, str) or not RULE_ID.match(rid):
        raise ValueError("id must be 2-40 upper-case letters, digits and hyphens (e.g. VIC-A2-1).")
    missing = [k for k in ("title", "clause", "source_id", "corrective_action", "severity") if d.get(k) in (None, "")]
    if missing:
        raise ValueError(f"Required: {', '.join(missing)}.")
    _check_kind(d)
    for k, v in d.items():
        if k not in ("id", "type", "measure", "patterns") and not (k in ("value", "value_by") and v is None):
            check_field(k, v)
    return rid, {k: v for k, v in d.items() if k != "id"}
