"""Clean model output and combine the two independent checks. AI never raises a result to PASS alone."""
import math
import re

from .providers import ProviderError

RESULTS = ("PASS", "FAIL", "REVIEW")
_RANK = {"PASS": 0, "REVIEW": 1, "FAIL": 2}


def _text(v: object, cap: int) -> str:
    return v.strip()[:cap] if isinstance(v, str) else ""


def clean_items(raw: object, max_items: int = 30) -> list[dict]:
    items = raw.get("items") if isinstance(raw, dict) else None
    out: list[dict] = []
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        desc = _text(it.get("description"), 500)
        if len(desc) < 3:
            continue
        conf = it.get("confidence")
        conf = 0.5 if isinstance(conf, bool) or not isinstance(conf, (int, float)) or conf != conf \
            else max(0.0, min(1.0, float(conf)))
        out.append({"description": desc, "evidence": _text(it.get("evidence"), 500),
                    "location": _text(it.get("location"), 200), "confidence": conf})
        if len(out) >= max_items:
            break
    return out


def clean_check(raw: object, labels: list[str]) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    result = raw.get("result")
    evidence = []
    for e in raw.get("evidence") if isinstance(raw.get("evidence"), list) else []:
        if isinstance(e, dict) and e.get("image") in labels:
            evidence.append({"image": e["image"], "note": _text(e.get("note"), 300)})
    return {"result": result if result in RESULTS else "REVIEW",
            "explanation": _text(raw.get("explanation"), 1000), "evidence": evidence[:10]}


def two_sided(check: dict) -> bool:
    images = {e["image"] for e in check.get("evidence", [])}
    return "O" in images and any(i.startswith("R") for i in images)


def combine(first: dict, second: dict) -> str:
    result = max(first["result"], second["result"], key=_RANK.__getitem__)
    if result == "PASS" and not (two_sided(first) and two_sided(second)):
        return "REVIEW"
    return result


_COMPLIANT = re.compile(r"\bcompliant\b", re.I)
RISKS = ("LOW", "MEDIUM", "HIGH")


def _invalid(what: str) -> ProviderError:
    return ProviderError(f"The AI's {what} was not valid, so it was not used.")


def _say(v: object, cap: int, what: str) -> str:
    """Trimmed model text; the word 'compliant' makes the whole answer invalid (never claim compliance)."""
    t = _text(v, cap)
    if _COMPLIANT.search(t):
        raise _invalid(what)
    return t


# A model with nothing to ask still fills the field: "No", "None.", "N/A", "No ambiguity or missing information."
_NO_QUESTION = re.compile(
    r"^(?:-+|—|n/?a|nil|no|nope|not\s+applicable|nothing(?:\s+to\s+(?:ask|clarify))?"
    r"|none(?:\s+(?:needed|required|identified))?"
    r"|no(?:\s+(?:further|additional|outstanding|open))?\s+(?:ambiguit(?:y|ies)|questions?|clarifications?"
    r"|issues?|missing\s+information|information\s+missing|concerns?)\b[^?.;:,]{0,40})[.!]?$", re.I)


def _question(v: object, cap: int, what: str) -> str:
    """A question, or '' when the model wrote a placeholder that asks nothing."""
    t = _say(v, cap, what)
    return "" if _NO_QUESTION.match(t) else t


def _list(v: object, what: str) -> list:
    if not isinstance(v, list):
        raise _invalid(what)
    return v


def _drop_cycles(tasks: list[dict], ids: list[str]) -> None:
    """Drop each dependency that would close a loop (#2 on #3 and #3 on #2), taking the changes in round order, so
    the later change's edge goes; every other dependency stays and nothing is added."""
    kept: dict[str, list[str]] = {}

    def reaches(start: str, goal: str) -> bool:
        seen, todo = set(), [start]
        while todo:
            n = todo.pop()
            if n == goal:
                return True
            if n not in seen:
                seen.add(n)
                todo.extend(kept.get(n, ()))
        return False

    order = {tid: i for i, tid in enumerate(ids)}
    for t in sorted(tasks, key=lambda t: order[t["task_id"]]):
        kept[t["task_id"]] = deps = []
        for d in t["dependencies"]:
            if not reaches(d, t["task_id"]):  # an earlier-kept path from d back to this change would close a loop
                deps.append(d)
        t["dependencies"] = deps


def clean_plan(data: object, ids: list[str]) -> dict:
    """One plan per task id, exactly once; anything else is rejected whole. Dependencies that close a loop are
    dropped (the rest of the plan stays)."""
    data = data if isinstance(data, dict) else {}
    recs = _list(data.get("tasks"), "task plan")
    if len(recs) != len(ids) or any(not isinstance(r, dict) for r in recs) \
            or sorted(str(r.get("task_id")) for r in recs) != sorted(ids):
        raise _invalid("task plan")
    known, tasks = set(ids), []
    for r in recs:
        tid = r["task_id"]
        if not isinstance(tid, str):
            raise _invalid("task plan")
        action, acceptance = _say(r.get("action"), 1000, "task plan"), _say(r.get("acceptance"), 1000, "task plan")
        if not action or not acceptance or r.get("risk") not in RISKS:
            raise _invalid("task plan")
        deps: list[str] = []
        for d in _list(r.get("dependencies"), "task plan"):
            if not isinstance(d, str) or d not in known or d == tid:
                raise _invalid("task plan")
            if d not in deps:
                deps.append(d)
        tasks.append({"task_id": tid, "discipline": _say(r.get("discipline"), 60, "task plan"), "action": action,
                      "acceptance": acceptance, "dependencies": deps,
                      "clarification": _question(r.get("clarification"), 1000, "task plan"), "risk": r["risk"]})
    _drop_cycles(tasks, ids)
    qs = [_question(q, 500, "task plan") for q in _list(data.get("scope_questions"), "task plan")]
    return {"tasks": tasks, "scope_questions": [q for q in qs if q][:20]}


def clean_handover(data: object, refs: list[str], open_refs: list[str]) -> dict:
    """Every FAIL/REVIEW ref must appear in `risks`; refs outside the supplied checks are rejected."""
    data = data if isinstance(data, dict) else {}
    summary = _say(data.get("summary"), 2000, "handover")
    if not summary:
        raise _invalid("handover")
    risks: dict[str, str] = {}
    for r in _list(data.get("risks"), "handover"):
        if not isinstance(r, dict) or not isinstance(r.get("check_ref"), str) or r["check_ref"] not in refs:
            raise _invalid("handover")
        risks.setdefault(r["check_ref"], _say(r.get("action"), 1000, "handover"))
    if not set(open_refs) <= set(risks) or any(not risks[ref] for ref in open_refs):
        raise _invalid("handover")
    notes = [_say(h, 500, "handover") for h in _list(data.get("handover"), "handover")]
    return {"summary": summary, "risks": [{"check_ref": k, "action": v} for k, v in risks.items()],
            "handover": [n for n in notes if n][:20]}


def clean_quantities(raw: object, units: dict[str, str], max_items: int = 80) -> dict:
    """Keep candidates for known fields only: a field the model gave twice is dropped (conflict), values must be
    finite and not negative, counts ('ea') whole, source and reason given. Everything kept is a suggestion."""
    raw = raw if isinstance(raw, dict) else {}
    rows = [r for r in raw.get("candidates") if isinstance(r, dict)] if isinstance(raw.get("candidates"), list) else []
    seen: dict[str, int] = {}
    for r in rows:
        if isinstance(r.get("field"), str):
            seen[r["field"]] = seen.get(r["field"], 0) + 1
    out = []
    for r in rows:
        key, val = r.get("field"), r.get("value")
        source, reason = _text(r.get("source"), 500), _text(r.get("reason"), 500)
        if (key not in units or seen.get(key, 0) > 1 or isinstance(val, bool) or not isinstance(val, (int, float))
                or not math.isfinite(val) or val < 0 or (units[key] == "ea" and val % 1)
                or not source or not reason):
            continue
        out.append({"field": key, "value": val, "source": source, "reason": reason})
        if len(out) >= max_items:
            break
    dropped = sorted(k for k, n in seen.items() if n > 1 and k in units)
    notes = _text(raw.get("notes"), 2000)
    if dropped:
        notes = (notes + " " if notes else "") + f"Given more than once, so left out: {', '.join(dropped)}."
    return {"candidates": out, "notes": notes}


def clean_feasibility(data: object, fits: list[int]) -> dict:
    """best_reference must be a fitting design (or 0 when none fits); every text is trimmed and never says
    'compliant'. The engine's statuses and ranking are never changed by this."""
    data = data if isinstance(data, dict) else {}
    summary = _say(data.get("summary"), 3000, "explanation")
    if not summary:
        raise _invalid("explanation")
    best = data.get("best_reference")
    if isinstance(best, bool) or not isinstance(best, int) or (best != 0 and best not in fits) or (best == 0 and fits):
        raise _invalid("explanation")

    def items(key: str) -> list[str]:
        out = [_say(x, 500, "explanation") for x in _list(data.get(key), "explanation")]
        return [x for x in out if x][:10]

    return {"summary": summary, "best_reference": best, "trade_offs": items("trade_offs"),
            "missing_evidence": items("missing_evidence"), "next_steps": items("next_steps")}
