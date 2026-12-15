"""Limits for a lot before any drawing exists (Land-to-Home): the applicable rules' setback, height, storeys,
coverage and permeability limits, resolved the way an assessment resolves them.

Per measure the most restrictive resolved limit wins (a validated rule before a draft one at the same value). A
rule whose limit depends on something the lot does not yet say (zone, a table row) is listed as unresolved with
the reason; the caller treats that measure as needing a person (VERIFY). A stale rule counts as a draft."""
from . import engine, rules

MEASURES = ("front_setback_m", "side_setback_m", "rear_setback_m", "building_height_m", "storeys",
            "site_coverage_pct", "permeable_pct")


def _project(ctx: dict) -> dict:
    manual = {k: v for k, v in (("site_area_m2", ctx.get("site_area_m2")), ("frontage_m", ctx.get("frontage_m")))
              if v is not None}
    return {"state": ctx["state"], "council": ctx.get("council") or "", "estate": ctx.get("estate") or "",
            "client": ctx.get("client") or "", "zone": ctx.get("zone") or "",
            "density_code": ctx.get("density_code") or "", "overlays": list(ctx.get("overlays") or []),
            "building_type": ctx.get("building_type") or "", "building_class": ctx.get("building_class") or "",
            "files": [], "manual": manual}


def limits_for(ctx: dict) -> dict:
    p = _project(ctx)
    M = engine.resolve(p)
    best: dict[str, dict] = {}
    unresolved: list[dict] = []
    considered = 0
    for rule in rules.load_for_project(p):
        if rule.get("measure") not in MEASURES or rule.get("type") not in ("min", "max") or not engine.applies(rule, p):
            continue
        considered += 1
        validated = bool(rule.get("validated")) and not rule.get("stale")
        if rule.get("value_table"):
            resolved, f = engine._resolve_value_table(rule, M)
        elif rule.get("value_by"):
            resolved, f = engine._resolve_value_by(rule, p, M)
        else:
            resolved, f = rule, None
        if f is not None or not isinstance(resolved.get("value"), (int, float)):
            unresolved.append({"measure": rule["measure"], "rule_id": rule["id"], "clause": rule.get("clause"),
                               "title": rule.get("title"), "validated": validated,
                               "reason": (f or {}).get("explanation") or "The rule has no numeric limit."})
            continue
        item = {"measure": rule["measure"], "type": rule["type"], "value": float(resolved["value"]),
                "rule_id": rule["id"], "title": rule.get("title"), "clause": rule.get("clause"),
                "library": rule.get("library"), "layer": rule.get("layer"), "validated": validated,
                "stale": bool(rule.get("stale")), "on_breach": resolved.get("on_breach") or rule.get("on_breach"),
                "value_note": resolved.get("value_note")}
        cur = best.get(rule["measure"])
        if cur is None or _stricter(item, cur):
            best[rule["measure"]] = item
    return {"limits": best, "unresolved": unresolved, "rules_considered": considered}


def _stricter(a: dict, b: dict) -> bool:
    if a["value"] != b["value"]:
        return a["value"] > b["value"] if a["type"] == "min" else a["value"] < b["value"]
    return a["validated"] and not b["validated"]
