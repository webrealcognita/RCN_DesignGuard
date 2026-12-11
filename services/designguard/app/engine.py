"""Assessment engine: resolve evidence -> check applicability -> evaluate rules -> findings.

Status meanings (core invariant - do not weaken):
  FAIL    validated rule breached by consistent evidence (confirmed breach)
  REVIEW  draft / unvalidated rule appears breached -> professional assessment required
  VERIFY  evidence missing, undetectable or conflicting -> never treated as compliant
  PASS    evidence meets the rule (indicative only when the rule is a draft)
A stale validated rule (source superseded, or not re-verified in time) is evaluated as a draft, with the reason.
A rule whose limit depends on a project value (`value_by`) is VERIFY while that value is unknown.
A min/max rule with `on_pass: "VERIFY"` is never PASS (met or not, a person must confirm). One with `on_breach: "VERIFY"` uses its limit as a safe bound: met -> PASS (with `pass_note`), not met ->
VERIFY with `verify_action` (never REVIEW/FAIL), because the real requirement depends on data the job lacks.
The engine never declares a design "compliant".
"""
import re
from collections import Counter
from datetime import datetime

from . import value_table
from .exprs import MissingInput, eval_expr
from .measures import DERIVED, MEASURES, label, unit
from .rule_fields import matches, pick
from .rules import guide_libraries, load_for_project

TOL = 0.005
NUMERIC = ("min", "max", "min_expr", "max_expr")
STATUS_ORDER = {"FAIL": 0, "REVIEW": 1, "VERIFY": 2, "PASS": 3}
SEVERITY_ORDER = {"high": 0, "medium": 1, "low": 2}


def fmt(v, u=""):
    if v is None:
        return "Not found"
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    if u == "%":
        return f"{s}%"
    return f"{s} {u}".strip()


def loc(e: dict) -> str:
    if e.get("source") == "Manual input":
        return "Manual input"
    s = e.get("source", "")
    if e.get("page") and not s.lower().endswith(".dxf"):
        s += f" p.{e['page']}"
    if e.get("point"):
        s += f" (x={e['point'][0]:.1f}, y={e['point'][1]:.1f})"
    return s


# ---------------------------------------------------------------- evidence resolution
UNCONFIRMED = {  # evidence kind -> why it cannot pass or fail a check alone
    "ocr": ("an OCR reading", "OCR can misread figures"),
    "pdf_geometry": ("a measurement of PDF linework", "a measurement of the linework depends on the scale stated on "
                                                      "the sheet"),
}


def _unconfirmed(evidence: list[dict]) -> list[str]:
    """The kinds of indicative evidence a drawing value rests on, or [] when any of it is the drawing's own text
    or exact geometry (which confirms the value)."""
    kinds = [next((k for k in UNCONFIRMED if e.get(k)), None) for e in evidence]
    return [] if not kinds or None in kinds else sorted(set(kinds))


def resolve(project: dict) -> dict:
    files, manual = project.get("files", []), project.get("manual", {})
    out = {}
    for key, m in MEASURES.items():
        ev = [{**e, "source": f["name"]} for f in files for e in f.get("measures", {}).get(key, [])]
        vals = [e["value"] for e in ev]
        agg = m.get("aggregate", "conflict")
        dv, conflict, used = None, False, ev
        if vals:
            if agg in ("min", "max"):
                dv = min(vals) if agg == "min" else max(vals)
                used = [e for e in ev if abs(e["value"] - dv) < TOL]
            elif max(vals) - min(vals) <= TOL:
                dv = vals[0]
            else:
                conflict = True
        mv = manual.get(key)
        r = {"key": key, "label": m["label"], "unit": m["unit"], "drawing_value": dv,
             "drawing_values": ev, "manual_value": mv, "conflict": conflict, "derived": False}
        if mv is not None:
            r.update(value=mv, source="manual",
                     evidence=[{"source": "Manual input", "text": f"{fmt(mv, m['unit'])} entered by drafter"}] + used)
            r["discrepancy"] = bool(vals) and (conflict or abs(dv - mv) > TOL)
        elif dv is not None:   # resting only on OCR / PDF linework -> `unconfirmed`: checks on it are VERIFY
            r.update(value=dv, source="drawing", evidence=used, unconfirmed=_unconfirmed(used))
        else:
            r.update(value=None, source=None, evidence=ev, reason="conflict" if conflict else "missing")
        out[key] = r

    for key, d in DERIVED.items():
        ins = [out[i] for i in d["inputs"]]
        r = {"key": key, "label": d["label"], "unit": d["unit"], "derived": True, "inputs": list(d["inputs"])}
        if all(i["value"] is not None for i in ins) and ins[1]["value"]:
            r.update(value=d["fn"](*[i["value"] for i in ins]), source="derived",
                     evidence=[e for i in ins for e in i.get("evidence", [])],
                     unconfirmed=sorted({k for i in ins for k in i.get("unconfirmed") or []}))
        else:
            bad = [i for i in ins if i["value"] is None]
            r.update(value=None, source=None, evidence=[], missing_inputs=[i["label"] for i in bad],
                     reason="conflict" if any(i.get("reason") == "conflict" for i in bad) else "missing")
        out[key] = r
    return out


# ---------------------------------------------------------------- applicability
UNKNOWN_STILL_APPLIES = ("building_class", "building_type")  # an empty value never removes a check


def applies(rule: dict, p: dict) -> bool:
    for k, allowed in (rule.get("applies_when") or {}).items():
        allowed = [str(a).upper() for a in allowed]
        if k == "overlays_any":
            if not {o.upper() for o in p.get("overlays", [])} & set(allowed):
                return False
            continue
        val = str(p.get(k) or "")
        if k in UNKNOWN_STILL_APPLIES and not val.strip():
            continue
        if not any(matches(val, a) for a in allowed):
            return False
    return True


# ---------------------------------------------------------------- rule evaluation
def _base(rule):
    return {k: rule.get(k) for k in ("id", "title", "layer", "library", "library_status", "clause",
                                     "severity", "validated", "measure", "type")} | {
        "rule_id": rule["id"], "severity": rule.get("severity", "medium")}


def _verify_missing(rule, m, base):
    lbl, clause = m["label"], rule.get("clause", "the requirement")
    if m.get("reason") == "conflict":
        vals = "; ".join(f"{fmt(e['value'], m['unit'])} ({loc(e)})" for e in m.get("drawing_values", []))
        expl = (f"The documentation states conflicting values for {lbl.lower()}"
                f"{': ' + vals if vals else ''}. Compliance with {clause} cannot be determined "
                f"until the conflict is resolved.")
        fix = f"Resolve the conflicting {lbl.lower()} values (see the conflict item), then re-run the assessment."
    elif m.get("derived"):
        expl = (f"{lbl} could not be calculated because {', '.join(m.get('missing_inputs') or ['inputs'])} "
                f"{'is' if len(m.get('missing_inputs') or []) == 1 else 'are'} missing or conflicting. "
                f"Compliance with {clause} cannot be confirmed.")
        fix = f"Show {' and '.join(m.get('missing_inputs') or [])} on the drawings or enter verified measurements."
    else:
        expl = (f"No dimensioned {lbl.lower()} was found in the uploaded documentation and no verified "
                f"measurement was entered. Compliance with {clause} cannot be confirmed.")
        fix = rule.get("verify_action") or (f"Dimension the {lbl.lower()} on the drawings or enter a verified "
                                            f"measurement, then re-run the assessment.")
    return base | {"status": "VERIFY", "actual": "Conflicting" if m.get("reason") == "conflict" else "Not found",
                   "evidence": m.get("evidence", []), "explanation": expl, "corrective_action": fix}


def _key_label(key: str) -> str:
    return key.replace("_", " ")


def _resolve_value_by(rule: dict, p: dict, M: dict) -> tuple[dict, dict | None]:
    """(rule with its limit for this project, None) or (rule, VERIFY finding) when the project value is unknown."""
    key, values = rule["value_by"]["key"], rule["value_by"]["values"]
    val = str(p.get(key) or "").strip()
    limit = pick(values, val) if val else None
    if limit is not None:
        return {**rule, "value": limit, "value_note": f"limit for {_key_label(key)} {val}"}, None
    k = _key_label(key)
    m = M.get(rule.get("measure")) or {}
    if val:
        expl = (f"The limit depends on the {k}; no limit is configured for {k} {val}. Check the {k} in the job "
                f"details, or ask a reviewer to add a value for it. Compliance with {rule.get('clause')} cannot be confirmed.")
        fix = f"Set the {k} correctly in the job details, or have a reviewer add a limit for {k} {val}."
    else:
        expl = (f"The limit depends on the {k}; set the {k} in the job details. "
                f"Compliance with {rule.get('clause')} cannot be confirmed.")
        fix = f"Set the {k} in the job details, then re-run the assessment."
    return rule, _base(rule) | {
        "status": "VERIFY", "requirement": f"{'min.' if rule['type'] == 'min' else 'max.'} depends on the {k}",
        "actual": fmt(m.get("value"), m.get("unit", "")), "evidence": m.get("evidence", []),
        "explanation": expl, "corrective_action": fix}


def _resolve_value_table(rule: dict, M: dict) -> tuple[dict, dict | None]:
    """(rule with its limit from the table row the drawing values fall in, None), or (rule, VERIFY finding) when a
    value the table needs is missing or no row covers the values."""
    base, word, table = _base(rule), "min." if rule["type"] == "min" else "max.", rule["value_table"]
    vals = {k: m["value"] for k, m in M.items() if m.get("value") is not None}

    def missing(k: str):
        m = M.get(k)
        if m is None:
            return rule, base | {"status": "VERIFY", "requirement": "-", "actual": "-", "evidence": [],
                                 "explanation": f"Rule configuration error: unknown measure '{k}' in the limit table.",
                                 "corrective_action": "Fix the rule library entry."}
        f = _verify_missing(rule, m, base)
        return rule, f | {"requirement": f"{word} depends on the {m['label'].lower()}",
                          "explanation": f"The limit depends on the {m['label'].lower()}. {f['explanation']}"}

    keys = list(dict.fromkeys(k for r in table["rows"] for k in r["when"]))
    for k in keys:
        if k not in vals:
            return missing(k)
    row = value_table.find_row(table, vals)
    if row is None:
        shown = ", ".join(f"{M[k]['label'].lower()} {fmt(M[k]['value'], M[k]['unit'])}" for k in keys)
        m = M.get(rule.get("measure")) or {}
        return rule, base | {
            "status": "VERIFY", "requirement": f"{word} not set for these values", "evidence": m.get("evidence", []),
            "actual": fmt(m.get("value"), m.get("unit", "")),
            "explanation": (f"No row of the table in {rule.get('clause')} covers {shown}. The requirement may not apply "
                            f"to this lot, or a reviewer needs to set it. Compliance cannot be confirmed."),
            "corrective_action": "Check the values against the clause, or have a reviewer confirm the requirement."}
    try:
        lim = value_table.limit(row, vals)
    except MissingInput as e:
        return missing(e.name)
    note = f"table row: {value_table.row_text(row)}"
    if isinstance(row["value"], str):
        note += f", {value_table.value_text(row, rule['measure'])}"
    out = {**rule, "value": round(lim, 3), "value_note": note}
    if row.get("on_breach"):
        out |= {"on_breach": row["on_breach"], "firm_value": row.get("firm")}
    return out, None


def evaluate_rule(rule: dict, M: dict, texts: dict, project: dict | None = None) -> dict:
    reason = rule.get("stale_reason") if rule.get("stale") else None
    if reason:
        rule = {**rule, "validated": False}
    f = None
    if rule.get("value_table") and rule.get("type") in ("min", "max"):
        rule, f = _resolve_value_table(rule, M)
    elif rule.get("value_by") and rule.get("type") in ("min", "max"):
        rule, f = _resolve_value_by(rule, project or {}, M)
    f = f or _evaluate(rule, M, texts, reason)
    if reason:
        f |= {"stale": True, "stale_reason": reason}
        if f["status"] == "VERIFY":
            f["explanation"] += f" This rule is treated as a draft until re-verified: {reason}"
    return f


def _evaluate(rule: dict, M: dict, texts: dict, stale_reason: str | None = None) -> dict:
    base = _base(rule)
    t = rule.get("type")
    if not t:
        return base | {"status": "VERIFY", "requirement": "-", "actual": "-", "evidence": [],
                       "explanation": "Rule configuration error: the rule has no type.",
                       "corrective_action": "Fix the rule library entry."}
    clause = rule.get("clause", "the requirement")
    draft_note = (" This rule is a DRAFT that has not yet been validated by a qualified reviewer, so this is a "
                  "potential issue for professional assessment, not a confirmed breach.")
    draft_pass = " (Draft rule - result is indicative only.)"
    if stale_reason:
        draft_note = (f" This rule is treated as a draft until re-verified ({stale_reason.rstrip('.')}), so this is "
                      f"a potential issue for professional assessment, not a confirmed breach.")
        draft_pass = f" (Rule treated as a draft until re-verified: {stale_reason.rstrip('.')}. Result is indicative only.)"

    if t in NUMERIC:
        m = M.get(rule["measure"])
        if m is None:
            return base | {"status": "VERIFY", "requirement": "-", "actual": "-", "evidence": [],
                           "explanation": f"Rule configuration error: unknown measure '{rule['measure']}'.",
                           "corrective_action": "Fix the rule library entry."}
        u = m["unit"]
        is_min = t.startswith("min")
        limit_note = ""
        if t in ("min", "max"):
            if not isinstance(rule.get("value"), (int, float)):
                return base | {"status": "VERIFY", "requirement": "-", "actual": "-", "evidence": [],
                               "explanation": "Rule configuration error: the rule has no limit value.",
                               "corrective_action": "Fix the rule library entry."}
            limit = float(rule["value"])
            if rule.get("value_note"):
                limit_note = f" ({rule['value_note']})"
        else:
            try:
                limit = eval_expr(rule["expr"], {k: v["value"] for k, v in M.items()})
            except MissingInput as e:
                base["requirement"] = rule.get("expr_label", rule["expr"])
                return _verify_missing(rule, M[e.name], base) if e.name in M else base | {
                    "status": "VERIFY", "actual": "-", "evidence": [],
                    "explanation": f"The limit depends on '{e.name}', which is not available.",
                    "corrective_action": "Provide the missing input."}
            limit_note = f" (calculated: {rule.get('expr_label', rule['expr'])})"
        base["requirement"] = ("min. " if is_min else "max. ") + fmt(limit, u)
        if m["value"] is None:
            return _verify_missing(rule, m, base)

        actual, tol = m["value"], float(rule.get("tolerance", 0))
        ok = actual >= limit - tol - 1e-9 if is_min else actual <= limit + tol + 1e-9
        src = {"manual": " (drafter-entered measurement)", "derived": " (calculated from drawing values)"}.get(
            m["source"], "")
        base |= {"actual": fmt(actual, u), "evidence": m.get("evidence", [])}
        if m.get("unconfirmed"):   # OCR / PDF linework: indicative, never passes or fails a check alone
            kinds = m["unconfirmed"]
            what = " and ".join(UNCONFIRMED[k][0] for k in kinds)
            why = "; ".join(UNCONFIRMED[k][1] for k in kinds)
            expl = (f"The {m['label'].lower()} of {fmt(actual, u)} {'is calculated from' if m.get('derived') else 'is'} "
                    f"{what} of the drawing, which {'meets' if ok else 'does not meet'} the {base['requirement']} "
                    f"required by {clause}{limit_note}. {why[0].upper() + why[1:]}, so compliance with {clause} "
                    f"cannot be confirmed from it.")
            return base | {"status": "VERIFY", "explanation": expl, "corrective_action": (
                f"Check the {m['label'].lower()} on the drawing and enter it as a manual measurement, then re-run "
                f"the assessment.")}
        if ok:
            expl = f"The design shows {m['label'].lower()} of {fmt(actual, u)}{src}, meeting the {base['requirement']} required by {clause}{limit_note}."
            if rule.get("pass_note"):
                expl += " " + rule["pass_note"]
            if rule.get("on_pass") == "VERIFY":   # meeting the limit is not enough: a rule input is not recorded
                expl += f" Compliance with {clause} cannot be confirmed from the drawings. {rule.get('explanation', '')}"
                return base | {"status": "VERIFY", "explanation": expl.rstrip(), "corrective_action": rule.get(
                    "verify_action", "Confirm the information the requirement depends on, then re-run the assessment.")}
            if not rule["validated"]:
                expl += draft_pass
            return base | {"status": "PASS", "explanation": expl, "corrective_action": ""}
        firm = rule.get("firm_value")
        if rule.get("on_breach") == "VERIFY" and firm is not None and (
                actual < firm - tol - 1e-9 if is_min else actual > firm + tol + 1e-9):
            # past the figure that holds whatever the exceptions: a breach of that figure, not a VERIFY
            limit, rule = float(firm), {**rule, "on_breach": None}
            base["requirement"] = ("min. " if is_min else "max. ") + fmt(limit, u)
            limit_note = " (the figure that applies whatever the exceptions)"
        if rule.get("on_breach") == "VERIFY":   # the limit is a safe bound; short of it, the requirement needs data we lack
            expl = (f"The design shows {m['label'].lower()} of {fmt(actual, u)}{src}, "
                    f"{'below' if is_min else 'above'} {fmt(limit, u)}. Compliance with {clause} cannot be "
                    f"confirmed from the drawings. {rule.get('explanation', '')}").rstrip()
            return base | {"status": "VERIFY", "explanation": expl, "corrective_action": rule.get(
                "verify_action", "Confirm the information the requirement depends on, then re-run the assessment.")}
        diff_u = "percentage points" if u == "%" else u
        expl = (f"The design shows {m['label'].lower()} of {fmt(actual, u)}{src}, which is "
                f"{fmt(abs(actual - limit), diff_u)} {'below the minimum' if is_min else 'above the maximum'} "
                f"of {fmt(limit, u)} required by {clause}{limit_note}.")
        if rule.get("explanation"):
            expl += " " + rule["explanation"]
        status = "FAIL" if rule["validated"] else "REVIEW"
        if status == "REVIEW":
            expl += draft_note
        return base | {"status": status, "explanation": expl,
                       "corrective_action": rule.get("corrective_action", "Amend the design to meet the requirement.")}

    if t == "required":
        m = M.get(rule["measure"])
        base["requirement"] = f"{label(rule['measure'])} documented"
        if m and m["value"] is not None:
            return base | {"status": "PASS", "actual": fmt(m["value"], m["unit"]), "evidence": m["evidence"],
                           "explanation": f"{m['label']} is documented ({fmt(m['value'], m['unit'])}"
                                          f"{', indicative only: check the figure' if m.get('unconfirmed') else ''}).",
                           "corrective_action": ""}
        return _verify_missing(rule, m or {"label": rule["measure"], "unit": ""}, base)

    if t == "text_present":
        base["requirement"] = rule.get("requirement", "Shown on drawings")
        hits = []
        for fname, pages in texts.items():
            for i, txt in enumerate(pages, start=1):
                mt = next((re.search(p, txt, re.I) for p in rule["patterns"] if re.search(p, txt, re.I)), None)
                if mt:
                    hits.append({"source": fname, "page": i, "text": mt.group(0)})
        if hits:
            return base | {"status": "PASS", "actual": f"Detected: \"{hits[0]['text']}\"", "evidence": hits[:3],
                           "explanation": f"{rule['title']} - detected in {loc(hits[0])}.", "corrective_action": ""}
        return base | {"status": "VERIFY", "actual": "Not detected", "evidence": [],
                       "explanation": (f"{rule['title']}: not detected in the extracted drawing text. It may be "
                                       f"missing, or shown only graphically (symbols are not yet machine-readable). "
                                       f"Required by {clause}."),
                       "corrective_action": rule.get("corrective_action", "Confirm the item is shown; add it if missing.")}

    return base | {"status": "VERIFY", "requirement": "-", "actual": "-", "evidence": [],
                   "explanation": f"Unsupported rule type '{t}'.", "corrective_action": "Fix the rule library entry."}


def conflict_finding(m: dict) -> dict:
    u, lbl = m["unit"], m["label"]
    vals = "; ".join(f"{fmt(e['value'], u)} ({loc(e)})" for e in m["drawing_values"])
    mv = m.get("manual_value")
    if not m["conflict"] and mv is not None:
        title = f"Drawing vs entered value mismatch - {lbl.lower()}"
        expl = (f"The drawings show {lbl.lower()} as {vals}, but the drafter entered {fmt(mv, u)}. The assessment "
                f"used the entered value; the drawing annotation must be corrected or the measurement re-checked.")
    else:
        title = f"Conflicting drawing information - {lbl.lower()}"
        expl = f"{lbl} is stated inconsistently across the documentation: {vals}."
        expl += (f" The drafter-entered value of {fmt(mv, u)} was used for assessment." if mv is not None
                 else " Rules that depend on this value cannot be assessed until it is resolved.")
    return {"rule_id": "SYS-CONFLICT", "id": "SYS-CONFLICT", "title": title, "layer": "system",
            "library": "Documentation consistency", "library_status": "system", "clause": "Documentation consistency check",
            "severity": "high", "validated": True, "measure": m["key"], "type": "conflict", "status": "VERIFY",
            "requirement": "One consistent value", "actual": vals, "evidence": m["drawing_values"],
            "explanation": expl,
            "corrective_action": f"Coordinate all sheets so the {lbl.lower()} is stated consistently, confirm the "
                                 f"correct value and re-issue the affected drawings."}


def assess(project: dict, texts: dict) -> dict:
    M = resolve(project)
    rules = load_for_project(project)
    findings, not_applicable = [], []
    for rule in rules:
        if applies(rule, project):
            findings.append(evaluate_rule(rule, M, texts, project))
        else:
            not_applicable.append({"rule_id": rule["id"], "title": rule["title"], "layer": rule.get("layer")})
    for m in M.values():
        if not m["derived"] and (m.get("conflict") or m.get("discrepancy")):
            findings.append(conflict_finding(m))

    findings.sort(key=lambda f: (STATUS_ORDER[f["status"]], SEVERITY_ORDER.get(f.get("severity"), 1)))
    for i, f in enumerate(findings, start=1):
        f["fid"] = f"F-{i:03d}"
        f["location"] = "; ".join(dict.fromkeys(loc(e) for e in f.get("evidence", []) if loc(e))) or "Not located"

    c = Counter(f["status"] for f in findings)
    if c["FAIL"]:
        outcome = ("ACTION_REQUIRED", "Action required - breaches of validated rules found. Do not issue.")
    elif c["REVIEW"] or c["VERIFY"]:
        outcome = ("REVIEW_REQUIRED", "Review required - potential issues and unverified items need "
                                      "professional assessment before issue.")
    else:
        outcome = ("NO_BREACHES", "No breaches found against the configured rules. "
                                  "This is not a certification of compliance.")
    applied = [r for r in rules if applies(r, project)]
    return {
        "assessed_at": datetime.now().isoformat(timespec="seconds"),
        "outcome": outcome[0], "outcome_text": outcome[1],
        "summary": {s: c.get(s, 0) for s in STATUS_ORDER},
        "rules_applied": len(applied),
        "rules_validated": sum(1 for r in applied if r["validated"] and not r.get("stale")),
        "rules_draft": sum(1 for r in applied if not r["validated"] or r.get("stale")),
        "not_applicable": not_applicable,
        "guides": guide_libraries(project),
        "findings": findings,
        "measures": {k: {kk: v.get(kk) for kk in ("label", "unit", "value", "source", "reason", "conflict",
                                                     "discrepancy", "derived")} for k, v in M.items()},
    }
