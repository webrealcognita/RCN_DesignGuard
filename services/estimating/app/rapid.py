"""Rapid concept estimate: elemental cost of design scenarios, ported from the RCN Estimate AI v2 pilot (rapid.js).

Concept screening only: no procurement or production approval, and nothing moves into a measured estimate
automatically. Rates are installed material + labour ex tax for mutually exclusive scopes. Low/high are sensitivity
bands, not calibrated confidence intervals.
"""
import csv
import io
import math

from .measured import jround, valid

# key, label, unit, training value (fictional)
VARIABLES: list[tuple[str, str, str, float]] = [
    ("ground", "Ground floor living (excludes garage/porch)", "m²", 150), ("upper", "Upper floor living", "m²", 0),
    ("garage", "Garage area", "m²", 36), ("porch", "Covered porch/alfresco", "m²", 12),
    ("groundPerim", "Ground enclosed perimeter", "m", 58), ("upperPerim", "Upper enclosed perimeter", "m", 0),
    ("groundHeight", "Ground external wall height", "m", 2.7), ("upperHeight", "Upper external wall height", "m", 2.7),
    ("openings", "Total external opening area", "m²", 25),
    ("frontGross", "Front facade gross wall area (all levels)", "m²", 32),
    ("frontOpen", "Front facade openings area", "m²", 8), ("frontClad", "Front net cladding/render share", "%", 25),
    ("otherClad", "Other net cladding/render share", "%", 10), ("roofOverhang", "Extra horizontal roof projection", "m²", 18),
    ("pitch", "Roof pitch", "°", 22.5), ("roofComplex", "Roof complexity multiplier", "×", 1.05),
    ("corners", "Extra external corners beyond 4 per level", "ea", 4), ("baths", "Bathrooms / ensuites", "ea", 2),
    ("powder", "Separate powder rooms", "ea", 0), ("kitchens", "Kitchens", "ea", 1), ("laundries", "Laundries", "ea", 1),
    ("stairs", "Stair flights", "ea", 0), ("glazing", "Glazing upgrade premium", "%", 0),
    ("finish", "Internal specification multiplier", "×", 1),
    ("facadeFeatures", "Facade features allowance (ex tax)", "AUD", 2500),
    ("siteExtra", "Additional site allowance (ex tax)", "AUD", 10000),
    ("otherAllowance", "Other scope allowance (ex tax)", "AUD", 0),
]
VARIABLE_KEYS = [v[0] for v in VARIABLES]

# key, label, unit, training rate (fictional, installed ex tax)
ELEMENTS: list[tuple[str, str, str, float]] = [
    ("prelim", "Preliminaries / supervision", "ea", 18000), ("site", "Standard siteworks & connections", "ea", 12000),
    ("foundation", "Ground foundation/slab (no porch)", "m²", 210), ("upper", "Suspended upper floor structure", "m²", 280),
    ("porch", "Covered outdoor floor / structure excl roof", "m²", 180),
    ("frame", "External wall structure only", "m²", 105),
    ("partitions", "Internal partitions / internal linings", "m² living", 135),
    ("roofFrame", "Roof structure", "m² roof", 75), ("roofCover", "Roof covering and rainwater", "m² roof", 78),
    ("brick", "Brick veneer installed", "m² net", 145), ("clad", "Alternative cladding/render system installed", "m² net", 195),
    ("windows", "External glazing/doors installed", "m² opening", 650), ("corners", "Extra wall junction premium", "ea", 450),
    ("internal", "Ceilings, insulation, paint, internal doors & finishes excl wet rooms", "m² living", 220),
    ("garage", "Garage fitout incl door; excludes foundation, frame and roof", "m²", 220),
    ("kitchen", "Kitchen package incl cabinetry, appliances, finish premium", "ea", 17500),
    ("bath", "Bathroom incl fixtures, tiling, waterproofing, finish premium", "ea", 9500),
    ("powder", "Powder room package", "ea", 3800), ("laundry", "Laundry package", "ea", 3500),
    ("services", "House-wide plumbing/electrical/HVAC excl fixture packages", "m² living", 145),
    ("stairs", "Stair package", "ea", 7800), ("external", "Standard external works", "ea", 6500),
]
ELEMENT_KEYS = [e[0] for e in ELEMENTS]
ALLOWANCES = [("facadeFeatures", "Facade features"), ("siteExtra", "Additional site allowance"),
              ("otherAllowance", "Other scope allowance")]
SETTINGS = ("margin", "tax", "overhead", "contingency", "low", "high", "rateFactor")
MAX_SCENARIOS = 12
SCOPE = "Building only; excludes land, finance, marketing, developer charges and abnormal site costs unless entered."


def make(training: bool = False, *, client: str = "", region: str = "") -> dict:
    """A new concept project. `training` = the pilot's three fictional facade scenarios and synthetic rate card."""
    values = {k: (v if training else None) for k, _l, _u, v in VARIABLES}
    rates = {k: (v if training else None) for k, _l, _u, v in ELEMENTS}
    scenarios = [{"name": "Base facade", "values": values}]
    if training:
        scenarios += [
            {"name": "Contemporary facade", "values": {**values, "frontClad": 85, "facadeFeatures": 6500}},
            {"name": "Premium facade", "values": {**values, "frontClad": 65, "facadeFeatures": 12000, "glazing": 20,
                                                  "roofComplex": 1.15}},
        ]
    return {"version": 2, "demo": training, "client": client, "region": region, "currency": "AUD",
            "rateSource": "Training rates (fictional), illustration only" if training else "", "rateDate": "",
            "basis": "Illustrative", "scope": SCOPE, "margin": 20, "tax": 10, "overhead": 4, "contingency": 5,
            "low": 15, "high": 25, "target": 420000 if training else None, "market": None, "marketSource": "",
            "rateFactor": 1, "rates": rates, "scenarios": scenarios, "references": []}


def calc(p: dict, s: dict) -> dict:
    """One scenario: {issues} when inputs are missing or inconsistent, else the elemental rows and totals."""
    v = s.get("values") or {}
    issues: list[str] = []
    for k, label, unit, _d in VARIABLES:
        if not valid(v.get(k)):
            issues.append("Missing/invalid " + label)
        elif unit == "ea" and v[k] % 1:
            issues.append("Whole count required: " + label)
    for k, label, _u, _d in ELEMENTS:
        if not valid((p.get("rates") or {}).get(k)):
            issues.append("Missing/invalid rate: " + label)
    for k in SETTINGS:
        if not valid(p.get(k)):
            issues.append("Invalid " + k)
    if (valid(p.get("margin")) and p["margin"] >= 100) or (valid(p.get("low")) and p["low"] > 100) \
            or (valid(p.get("rateFactor")) and p["rateFactor"] <= 0):
        issues.append("Invalid margin, low band or rate factor.")
    if p.get("target") is not None and (not valid(p["target"]) or p["target"] == 0):
        issues.append("Target must be positive or blank.")
    if p.get("market") is not None and (not valid(p["market"]) or p["market"] == 0):
        issues.append("Market price must be positive or blank.")
    if issues:
        return {"issues": issues}

    living, footprint = v["ground"] + v["upper"], v["ground"] + v["garage"]
    area = footprint + v["upper"] + v["porch"]
    gross = v["groundPerim"] * v["groundHeight"] + v["upperPerim"] * v["upperHeight"]
    net = gross - v["openings"]
    front = v["frontGross"] - v["frontOpen"]
    other = net - front
    if v["ground"] <= 0 or v["groundPerim"] <= 0 or v["groundHeight"] <= 0 or v["groundPerim"] ** 2 < 16 * footprint - 1e-7:
        issues.append("Ground footprint and perimeter are inconsistent (check area boundaries).")
    if v["upper"] > 0 and (v["upperPerim"] <= 0 or v["upperHeight"] <= 0 or v["stairs"] < 1
                           or v["upperPerim"] ** 2 < 16 * v["upper"] - 1e-7):
        issues.append("Upper floor needs plausible perimeter, height and stairs.")
    if v["upper"] == 0 and (v["upperPerim"] != 0 or v["stairs"] != 0):
        issues.append("Single storey must have zero upper perimeter and stairs.")
    if v["upper"] > footprint:
        issues.append("Upper overhang / cantilever not supported by this model.")
    if (v["frontGross"] > gross or v["frontOpen"] > v["frontGross"] or v["frontOpen"] > v["openings"] or other < 0
            or v["openings"] > gross or v["openings"] - v["frontOpen"] > gross - v["frontGross"]):
        issues.append("Facade and opening areas do not reconcile.")
    if v["frontClad"] > 100 or v["otherClad"] > 100 or v["pitch"] >= 60 or v["roofComplex"] < 1 or v["finish"] <= 0:
        issues.append("Invalid finish, roof or facade factors.")
    if v["kitchens"] < 1 or v["baths"] < 1:
        issues.append("At least one kitchen and bathroom needed.")
    if issues:
        return {"issues": issues}

    roof = (footprint + v["porch"] + v["roofOverhang"]) / math.cos(v["pitch"] * math.pi / 180)
    clad = front * v["frontClad"] / 100 + other * v["otherClad"] / 100
    q = {"prelim": 1, "site": 1, "foundation": footprint, "upper": v["upper"], "porch": v["porch"], "frame": gross,
         "partitions": living, "roofFrame": roof, "roofCover": roof, "brick": net - clad, "clad": clad,
         "windows": v["openings"], "corners": v["corners"], "internal": living, "garage": v["garage"],
         "kitchen": v["kitchens"], "bath": v["baths"], "powder": v["powder"], "laundry": v["laundries"],
         "services": living, "stairs": v["stairs"], "external": 1}
    rows = []
    for key, label, unit, _d in ELEMENTS:
        factor = (v["roofComplex"] if key in ("roofFrame", "roofCover") else 1 + v["glazing"] / 100 if key == "windows"
                  else v["finish"] if key in ("internal", "kitchen", "bath", "powder", "laundry") else 1)
        rate = p["rates"][key]
        rows.append({"key": key, "label": label, "unit": unit, "qty": jround(q[key]), "rate": rate,
                     "factor": jround(factor * p["rateFactor"]), "cost": jround(q[key] * rate * factor * p["rateFactor"])})
    for key, label in ALLOWANCES:
        rows.append({"key": key, "label": label, "unit": "allowance", "qty": 1, "rate": v[key], "factor": 1,
                     "cost": jround(v[key])})
    direct = jround(sum(r["cost"] for r in rows))
    overhead = jround(direct * p["overhead"] / 100)
    contingency = jround((direct + overhead) * p["contingency"] / 100)
    cost = jround(direct + overhead + contingency)
    sell_ex = jround(cost / (1 - p["margin"] / 100))
    sell = jround(sell_ex * (1 + p["tax"] / 100))
    target_ex = None if p.get("target") is None else p["target"] / (1 + p["tax"] / 100)
    max_cost = None if target_ex is None else jround(target_ex * (1 - p["margin"] / 100))
    flags = []
    if p.get("basis") != "Builder-approved" or not (p.get("rateSource") or "").strip() or not p.get("rateDate"):
        flags.append("Unvalidated / undated cost library; internal demonstration or screening only.")
    if not (p.get("scope") or "").strip():
        flags.append("Scope not documented.")
    if p.get("market") is not None and not (p.get("marketSource") or "").strip():
        flags.append("Market comparison not substantiated; check inclusions and tax basis.")
    if v["siteExtra"] == 0:
        flags.append("No abnormal site allowance entered; validate exclusions.")
    return {"issues": [], "flags": flags, "rows": rows, "area": area, "living": living, "roof": jround(roof),
            "net": jround(net), "front": jround(front), "direct": direct, "overhead": overhead,
            "contingency": contingency, "cost": cost, "sellEx": sell_ex, "sell": sell,
            "low": jround(sell * (1 - p["low"] / 100)), "high": jround(sell * (1 + p["high"] / 100)),
            "maxCost": max_cost, "targetMargin": None if target_ex is None else jround((1 - cost / target_ex) * 100),
            "gap": None if max_cost is None else jround(cost - max_cost),
            "priceGap": None if p.get("market") is None else jround(sell - p["market"]), "perM2": jround(cost / area)}


def compare(p: dict) -> list[dict]:
    return [{"name": s["name"], **calc(p, s)} for s in p["scenarios"]]


def reference(p: dict, r: dict) -> dict | None:
    """A past job's cost per m² for a cross-check: only the same client, region and currency, with a source, a date
    and a stated normalisation factor. None when it does not qualify."""
    if (not r or not (r.get("name") or "").strip() or not (r.get("source") or "").strip() or not r.get("date")
            or r.get("client") != p.get("client") or r.get("region") != p.get("region")
            or r.get("currency") != p.get("currency")
            or not all(valid(r.get(k)) and r[k] for k in ("area", "cost", "factor"))):
        return None
    return {"name": r["name"], "date": r["date"], "source": r["source"],
            "normalised": jround(r["cost"] * r["factor"] / r["area"])}


def export_csv(p: dict) -> str:
    """Concept-only comparison: one block of elemental rows per scenario, then its totals."""
    out = io.StringIO()
    w = csv.writer(out, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    w.writerow(["CONCEPT ESTIMATE ONLY - not a measured BOQ, quote or approval", p.get("client") or "",
                p.get("region") or "", p.get("rateSource") or ""])
    w.writerow(["scenario", "element", "unit", "qty", "rate", "factor", "cost"])
    for res in compare(p):
        if res["issues"]:
            w.writerow([res["name"], "Not calculated: " + "; ".join(res["issues"][:5])])
            continue
        for r in res["rows"]:
            w.writerow([res["name"], r["label"], r["unit"], r["qty"], r["rate"], r["factor"], r["cost"]])
        for k, label in (("direct", "Direct cost"), ("overhead", "Overhead"), ("contingency", "Contingency"),
                         ("cost", "Build cost"), ("sellEx", "Selling price ex tax"), ("sell", "Selling price incl tax")):
            w.writerow([res["name"], label, "", "", "", "", res[k]])
    return out.getvalue()

