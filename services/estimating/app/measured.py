"""Measured BOQ: 53 measured inputs -> 51 BOQ lines, ported from the RCN Estimate AI v2 pilot (engine.js, options.js).

All quantities are metric. Rules are illustrative, not certified. Missing input or rate leaves the line's cost blank
and raises a blocking issue, so totals stay partial until the estimator resolves them. Material is priced on the
order quantity (net + waste, rounded up to the pack size), labour on the net quantity.
"""
import copy
import csv
import io
import math
import re
from datetime import datetime, timezone

EPS = 2.220446049250313e-16   # JavaScript Number.EPSILON: the pilot's rounding is kept to the cent

# id, label, unit, training value (fictional)
FIELDS: list[tuple[str, str, str, float]] = [
    ("slab", "Slab footprint", "m²", 180), ("slabDepth", "Slab thickness", "m", 0.1),
    ("beamConcrete", "Additional beam/footing concrete (net)", "m³", 8), ("excavation", "Excavation volume", "m³", 30),
    ("fill", "Imported fill", "m³", 12), ("perimeter", "External wall length", "m", 58),
    ("internal", "Internal partition length", "m", 88), ("height", "Wall height", "m", 2.7),
    ("extOpen", "External opening area", "m²", 26), ("intOpen", "Internal opening area, one face", "m²", 17),
    ("brickArea", "Brick veneer net area", "m²", 118), ("claddingArea", "Cladding net area", "m²", 12.6),
    ("roof", "Roof surface (actual sloped area incl. eaves)", "m²", 215), ("gutter", "Gutter length", "m", 58),
    ("downpipes", "Downpipe count", "ea", 6), ("ceiling", "Ceiling lining area", "m²", 175),
    ("insulWall", "Insulated wall area", "m²", 130.6), ("insulCeiling", "Insulated ceiling area", "m²", 160),
    ("tiles", "Floor tile area", "m²", 38), ("carpet", "Carpet area", "m²", 78),
    ("otherFloor", "Other finished floor area", "m²", 44), ("wetWalls", "Wet wall tiling area", "m²", 45),
    ("waterproof", "Waterproofing area", "m²", 35), ("skirting", "Skirting length", "m", 95),
    ("windows", "Window units", "ea", 14), ("extDoors", "External door units", "ea", 3),
    ("intDoors", "Internal door units", "ea", 11), ("cabinet", "Cabinetry length", "m", 9),
    ("bench", "Benchtop area", "m²", 5), ("toilets", "WC units", "ea", 2), ("basins", "Basin units", "ea", 2),
    ("showers", "Shower units", "ea", 2), ("baths", "Bath units", "ea", 1), ("sinks", "Kitchen/laundry sinks", "ea", 2),
    ("lights", "Light points", "ea", 30), ("power", "Power outlets", "ea", 42), ("switches", "Switch points", "ea", 20),
    ("smoke", "Smoke alarm units", "ea", 4), ("drive", "Driveway/paving area", "m²", 42),
    ("paintExt", "External painted area", "m²", 28), ("reinforce", "Reinforcement mass (engineering schedule)", "kg", 1400),
    ("frame", "Wall frame area (measured)", "m²", 350), ("roofFrame", "Roof framing package (quoted)", "ea", 1),
    ("hvac", "HVAC package (quoted)", "ea", 1), ("siteServices", "Site services package (quoted)", "ea", 1),
    ("prelims", "Preliminaries package (quoted)", "ea", 1), ("engineering", "Engineering/permits package (quoted)", "ea", 1),
    ("appliances", "Appliance package (quoted)", "ea", 1), ("garageDoor", "Garage door units", "ea", 1),
    ("hotWater", "Hot water unit", "ea", 1), ("plumbing", "Plumbing rough-in package (quoted)", "ea", 1),
    ("electrical", "Electrical rough-in package (quoted, exclude points)", "ea", 1),
    ("siteExtras", "Site-specific allowances (quoted)", "ea", 1),
]
FIELD_UNITS = {f[0]: f[2] for f in FIELDS}
FIELD_LABELS = {f[0]: f[1] for f in FIELDS}


def _wall(v):
    return v["perimeter"] * v["height"] - v["extOpen"]


def _linings(v):
    return _wall(v) + 2 * (v["internal"] * v["height"] - v["intOpen"])


def _one(key):
    return [key], lambda v: v[key]


# code, trade, description, unit, (inputs, formula), waste %, pack, training material, training labour
RULES = [
    ("010", "Preliminaries", "Preliminaries package", "ea", _one("prelims"), 0, 1, 4500, 2500),
    ("011", "Preliminaries", "Engineering and permits allowance", "ea", _one("engineering"), 0, 1, 5000, 0),
    ("020", "Siteworks", "Excavation", "m³", _one("excavation"), 0, 0.01, 15, 55),
    ("021", "Siteworks", "Imported fill", "m³", _one("fill"), 5, 0.01, 45, 25),
    ("022", "Siteworks", "Site services package", "ea", _one("siteServices"), 0, 1, 4000, 3500),
    ("023", "Siteworks", "Site-specific allowance", "ea", _one("siteExtras"), 0, 1, 2500, 0),
    ("030", "Concrete", "Slab and additional beams concrete", "m³",
     (["slab", "slabDepth", "beamConcrete"], lambda v: v["slab"] * v["slabDepth"] + v["beamConcrete"]), 5, 0.1, 230, 85),
    ("031", "Concrete", "Reinforcement", "kg", _one("reinforce"), 5, 1, 2, 0.8),
    ("032", "Concrete", "Vapour barrier", "m²", _one("slab"), 10, 1, 2.5, 1.5),
    ("033", "Concrete", "Slab placing/formwork labour allowance", "m²", _one("slab"), 0, 0.01, 0, 18),
    ("040", "Framing", "Wall framing assembly", "m²", _one("frame"), 5, 0.01, 45, 30),
    ("041", "Framing", "Roof framing package", "ea", _one("roofFrame"), 0, 1, 11500, 4000),
    ("050", "Envelope", "Brick veneer assembly", "m²", _one("brickArea"), 5, 0.01, 70, 65),
    ("051", "Envelope", "External cladding assembly", "m²", _one("claddingArea"), 10, 0.01, 65, 55),
    ("052", "Envelope", "Wall wrap", "m²", (["perimeter", "height", "extOpen"], _wall), 10, 1, 3, 3),
    ("060", "Roofing", "Roof covering assembly", "m²", _one("roof"), 8, 0.01, 45, 35),
    ("061", "Roofing", "Gutters", "m", _one("gutter"), 5, 0.01, 20, 20),
    ("062", "Roofing", "Downpipes", "ea", _one("downpipes"), 0, 1, 75, 75),
    ("070", "Openings", "Windows (average allowance only)", "ea", _one("windows"), 0, 1, 550, 120),
    ("071", "Openings", "External doors", "ea", _one("extDoors"), 0, 1, 450, 180),
    ("072", "Openings", "Internal doors and hardware", "ea", _one("intDoors"), 0, 1, 220, 120),
    ("073", "Openings", "Garage door", "ea", _one("garageDoor"), 0, 1, 1800, 300),
    ("080", "Insulation", "Wall insulation", "m²", _one("insulWall"), 5, 0.01, 12, 6),
    ("081", "Insulation", "Ceiling insulation", "m²", _one("insulCeiling"), 5, 0.01, 14, 6),
    ("090", "Linings", "Wall plasterboard (internal faces)", "m²",
     (["perimeter", "internal", "height", "extOpen", "intOpen"], _linings), 10, 0.01, 10, 18),
    ("091", "Linings", "Ceiling lining", "m²", _one("ceiling"), 10, 0.01, 12, 19),
    ("092", "Linings", "Skirting", "m", _one("skirting"), 8, 0.01, 8, 9),
    ("100", "Finishes", "Floor tiles", "m²", _one("tiles"), 10, 0.01, 35, 40),
    ("101", "Finishes", "Carpet", "m²", _one("carpet"), 10, 0.01, 30, 15),
    ("102", "Finishes", "Other floor finish", "m²", _one("otherFloor"), 8, 0.01, 45, 20),
    ("103", "Finishes", "Wet wall tiles", "m²", _one("wetWalls"), 10, 0.01, 35, 45),
    ("104", "Finishes", "Waterproofing system", "m²", _one("waterproof"), 10, 0.01, 18, 30),
    ("105", "Finishes", "Internal wall and ceiling paint", "m²",
     (["perimeter", "internal", "height", "extOpen", "intOpen", "ceiling", "wetWalls"],
      lambda v: _linings(v) + v["ceiling"] - v["wetWalls"]), 5, 0.01, 6, 12),
    ("106", "Finishes", "External paint", "m²", _one("paintExt"), 5, 0.01, 7, 15),
    ("110", "Joinery", "Cabinetry allowance", "m", _one("cabinet"), 0, 0.01, 850, 200),
    ("111", "Joinery", "Benchtops", "m²", _one("bench"), 0, 0.01, 500, 150),
    ("112", "Joinery", "Appliance package", "ea", _one("appliances"), 0, 1, 3500, 200),
    ("120", "Plumbing", "WC", "ea", _one("toilets"), 0, 1, 350, 200),
    ("121", "Plumbing", "Basin", "ea", _one("basins"), 0, 1, 250, 150),
    ("122", "Plumbing", "Shower fittings and screen allowance", "ea", _one("showers"), 0, 1, 950, 350),
    ("123", "Plumbing", "Bath", "ea", _one("baths"), 0, 1, 700, 300),
    ("124", "Plumbing", "Sink", "ea", _one("sinks"), 0, 1, 350, 150),
    ("125", "Plumbing", "Hot water system", "ea", _one("hotWater"), 0, 1, 1600, 600),
    ("126", "Plumbing", "Rough-in package excluding fixture install", "ea", _one("plumbing"), 0, 1, 3000, 4500),
    ("130", "Electrical", "Light points", "ea", _one("lights"), 0, 1, 50, 65),
    ("131", "Electrical", "Power outlets", "ea", _one("power"), 0, 1, 25, 65),
    ("132", "Electrical", "Switch points", "ea", _one("switches"), 0, 1, 20, 55),
    ("133", "Electrical", "Smoke alarms", "ea", _one("smoke"), 0, 1, 75, 55),
    ("134", "Electrical", "Rough-in package excluding listed points", "ea", _one("electrical"), 0, 1, 2500, 2500),
    ("140", "Mechanical", "HVAC package", "ea", _one("hvac"), 0, 1, 6500, 2500),
    ("150", "External works", "Driveway/paving assembly", "m²", _one("drive"), 5, 0.01, 65, 55),
]
RULE_CODES = [r[0] for r in RULES]
CHECKS = {"scope": "Scope, inclusions and exclusions reviewed", "drawings": "Drawings and revision checked",
          "rates": "Rates and their sources checked", "options": "Options and variations reconciled"}


def valid(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and x >= 0


def finite(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def jround(n: float, p: int = 2) -> float:
    """JavaScript Math.round((n + EPSILON) * 10**p) / 10**p, as the pilot does."""
    return math.floor((n + EPS) * 10 ** p + 0.5) / 10 ** p


def pack(n: float, p: float) -> float:
    return jround(math.ceil(n / p - 1e-9) * p, 6)


def _num(x) -> float:
    """JavaScript arithmetic treats null as 0; the pilot's geometry checks rely on it."""
    return x if finite(x) else 0


def _blank(s) -> bool:
    return not isinstance(s, str) or not s.strip()


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def make(training: bool = False, *, client: str = "", project: str = "", region: str = "", estimator: str = "") -> dict:
    """A new master estimate. `training` fills the pilot's fictional values: it can never be approved."""
    return {
        "version": 1,
        "meta": {"client": client, "project": project, "region": region, "revision": "A", "estimator": estimator,
                 "currency": "AUD", "margin": 20, "tax": 10, "contingency": 3, "mode": "master", "demo": training},
        "inputs": {fid: {"value": demo if training else None,
                         "source": "Training value (fictional)" if training else "", "verified": training}
                   for fid, _l, _u, demo in FIELDS},
        "rates": {r[0]: {"waste": r[5], "pack": r[6], "material": r[7] if training else None,
                         "labour": r[8] if training else None,
                         "source": "Training rate (fictional), not market pricing" if training else "",
                         "verified": training} for r in RULES},
        "custom": [], "base": None, "deltas": [], "options": [],
        "checks": {k: False for k in CHECKS}, "audit": [], "approved": None,
    }


def evaluate(s: dict) -> dict:
    """BOQ rows, issues (block / warn) and totals for one estimate document."""
    issues: list[dict] = []
    meta, base = s["meta"], s.get("base")

    def issue(message: str, level: str = "block") -> None:
        issues.append({"level": level, "message": message})

    v = {fid: (s["inputs"].get(fid) or {}).get("value") for fid, *_ in FIELDS}
    rows: list[dict] = []
    if any(_blank(meta.get(k)) for k in ("client", "project", "revision", "estimator")):
        issue("Complete client, project, revision and estimator.")
    if not valid(meta.get("margin")) or meta["margin"] >= 100 or not valid(meta.get("tax")) \
            or not valid(meta.get("contingency")):
        issue("Margin must be 0–99.99%; tax and contingency must be nonnegative.")
    if not (base or {}).get("imported"):
        for fid, label, unit, _d in FIELDS:
            a = s["inputs"].get(fid) or {}
            if not valid(a.get("value")):
                issue("Missing or invalid measurement: " + label)
            elif unit == "ea" and a["value"] % 1:
                issue("Count must be an integer: " + label)
            elif not a.get("verified") or _blank(a.get("source")):
                issue("Unverified measurement: " + label)
        if valid(v["slab"]) and v["slab"] <= 0:
            issue("Slab footprint must be positive; alternate foundations require custom rules.")
        if valid(v["height"]) and v["height"] <= 0:
            issue("Wall height must be positive.")
        if valid(v["slabDepth"]) and v["slabDepth"] <= 0:
            issue("Slab depth must be positive.")
        z = {k: _num(x) for k, x in v.items()}
        if z["extOpen"] > z["perimeter"] * z["height"]:
            issue("External openings exceed gross wall area.")
        if z["intOpen"] > z["internal"] * z["height"]:
            issue("Internal openings exceed gross partition area.")
        if abs(z["brickArea"] + z["claddingArea"] - _wall(z)) > 2:
            issue("Envelope areas differ from net wall area: reconcile gables, openings and other finishes.", "warn")
        if z["tiles"] + z["carpet"] + z["otherFloor"] > z["slab"] * 1.02:
            issue("Floor finishes exceed slab footprint; check overlaps/levels.", "warn")
        for code, trade, desc, unit, (deps, fn), *_ in RULES:
            a = s["rates"].get(code) or {}
            net = fn(v) if all(valid(v[k]) for k in deps) else None
            if not valid(net):
                if net is not None:
                    issue(f"Invalid calculated quantity: {code}")
                net = None
            waste, pk, mat, lab = a.get("waste"), a.get("pack"), a.get("material"), a.get("labour")
            sized = valid(waste) and waste <= 100 and valid(pk) and pk > 0
            if net != 0 and (not (sized and valid(mat) and valid(lab)) or not a.get("verified") or _blank(a.get("source"))):
                issue(f"Rate/rule unverified or invalid: {code} {desc}")
            qty = 0 if net == 0 else pack(net * (1 + waste / 100), pk) if net is not None and sized else None
            cost = 0 if qty == 0 else jround(qty * mat + net * lab) if qty is not None and valid(mat) and valid(lab) else None
            rows.append({"code": code, "trade": trade, "desc": desc, "unit": unit,
                         "net": None if net is None else jround(net, 6), "qty": qty,
                         "material": mat, "labour": lab, "cost": cost,
                         "source": " | ".join((s["inputs"].get(k) or {}).get("source") or "missing" for k in deps),
                         "rateSource": a.get("source") or "",
                         "formula": ", ".join(deps) + "; material on order qty, labour on net qty"})
    else:
        rows = [dict(r) for r in base["rows"]]

    codes = {r["code"] for r in rows}
    for c in s.get("custom", []):
        if _blank(c.get("code")) or c["code"] in codes:
            issue(f"Duplicate or blank custom code: {c.get('code') or ''}")
        codes.add(c.get("code"))
        net, qty, mat, lab = c.get("net"), c.get("qty"), c.get("material"), c.get("labour")
        if (any(_blank(c.get(k)) for k in ("trade", "desc", "unit", "source", "rateSource"))
                or not all(valid(x) for x in (net, qty, mat, lab)) or qty < net or not c.get("verified")):
            issue(f"Incomplete custom item: {c.get('code') or ''}")
        cost = jround(qty * mat + net * lab) if all(valid(x) for x in (net, qty, mat, lab)) else None
        rows.append({**c, "cost": cost, "formula": "Manual measured or quoted line"})

    for d in s.get("deltas", []):
        r = next((x for x in rows if x["code"] == d.get("code")), None)
        if r is None or not finite(d.get("net")) or not finite(d.get("qty")) or _blank(d.get("reason")) \
                or not d.get("verified"):
            issue(f"Unverified or invalid variation: {d.get('code')}")
            continue
        if r["net"] is None or r["qty"] is None or r["net"] + d["net"] < 0 or r["qty"] + d["qty"] < 0 \
                or r["qty"] + d["qty"] < r["net"] + d["net"]:
            issue(f"Variation yields invalid quantity: {d['code']}")
            continue
        r["net"], r["qty"] = jround(r["net"] + d["net"], 6), jround(r["qty"] + d["qty"], 6)
        r["cost"] = jround(r["qty"] * r["material"] + r["net"] * r["labour"]) \
            if valid(r.get("material")) and valid(r.get("labour")) else None
        r["source"] = f"{r['source']} | Variation: {d['reason']}"

    if any(not valid(r["cost"]) for r in rows):
        issue("BOQ contains unresolved costs.")
    direct = jround(sum(r["cost"] or 0 for r in rows))
    contingency = jround(direct * meta["contingency"] / 100) if valid(meta.get("contingency")) else 0
    sell = jround((direct + contingency) / (1 - meta["margin"] / 100)) \
        if valid(meta.get("margin")) and meta["margin"] < 100 else None
    tax = jround(sell * meta["tax"] / 100) if sell is not None and valid(meta.get("tax")) else None
    for k, done in s["checks"].items():
        if not done:
            issue(f"QA review outstanding: {k}")
    if meta.get("demo"):
        issue("Training data cannot be approved.")
    if base and not base.get("imported") and not base.get("approved"):
        issue("Master baseline was not approved.")
    if base and base.get("imported") and not base.get("approved"):
        issue("Imported baseline has not been attested.")
    return {"rows": rows, "issues": issues, "direct": direct, "contingency": contingency, "sell": sell, "tax": tax,
            "total": None if tax is None else jround(sell + tax),
            "baseCost": base["direct"] if base else None,
            "delta": jround(direct - base["direct"]) if base else None}


def approvable(result: dict) -> bool:
    return not any(i["level"] == "block" for i in result["issues"])


def fork(s: dict, mode: str) -> dict:
    """A sales or production copy. The first fork keeps the master's BOQ as its unchanged baseline."""
    a = evaluate(s)
    j = copy.deepcopy(s)
    if not s.get("base"):
        j["base"] = {"rows": a["rows"], "direct": a["direct"], "approved": s.get("approved"),
                     "revision": s["meta"]["revision"], "project": s["meta"]["project"], "imported": False}
    j["meta"]["mode"] = mode
    j["meta"]["revision"] = "A"
    j["approved"] = None
    j["checks"] = {k: False for k in CHECKS}
    j["audit"].append({"at": now(), "action": f"Created the {mode} estimate; the master baseline is kept unchanged"})
    return j


class OptionError(ValueError):
    pass


def apply_option(s: dict, o: dict) -> dict:
    """Apply one reviewed option bundle (all line changes and new lines, or nothing). Returns
    {project, before, after}; the input document is not changed."""
    base = s.get("base")
    if not base or s["meta"].get("mode") not in ("sales", "production"):
        raise OptionError("Options apply to a sales or production estimate only.")
    if (not isinstance(o, dict) or _blank(o.get("id")) or _blank(o.get("group")) or o.get("client") != s["meta"]["client"]
            or _blank(o.get("source")) or o.get("masterRevision") != base.get("revision")
            or not isinstance(o.get("changes"), list) or not o["changes"]):
        raise OptionError("The option is not valid, or its client or master revision does not match this estimate.")
    existing = s.get("options") or []
    if any(a["id"] == o["id"] or a["group"] == o["group"] for a in existing):
        raise OptionError("This option, or another from the same group, is already applied.")
    requires = o.get("requires", [])
    if not isinstance(requires, list) or not all(any(a["id"] == rid for a in existing) for rid in requires):
        raise OptionError("An option this one requires is not applied yet.")
    n = copy.deepcopy(s)
    n.setdefault("options", [])
    old = evaluate(s)
    seen: set[str] = set()
    for c in o["changes"]:
        row = next((r for r in old["rows"] if isinstance(c, dict) and r["code"] == c.get("code")), None)
        if (row is None or row["unit"] != c.get("unit") or c["code"] in seen or not finite(c.get("net"))
                or not finite(c.get("qty")) or row["net"] is None or row["qty"] is None or row["net"] + c["net"] < 0
                or row["qty"] + c["qty"] < row["net"] + c["net"]):
            raise OptionError(f"Option line {c.get('code') if isinstance(c, dict) else '?'}: wrong line, unit or quantity.")
        seen.add(c["code"])
        n["deltas"].append({"code": c["code"], "net": c["net"], "qty": c["qty"],
                            "reason": f"Option {o['id']} | {o['source']}", "verified": True})
    new_lines = o.get("newLines", [])
    if not isinstance(new_lines, list):
        raise OptionError("New lines must be a list.")
    for c in new_lines:
        if (not isinstance(c, dict) or _blank(c.get("code")) or c["code"] in seen
                or any(r["code"] == c["code"] for r in old["rows"]) or any(r["code"] == c["code"] for r in n["custom"])
                or any(_blank(c.get(k)) for k in ("trade", "desc", "unit", "source", "rateSource"))
                or not all(valid(c.get(k)) for k in ("net", "qty", "material", "labour")) or c["qty"] < c["net"]):
            raise OptionError(f"New line {c.get('code') if isinstance(c, dict) else '?'} is not complete.")
        seen.add(c["code"])
        n["custom"].append({k: c[k] for k in ("code", "trade", "desc", "unit", "net", "qty", "material", "labour",
                                              "source", "rateSource")} | {"verified": True})
    n["options"] = [*existing, {"id": o["id"], "group": o["group"], "source": o["source"]}]
    n["approved"] = None
    n["checks"] = {k: False for k in CHECKS}
    n["audit"].append({"at": now(), "action": f"Applied reviewed option {o['id']}"})
    return {"project": n, "before": old["direct"], "after": evaluate(n)["direct"]}


CSV_COLUMNS = ["code", "trade", "desc", "unit", "net", "qty", "material", "labour", "cost", "source", "rateSource",
               "formula"]
_FORMULA = re.compile(r"^[=+@\-](?=\D)")


def _cell(x) -> str:
    if isinstance(x, float):
        text = str(int(x)) if x.is_integer() else repr(x)
    else:
        text = "" if x is None else str(x)
    return _FORMULA.sub(lambda m: "'" + m.group(0), text)   # spreadsheet formula injection


def boq_csv(rows: list[dict]) -> str:
    out = io.StringIO()
    w = csv.writer(out, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    w.writerow(CSV_COLUMNS)
    for r in rows:
        w.writerow([_cell(r.get(k)) for k in CSV_COLUMNS])
    return out.getvalue()
