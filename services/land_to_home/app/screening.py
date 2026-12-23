"""Design matching: which designs of a product range fit a lot, where, and at what indicative cost (port of V4
engine.js `analyze`).

Rectangular lot and conservative rectangular footprint, standard or mirrored, no rotation. Every design that does
not fit says why. Limits a person left blank are not checked (the result says so); setbacks are required because
without them no house can be placed. Costs are indicative: catalogue base price plus the entered allowances and
contingency, never a quote. Score = orientation preference, budget fit, envelope clearance and siting (plus
earthworks cost when terrain is supplied): demonstration weights, not a calibrated model."""
from .numbers import InputError, clamp, jround, num, opt_num, r2
from . import terrain as T

EPS = 1e-7
BEARINGS = {"N": 0, "E": 90, "S": 180, "W": 270}
SIDE_TURN = {"front": 0, "right": 270, "rear": 180, "left": 90}
SOLAR = {0: 100, 90: 70, 180: 25, 270: 45}
LIVING = ("front", "rear", "left", "right")
SETBACKS = ("front", "rear", "left", "right")
LIMITS = {"coverage": ("site coverage", 0, 100), "permeable": ("permeable area", 0, 100),
          "height": ("building height", 0, 1e9), "maxStoreys": ("storeys", 0, 1e9)}
ALLOWANCES = {"fall": "fall across the lot", "siteBase": "base site allowance", "slopeRate": "slope allowance per metre",
              "contingency": "contingency", "paving": "non-building hard surface area", "facadeCost": "facade allowance",
              "estateCost": "estate requirements allowance", "servicesCost": "services allowance",
              "landCost": "land price"}
STATUS = {"FITS": "Fits the supplied limits", "OVER_BUDGET": "Fits the supplied limits; over budget",
          "RETAINING_REVIEW": "Fits; retaining height needs specialist review", "NOT_SUITABLE": "Not suitable as supplied"}
DISCLAIMER = "Preliminary screening only; not planning or building approval, an energy rating or a construction quote."
ENGINE_VERSION = "l2h-0.4.0 (from V4 engine 0.2.0)"


def _intersects(a: dict, b: dict) -> bool:
    return (a["x"] < b["x"] + b["w"] - EPS and a["x"] + a["w"] > b["x"] + EPS
            and a["y"] < b["y"] + b["d"] - EPS and a["y"] + a["d"] > b["y"] + EPS)


def _m(v: float) -> str:
    return f"{v:.2f} m"


def lot_inputs(lot: dict) -> tuple[dict, list[str]]:
    """The checked lot, and warnings for inputs left blank."""
    lo = dict(lot)
    need = {"width": "lot width", "depth": "lot depth", "facing": "street direction"} | {k: f"{k} setback" for k in SETBACKS}
    missing = [label for k, label in need.items() if lo.get(k) is None or not str(lo[k]).strip()]
    if missing:
        raise InputError("Enter these first: " + ", ".join(missing) + ".")
    for k in ("width", "depth"):
        lo[k] = num(lo.get(k), f"lot {k}", 0.01, 1e9)
    if lo.get("facing") not in BEARINGS:
        raise InputError("Choose which way the street frontage faces (N, E, S or W).")
    for k in SETBACKS:
        lo[k] = num(lo.get(k), f"{k} setback", 0, 1e9)
    warnings = []
    for k, (label, lo_, hi) in LIMITS.items():
        lo[k] = opt_num(lo.get(k), label, lo_, hi)
        if lo[k] is None:
            warnings.append(f"No {label} limit entered: not checked.")
    blank = []
    for k, label in ALLOWANCES.items():
        v = opt_num(lo.get(k), label, 0, 100 if k == "contingency" else 1e9)
        if v is None:
            blank.append(label)
        lo[k] = v or 0.0
    if blank:
        warnings.append("Not entered (counted as zero): " + ", ".join(blank) + ".")
    lo["budget"] = opt_num(lo.get("budget"), "budget", 0, 1e9) or 0.0
    lo["bedrooms"] = opt_num(lo.get("bedrooms"), "bedrooms", 0, 1e9) or 0.0
    lo["productType"] = lo.get("productType") or "Any"
    return lo, warnings


def obstacles(lot: dict, W: float, D: float) -> list[dict]:
    obs = [{"name": str(o.get("name") or "No-build zone"), "x": num(o.get("x"), "no-build zone x", 0, 1e9),
            "y": num(o.get("y"), "no-build zone y", 0, 1e9), "w": num(o.get("w"), "no-build zone width", 0.01, 1e9),
            "d": num(o.get("d"), "no-build zone depth", 0.01, 1e9)} for o in lot.get("obstacles") or []]
    if any(o["x"] + o["w"] > W + EPS or o["y"] + o["d"] > D + EPS for o in obs):
        raise InputError("A no-build zone is outside the lot.")
    return obs


def product(p: dict) -> dict:
    name = str(p.get("name") or "Design")
    q = dict(p)
    for k in ("width", "depth", "area", "height", "storeys", "beds", "base", "mirrorCost"):
        q[k] = num(p.get(k), f"{name} {k}", 0 if k == "mirrorCost" else 0.01, 1e9)
    if q.get("living") not in LIVING:
        raise InputError(f"Choose the living side for {name}.")
    q["name"], q["mirror"] = name, bool(p.get("mirror"))
    return q


def analyze(lot: dict, products: list[dict]) -> dict:
    lo, warnings = lot_inputs(lot)
    W, D = lo["width"], lo["depth"]
    env = {"x": lo["left"], "y": lo["front"], "w": r2(W - lo["left"] - lo["right"]), "d": r2(D - lo["front"] - lo["rear"])}
    area = W * D
    obs = obstacles(lo, W, D)
    warnings[:0] = ["Rectangular screening only; survey, title, actual footprint and full statutory assessment required.",
                    "Permeability and cost are indicative; actual paving, soils, services and BOQ must be confirmed."]
    if not str(lo.get("source") or "").strip() or not lo.get("verified"):
        warnings.append("Setback and limit inputs are not confirmed: no compliance or approval conclusion.")
    if lo.get("corner"):
        warnings.append("Corner lot: verify secondary street setback, access and sightlines.")
    if str(lo.get("overlays") or "").strip():
        warnings.append("Overlay / covenant / estate items need specialist review: " + str(lo["overlays"]).strip())
    if not lo.get("soil") or lo.get("soil") == "Unknown":
        warnings.append("Geotechnical classification unknown.")
    terrain = T.prepare(lo.get("terrain"), W, D)
    if terrain:
        warnings.append(f"Terrain source: {terrain.source}; estimate only, confirm survey and geotechnical data.")
    cache: dict[tuple, dict] = {}
    results = [_screen(product(p), lo, env, area, obs, terrain, cache) for p in products]
    results.sort(key=lambda r: (r["best"] is None, bool(r["best"] and (r["best"]["earthworks"] or {}).get("review")),
                                -(r["best"]["score"] if r["best"] else -1)))
    return {"lot": {k: lo.get(k) for k in ("width", "depth", "facing", *SETBACKS, *LIMITS, "budget", "bedrooms",
                                           "productType")},
            "area": area, "env": env, "obs": obs, "warnings": warnings, "results": results,
            "engineVersion": ENGINE_VERSION, "disclaimer": DISCLAIMER}


def _failures(q: dict, lo: dict, env: dict, area: float, footprint: float, coverage: float, perm: float) -> list[str]:
    out = []
    if q["width"] > env["w"] + EPS or q["depth"] > env["d"] + EPS:
        out.append(f"Footprint {q['width']:.2f} × {q['depth']:.2f} m does not fit the building envelope "
                   f"{env['w']:.2f} × {env['d']:.2f} m (lot less setbacks).")
    if lo["coverage"] is not None and coverage > lo["coverage"] + EPS:
        out.append(f"Site coverage {coverage:.1f}% is over the {lo['coverage']:g}% limit.")
    if lo["permeable"] is not None and perm < lo["permeable"] - EPS:
        out.append(f"Indicative permeable area {perm:.1f}% is under the {lo['permeable']:g}% minimum.")
    if lo["height"] is not None and q["height"] > lo["height"]:
        out.append(f"Height {_m(q['height'])} is over the {_m(lo['height'])} limit.")
    if lo["maxStoreys"] is not None and q["storeys"] > lo["maxStoreys"]:
        out.append(f"{q['storeys']:g} storeys is over the {lo['maxStoreys']:g}-storey limit.")
    if lo["productType"] != "Any" and q.get("type") != lo["productType"]:
        out.append(f"Product type {q.get('type')} differs from the brief ({lo['productType']}).")
    if q["beds"] < lo["bedrooms"]:
        out.append(f"{q['beds']:g} bedrooms is fewer than the brief ({lo['bedrooms']:g}).")
    return out


def _screen(q: dict, lo: dict, env: dict, area: float, obs: list[dict], terrain, cache: dict) -> dict:
    footprint = q["width"] * q["depth"]
    coverage = footprint / area * 100
    perm = max(0.0, (area - footprint - lo["paving"]) / area * 100)
    failures = _failures(q, lo, env, area, footprint, coverage, perm)
    candidates = []
    if not failures:
        candidates = _place(q, lo, env, obs, terrain, cache)
        if not candidates:
            failures.append("No placement accommodates house and working platform within the lot and no-build zones."
                            if terrain else "No placement avoids the no-build zones.")
    candidates.sort(key=lambda c: (bool((c["earthworks"] or {}).get("review")), -c["score"], c["build"]))
    best = candidates[0] if candidates else None
    if failures:
        status = "NOT_SUITABLE"
    elif (best["earthworks"] or {}).get("review"):
        status = "RETAINING_REVIEW"
    elif lo["budget"] > 0 and best["build"] > lo["budget"]:
        status = "OVER_BUDGET"
    else:
        status = "FITS"
    return {"product": q, "footprint": r2(footprint), "coverage": r2(coverage), "permeability": r2(perm),
            "failures": failures, "best": best, "status": status, "status_text": STATUS[status],
            "placements": len(candidates),
            "range": [jround(best["build"] * 0.9), jround(best["build"] * 1.15)] if best else None}


def _place(q: dict, lo: dict, env: dict, obs: list[dict], terrain, cache: dict) -> list[dict]:
    # For fixed axis-aligned rectangles, feasible placements occur at envelope or obstacle edges.
    xs = [env["x"], env["x"] + env["w"] - q["width"], *[v for o in obs for v in (o["x"] - q["width"], o["x"] + o["w"])]]
    ys = [env["y"], env["y"] + env["d"] - q["depth"], *[v for o in obs for v in (o["y"] - q["depth"], o["y"] + o["d"])]]
    if terrain:
        for i in range(5):
            xs.append(env["x"] + (env["w"] - q["width"]) * i / 4)
            ys.append(env["y"] + (env["d"] - q["depth"]) * i / 4)
        m = terrain.cfg["margin"]
        xs += [env["x"] + m, env["x"] + env["w"] - q["width"] - m]
        ys += [env["y"] + m, env["y"] + env["d"] - q["depth"] - m]
    out = []
    for x in xs:
        for y in ys:
            rect = {"x": x, "y": y, "w": q["width"], "d": q["depth"]}
            if (x < env["x"] - EPS or y < env["y"] - EPS or x + q["width"] > env["x"] + env["w"] + EPS
                    or y + q["depth"] > env["y"] + env["d"] + EPS or any(_intersects(rect, o) for o in obs)):
                continue
            earth = None
            if terrain:
                key = (x, y, q["width"], q["depth"])
                if key not in cache:
                    cache[key] = T.optimize(terrain, rect, obs)
                earth = cache[key]
                if earth.get("blocked"):
                    continue
            for mirrored in ((False, True) if q["mirror"] else (False,)):
                out.append(_candidate(q, lo, env, rect, earth, mirrored, terrain is not None))
    return out


def _candidate(q: dict, lo: dict, env: dict, rect: dict, earth: dict | None, mirrored: bool, has_terrain: bool) -> dict:
    side = {"left": "right", "right": "left"}.get(q["living"], q["living"]) if mirrored else q["living"]
    bearing = (BEARINGS[lo["facing"]] + SIDE_TURN[side]) % 360
    solar = SOLAR[bearing]
    site = earth["cost"] if earth else lo["fall"] * lo["slopeRate"]
    cost = (q["base"] + lo["siteBase"] + site + lo["facadeCost"] + lo["estateCost"] + lo["servicesCost"]
            + (q["mirrorCost"] if mirrored else 0))
    build = cost * (1 + lo["contingency"] / 100)
    total = build + lo["landCost"]
    budget = lo["budget"]
    target = clamp(100 - (max(0.0, build - budget) / budget) * 200, 0, 100) if budget > 0 else 100
    clearance = clamp(min(env["w"] - q["width"], env["d"] - q["depth"]) * 20, 0, 100)
    siting = clamp(100 - (rect["y"] - lo["front"]) * 4 - abs(rect["x"] - (env["x"] + (env["w"] - q["width"]) / 2)) * 4,
                   0, 100)
    if has_terrain:
        score = (0.25 * solar + 0.25 * target + 0.15 * clearance + 0.10 * siting
                 + 0.25 * clamp(100 - earth["cost"] / 1500, 0, 100) - (25 if earth["review"] else 0))
    else:
        score = 0.30 * solar + 0.35 * target + 0.20 * clearance + 0.15 * siting
    return {"rect": {k: r2(v) for k, v in rect.items()}, "earthworks": earth, "mirrored": mirrored, "side": side,
            "bearing": bearing, "solar": solar, "score": r2(score), "build": jround(build), "total": jround(total),
            "breakdown": {"base": q["base"], "site": lo["siteBase"], "earthworksOrSlope": r2(site),
                          "facade": lo["facadeCost"], "estate": lo["estateCost"], "services": lo["servicesCost"],
                          "mirror": q["mirrorCost"] if mirrored else 0, "contingency": jround(cost * lo["contingency"] / 100)}}
