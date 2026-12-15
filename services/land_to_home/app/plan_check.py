"""Floor plan review: a measured footprint (union of rectangles) against the lot's limits (port of V4
compliance.js `assess`), with the platform's result words.

Each check is PASS, FAIL, REVIEW or VERIFY, as in DesignGuard:
- the measurements or limits are not confirmed (lot and limits confirmed with a source, no-build zones confirmed,
  plan measured with a revision) -> VERIFY, whatever the numbers say;
- no limit entered -> VERIFY;
- a breach of a limit taken from a validated DesignGuard rule -> FAIL (unless the rule says VERIFY on breach);
- any other breach -> REVIEW (the limit is a person's entry or a draft rule);
- otherwise PASS.
The best outcome is "No breaches found against the supplied limits"; it is never an approval."""
from .numbers import InputError, num, opt_num

EPS = 1e-7
LIMIT_KEYS = ("front", "rear", "left", "right", "coverage", "permeable", "height", "maxStoreys")
OUTCOMES = {
    "ACTION_REQUIRED": "Action required - breaches of validated rules found.",
    "REVIEW_REQUIRED": "Review required - potential issues and unconfirmed items need professional assessment.",
    "NO_BREACHES": "No breaches found against the supplied limits (preliminary; not an approval).",
}
LIMITATIONS = [
    "Rectangular parcel; union of axis-aligned measured rectangles. No curved/irregular boundaries or "
    "component-specific concessions.",
    "Coverage and permeability are screening approximations; projections and exclusions must be classified by a reviewer.",
    "No statutory approval, NCC certification or engineering design.",
]


def _overlap(a: dict, b: dict) -> bool:
    return (a["x"] < b["x"] + b["w"] - EPS and a["x"] + a["w"] > b["x"] + EPS
            and a["y"] < b["y"] + b["d"] - EPS and a["y"] + a["d"] > b["y"] + EPS)


def union_area(rs: list[dict]) -> float:
    xs = sorted({v for r in rs for v in (r["x"], r["x"] + r["w"])})
    total = 0.0
    for i in range(1, len(xs)):
        x = (xs[i] + xs[i - 1]) / 2
        spans = sorted((r["y"], r["y"] + r["d"]) for r in rs if r["x"] < x < r["x"] + r["w"])
        length, end = 0.0, float("-inf")
        for s, t in spans:
            length += max(0.0, t - max(s, end))
            end = max(end, t)
        total += (xs[i] - xs[i - 1]) * length
    return total


def _parts(p: dict) -> list[dict]:
    raw = p.get("parts")
    if not isinstance(raw, list) or not 1 <= len(raw) <= 25:
        raise InputError("Supply 1 to 25 measured footprint components.")
    parts = [{"name": str(r.get("name") or f"Part {i + 1}"), "x": num(r.get("x"), "part x", -500, 500),
              "y": num(r.get("y"), "part y", -500, 500), "w": num(r.get("w"), "part width", 0.01, 500),
              "d": num(r.get("d"), "part depth", 0.01, 500)} for i, r in enumerate(raw)]
    mx, my = min(r["x"] for r in parts), min(r["y"] for r in parts)
    return [{**r, "x": r["x"] - mx, "y": r["y"] - my} for r in parts]


def assess(lot: dict, plan: dict, opt: dict | None = None, meta: dict | None = None) -> dict:
    """`lot` = width, depth, the eight limits, paving, source, verified, obstacles; `plan` = name, revision,
    measured, height, storeys, parts; `opt` = exclusionsConfirmed, mirror, mode ('auto' | 'fixed'), x, y;
    `meta` = per limit {validated, on_breach} (limits from DesignGuard rules)."""
    opt, meta = opt or {}, meta or {}
    W, D = num(lot.get("width"), "lot width", 1, 500), num(lot.get("depth"), "lot depth", 1, 500)
    rules: dict[str, float | None] = {}
    for k in ("front", "rear", "left", "right"):
        rules[k] = num(lot.get(k), f"{k} setback", 0, 10000)
    for k in ("height", "maxStoreys"):
        rules[k] = opt_num(lot.get(k), "height limit" if k == "height" else "storeys limit", 0, 10000)
    for k in ("coverage", "permeable"):
        rules[k] = opt_num(lot.get(k), k, 0, 100)
    paving = opt_num(lot.get("paving"), "non-building hard surface area", 0, W * D) or 0.0
    height = num(plan.get("height"), "building height", 0.01, 10000)
    storeys = num(plan.get("storeys"), "storeys", 1, 4)
    if not float(storeys).is_integer():
        raise InputError("Storeys must be a whole number.")
    parts = _parts(plan)
    w, d = max(r["x"] + r["w"] for r in parts), max(r["y"] + r["d"] for r in parts)
    obs = [{"name": str(r.get("name") or "Exclusion"), "x": num(r.get("x"), "exclusion x", 0, W),
            "y": num(r.get("y"), "exclusion y", 0, D), "w": num(r.get("w"), "exclusion width", 0.01, W),
            "d": num(r.get("d"), "exclusion depth", 0.01, D)} for r in lot.get("obstacles") or []]
    if len(obs) > 30 or any(r["x"] + r["w"] > W + EPS or r["y"] + r["d"] > D + EPS for r in obs):
        raise InputError("No-build zones must be inside the lot, 30 at most.")
    area = union_area(parts)
    cov, perm = 100 * area / (W * D), 100 * (W * D - area - paving) / (W * D)
    confirmed = (bool(lot.get("verified")) and bool(str(lot.get("source") or "").strip())
                 and bool(opt.get("exclusionsConfirmed")) and bool(plan.get("measured"))
                 and bool(str(plan.get("revision") or "").strip()))
    rows: list[dict] = []

    def row(name: str, actual, limit, ok: bool | None, action: str, keys: tuple[str, ...]):
        rows.append({"name": name, "actual": actual, "limit": limit, "ok": ok, "action": action, "limits": list(keys)})

    def limited(name, actual, key, ok_fn, action):
        lim = rules[key]
        row(name, actual, lim, None if lim is None else ok_fn(lim), action, (key,))

    limited("Building coverage (%)", cov, "coverage", lambda lim: cov <= lim + EPS,
            "Reduce the assessed footprint or check the applicable coverage definition.")
    limited("Indicative permeability (%)", perm, "permeable", lambda lim: perm >= lim - EPS,
            "Review hard surfaces and landscaping; the actual surface classification is required.")
    limited("Building height (m)", height, "height", lambda lim: height <= lim + EPS,
            "Review the elevations and the applicable height measurement.")
    limited("Storeys", storeys, "maxStoreys", lambda lim: storeys <= lim, "Check the permitted storeys and product type.")
    ew, ed = W - rules["left"] - rules["right"], D - rules["front"] - rules["rear"]
    row("Overall footprint width (m)", w, ew, w <= ew + EPS,
        f"Reduce the width by {max(0.0, w - ew):.2f} m or review the side setbacks.", ("left", "right"))
    row("Overall footprint depth (m)", d, ed, d <= ed + EPS,
        f"Reduce the depth by {max(0.0, d - ed):.2f} m or review the front and rear setbacks.", ("front", "rear"))
    best, n_fit = _place(parts, W, D, w, d, rules, obs, opt)
    for k in ("front", "rear", "left", "right"):
        row(f"{k.capitalize()} setback (m)", best["clear"][k] if best else None, rules[k],
            bool(best) and best["clear"][k] >= rules[k] - EPS,
            "Adjust the siting or reduce the footprint; check component-specific rules.", (k,))
    row("No-build zones", len(best["hits"]) if best else None, 0, bool(best) and not best["hits"],
        "; ".join(best["hits"]) if best and best["hits"] else ("No valid placement found." if not best else ""), ())
    for r in rows:
        _judge(r, confirmed, meta)
    counts = {s: sum(r["status"] == s for r in rows) for s in ("PASS", "FAIL", "REVIEW", "VERIFY")}
    outcome = ("ACTION_REQUIRED" if counts["FAIL"] else "REVIEW_REQUIRED" if counts["REVIEW"] or counts["VERIFY"]
               or not n_fit else "NO_BREACHES")
    return {"outcome": outcome, "outcome_text": OUTCOMES[outcome], "counts": counts, "has_fit": n_fit > 0,
            "confirmed": confirmed, "rows": rows, "best": best, "area": area, "placements": n_fit,
            "plan": {"name": plan.get("name"), "revision": plan.get("revision"), "measured": bool(plan.get("measured")),
                     "height": height, "storeys": storeys, "width": w, "depth": d},
            "limitations": LIMITATIONS}


def _judge(r: dict, confirmed: bool, meta: dict) -> None:
    if r["ok"] is None:
        r["status"], r["note"] = "VERIFY", "No limit entered: confirm the applicable control."
    elif not confirmed:
        r["status"] = "VERIFY"
        r["note"] = ("Meets the supplied limit, but the lot, limits, no-build zones or plan measurements are not "
                     "confirmed." if r["ok"] else
                     "Breaches the supplied limit; the lot, limits, no-build zones or plan measurements are not confirmed.")
    elif r["ok"]:
        r["status"], r["note"] = "PASS", ""
    else:
        ms = [meta.get(k) or {} for k in r["limits"]]
        firm = bool(ms) and all(m.get("validated") and m.get("on_breach") != "VERIFY" for m in ms)
        r["status"] = "FAIL" if firm else "REVIEW"
        r["note"] = ("Breach of a validated DesignGuard rule." if firm else
                     "Potential breach: the limit is a person's entry or a draft rule, so a professional confirms it.")


def _place(parts, W, D, w, d, rules, obs, opt) -> tuple[dict | None, int]:
    variants = [(False, parts)]
    if opt.get("mirror"):
        variants.append((True, [{**r, "x": w - r["x"] - r["w"]} for r in parts]))
    fixed = opt.get("mode") == "fixed"
    candidates, best_failed = [], None
    for mirrored, vparts in variants:
        if fixed:
            xs, ys = [num(opt.get("x"), "proposed left offset", 0, W)], [num(opt.get("y"), "proposed front offset", 0, D)]
        else:
            xs, ys = [rules["left"], W - rules["right"] - w], [rules["front"], D - rules["rear"] - d]
            for o in obs:
                for r in vparts:
                    xs += [o["x"] - r["x"] - r["w"], o["x"] + o["w"] - r["x"]]
                    ys += [o["y"] - r["y"] - r["d"], o["y"] + o["d"] - r["y"]]
            xs = [x for x in dict.fromkeys(xs) if x >= rules["left"] - EPS and x + w <= W - rules["right"] + EPS]
            ys = [y for y in dict.fromkeys(ys) if y >= rules["front"] - EPS and y + d <= D - rules["rear"] + EPS]
        if len(xs) * len(ys) > 250000:
            raise InputError("Too many placement combinations; use a fixed siting or simplify the geometry.")
        for x in xs:
            for y in ys:
                placed = [{**r, "x": r["x"] + x, "y": r["y"] + y} for r in vparts]
                hits = [f"{r['name']} intersects {o['name']}" for r in placed for o in obs if _overlap(r, o)]
                clear = {"front": y, "rear": D - y - d, "left": x, "right": W - x - w}
                failures = [k for k in clear if clear[k] + EPS < rules[k]]
                c = {"x": x, "y": y, "w": w, "d": d, "mirror": mirrored, "parts": placed, "clear": clear, "hits": hits,
                     "failures": failures, "score": abs(y - rules["front"]) + abs(x - (W - w) / 2)}
                if not hits and not failures:
                    candidates.append(c)
                elif best_failed is None or len(hits) + len(failures) < len(best_failed["hits"]) + len(best_failed["failures"]):
                    best_failed = c
    candidates.sort(key=lambda c: (c["score"], c["mirror"]))
    return (candidates[0] if candidates else best_failed), len(candidates)
