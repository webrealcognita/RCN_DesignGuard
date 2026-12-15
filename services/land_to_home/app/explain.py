"""Plain-language summaries of a design match: a fixed-text one made here (no AI), and the minimised data the AI
explanation is asked about (no address, client, coordinates or free text)."""
from collections import Counter

LOT_FIELDS = ("width", "depth", "facing", "front", "rear", "left", "right", "coverage", "permeable", "height",
              "maxStoreys", "budget", "bedrooms", "productType")


def _money(v) -> str:
    return f"${v:,.0f}"


def local_summary(result: dict) -> dict:
    rs = result.get("results") or []
    fits = [r for r in rs if r["best"]]
    out = {"headline": "", "points": [], "next_steps": []}
    if not rs:
        out["headline"] = "No designs were matched."
        return out
    if fits:
        top = fits[0]
        b = top["best"]
        out["headline"] = (f"{len(fits)} of {len(rs)} designs fit the supplied limits. Highest ranked: "
                           f"{top['product']['name']}{' (mirrored)' if b['mirrored'] else ''}, indicative build "
                           f"{_money(b['build'])} ({_money(top['range'][0])} to {_money(top['range'][1])}).")
        if b.get("earthworks"):
            e = b["earthworks"]
            out["points"].append(f"Indicative earthworks and retaining for it: {_money(e['cost'])} at formation RL "
                                 f"{e['rl']} (not finished floor level){'; wall height needs specialist review' if e['review'] else ''}.")
        over = [r for r in fits if r["status"] == "OVER_BUDGET"]
        if over:
            out["points"].append(f"{len(over)} fitting design(s) are over the budget.")
        rev = [r for r in fits if r["status"] == "RETAINING_REVIEW"]
        if rev:
            out["points"].append(f"{len(rev)} fitting design(s) need a specialist to review retaining height.")
    else:
        out["headline"] = f"None of the {len(rs)} designs fit the supplied limits."
    reasons = Counter(_reason_kind(f) for r in rs if not r["best"] for f in r["failures"])
    for kind, n in reasons.most_common(4):
        out["points"].append(f"{n} design(s) excluded: {kind}.")
    out["next_steps"] = ["Confirm the lot dimensions, limits and no-build zones against the title and planning controls.",
                         "Have a person check the chosen design's siting before any price or plan is issued."]
    if any("not confirmed" in w for w in result.get("warnings") or []):
        out["next_steps"].insert(0, "The limits are not confirmed: tick them confirmed only after checking each source.")
    return out


def _reason_kind(f: str) -> str:
    for key, label in (("building envelope", "too large for the building envelope"), ("coverage", "site coverage"),
                       ("permeable", "permeable area"), ("Height", "height"), ("storey", "storeys"),
                       ("Product type", "product type"), ("bedrooms", "bedrooms"), ("placement", "no-build zones")):
        if key in f:
            return label
    return "other reasons"


def ai_payload(result: dict) -> dict:
    lot = result.get("lot") or {}
    designs = []
    for i, r in enumerate((result.get("results") or [])[:30], start=1):
        p, b = r["product"], r["best"] or {}
        e = b.get("earthworks") or {}
        designs.append({
            "reference": i, "type": str(p.get("type") or "")[:40],
            **{k: p.get(k) for k in ("width", "depth", "area", "height", "storeys", "beds")},
            "status": r["status"], "failures": [f[:300] for f in r["failures"]][:12],
            "coverage": r["coverage"], "permeability": r["permeability"],
            "build": b.get("build"), "score": b.get("score"), "solar": b.get("solar"), "mirrored": b.get("mirrored"),
            "earthworks_cost": e.get("cost"), "retaining_review": bool(e.get("review")),
        })
    return {"lot": {k: lot.get(k) for k in LOT_FIELDS},
            "limits_confirmed": not any("not confirmed" in w for w in result.get("warnings") or []),
            "terrain": any((r["best"] or {}).get("earthworks") for r in result.get("results") or []),
            "designs": designs}
