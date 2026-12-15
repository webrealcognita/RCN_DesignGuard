"""Earthworks: cut, fill and retaining for a house platform on a grid of spot levels (port of V4 terrain.js).

Indicative only: the formation level (RL) is not the finished floor level, perimeter walls are provisional
vertical faces (no engineering), and every rate is an input with its own source. A platform whose wall height is
over the review threshold needs a specialist."""
import math

from .numbers import InputError, num, r2

# key, lower bound, upper bound (the V4 limits)
RATE_BOUNDS: list[tuple[str, float, float]] = [
    ("margin", 0, 5), ("strip", 0, 1), ("reuse", 0, 1), ("yield", 0.1, 2), ("cutRate", 0, 10000),
    ("fillRate", 0, 10000), ("importRate", 0, 10000), ("exportRate", 0, 10000), ("stripRate", 0, 10000),
    ("wallRate", 0, 10000), ("wallLinear", 0, 10000), ("wallThreshold", 0, 2), ("wallMax", 0.1, 10),
    ("drainRate", 0, 10000), ("rockFraction", 0, 1), ("rockRate", 0, 10000), ("swell", 1, 2),
    ("uncertainty", 0, 3), ("platformStep", 0.05, 1),
]
RATE_KEYS = [k for k, _lo, _hi in RATE_BOUNDS]

# The V4 prototype's illustrative values: training only, never a real rate.
TRAINING_RATES = {
    "margin": 0.5, "strip": 0.15, "reuse": 0.8, "yield": 0.9, "cutRate": 35, "fillRate": 30, "importRate": 65,
    "exportRate": 85, "stripRate": 25, "wallRate": 450, "wallLinear": 120, "wallThreshold": 0.35, "wallMax": 1.2,
    "drainRate": 70, "rockFraction": 0, "rockRate": 130, "swell": 1.25, "uncertainty": 0.3, "platformStep": 0.1,
}

NOTES = [
    "Formation RL, not finished floor level. Perimeter walls are provisional vertical faces; no engineered design.",
    "Cut is bank m³; fill/import compacted m³; export loose m³. Topsoil separate; disposal of stripped topsoil "
    "excluded unless included in rate.",
    "No batter grading, driveway, drainage design, wall footing geometry or geotechnical design. Rates are inputs "
    "with their own source.",
]


class Terrain:
    def __init__(self, cfg: dict, fixed: float | None, grid: list[list[float]], W: float, D: float, source: str,
                 mode: str):
        self.cfg, self.fixed, self.g, self.W, self.D = cfg, fixed, grid, W, D
        self.source, self.mode = source, mode
        self.spacing = [W / (len(grid[0]) - 1), D / (len(grid) - 1)]
        flat = [v for row in grid for v in row]
        self.min, self.max = min(flat), max(flat)

    def at(self, x: float, y: float) -> float:
        """Bilinear level at (x, y); rows run from the street to the rear, columns left to right."""
        W, D, g = self.W, self.D, self.g
        if x < -0.00001 or y < -0.00001 or x > W + 0.00001 or y > D + 0.00001:
            raise InputError("A point is outside the elevation grid.")
        cols, rows = len(g[0]), len(g)
        u = max(0.0, min(cols - 1, x / W * (cols - 1)))
        v = max(0.0, min(rows - 1, y / D * (rows - 1)))
        i, j = min(cols - 2, math.floor(u)), min(rows - 2, math.floor(v))
        a, b = u - i, v - j
        return ((1 - b) * ((1 - a) * g[j][i] + a * g[j][i + 1])
                + b * ((1 - a) * g[j + 1][i] + a * g[j + 1][i + 1]))


def prepare(t: dict | None, w, d) -> Terrain | None:
    """The terrain for a lot, or None when terrain is off (the generic fall allowance is used instead)."""
    if not t or t.get("mode") in (None, "", "off"):
        return None
    W, D = num(w, "lot width", 1, 500), num(d, "lot depth", 1, 500)
    g = t.get("grid")
    if (not isinstance(g, list) or not 2 <= len(g) <= 101 or not isinstance(g[0], list)
            or not 2 <= len(g[0]) <= 101 or any(not isinstance(r, list) or len(r) != len(g[0]) for r in g)):
        raise InputError("The elevation grid must be rectangular, 2 to 101 rows and columns.")
    grid = [[num(v, "elevation", -1000, 9000) for v in row] for row in g]
    cfg = {k: num(t.get(k), _label(k), lo, hi) for k, lo, hi in RATE_BOUNDS}
    if cfg["wallThreshold"] > cfg["wallMax"]:
        raise InputError("The wall trigger height is over the specialist review height.")
    fixed = t.get("fixed")
    fixed = None if fixed is None or (isinstance(fixed, str) and not fixed.strip()) else num(
        fixed, "formation RL", -1000, 9000)
    return Terrain(cfg, fixed, grid, W, D, str(t.get("source") or "Unspecified"), str(t["mode"]))


def _label(k: str) -> str:
    return {"margin": "working margin", "strip": "topsoil strip depth", "reuse": "reuse share", "yield": "fill yield",
            "cutRate": "excavation rate", "fillRate": "fill placement rate", "importRate": "imported fill rate",
            "exportRate": "export rate", "stripRate": "topsoil strip rate", "wallRate": "retaining face rate",
            "wallLinear": "retaining linear rate", "wallThreshold": "wall trigger height",
            "wallMax": "specialist review height", "drainRate": "drainage rate", "rockFraction": "rock share",
            "rockRate": "rock premium rate", "swell": "swell factor", "uncertainty": "rate uncertainty",
            "platformStep": "level scan step"}[k]


def _overlaps(a: dict, o: dict) -> bool:
    return a["x"] < o["x"] + o["w"] and a["x"] + a["w"] > o["x"] and a["y"] < o["y"] + o["d"] and a["y"] + a["d"] > o["y"]


def optimize(p: Terrain | None, rect: dict, obs: list[dict] | None = None) -> dict | None:
    """The cheapest formation level for a house rectangle (with its working margin), wall-review options last."""
    if p is None:
        return None
    c = p.cfg
    a = {"x": rect["x"] - c["margin"], "y": rect["y"] - c["margin"],
         "w": rect["w"] + 2 * c["margin"], "d": rect["d"] + 2 * c["margin"]}
    if (a["x"] < 0 or a["y"] < 0 or a["x"] + a["w"] > p.W or a["y"] + a["d"] > p.D
            or any(_overlaps(a, o) for o in obs or [])):
        return {"blocked": True, "reason": "Working platform exceeds parcel or intersects supplied exclusion zone"}
    nx, ny = max(1, math.ceil(a["w"])), max(1, math.ceil(a["d"]))
    cell = a["w"] * a["d"] / (nx * ny)
    zs = [p.at(a["x"] + (i + 0.5) * a["w"] / nx, a["y"] + (j + 0.5) * a["d"] / ny) - c["strip"]
          for j in range(ny) for i in range(nx)]
    edges = []
    for side, length, point in (
            ("front", a["w"], lambda s: (a["x"] + s, a["y"])), ("rear", a["w"], lambda s: (a["x"] + s, a["y"] + a["d"])),
            ("left", a["d"], lambda s: (a["x"], a["y"] + s)), ("right", a["d"], lambda s: (a["x"] + a["w"], a["y"] + s))):
        n = math.ceil(length / 0.5)
        step = length / n
        edges.append({"side": side, "step": step, "samples": [p.at(*point((i + 0.5) * step)) for i in range(n)]})
    lo, hi = min(zs), max(zs)
    step = max(c["platformStep"], (hi - lo) / 80)
    if p.fixed is None:
        levels = [min(hi, lo + i * step) for i in range(max(1, math.ceil((hi - lo) / step) + 1))] + [(lo + hi) / 2]
    else:
        levels = [p.fixed]
    options = [_option(c, a, zs, cell, edges, rl) for rl in levels]
    options.sort(key=lambda o: (o["review"], o["cost"]))
    best = options[0]
    return {**best, "platform": a, "source": p.source, "mode": p.mode, "spacing": p.spacing, "min": p.min,
            "max": p.max, "alternatives": options[:3], "notes": NOTES}


def _option(c: dict, a: dict, zs: list[float], cell: float, edges: list[dict], rl: float) -> dict:
    cut = sum(max(0.0, z - rl) * cell for z in zs)
    fill = sum(max(0.0, rl - z) * cell for z in zs)
    rock = cut * c["rockFraction"]
    soil = cut - rock
    reusable = min(fill, soil * c["reuse"] * c["yield"])
    used_bank = reusable / c["yield"]
    imp = fill - reusable
    exp = (cut - used_bank) * c["swell"]
    strip = a["w"] * a["d"] * c["strip"]
    walls = []
    for e in edges:
        length = face = peak = 0.0
        for z in e["samples"]:
            h = abs(z - rl)
            if h > c["wallThreshold"]:
                length += e["step"]
                face += h * e["step"]
                peak = max(peak, h)
        walls.append({"side": e["side"], "length": r2(length), "face": r2(face), "peak": r2(peak),
                      "cost": r2(face * c["wallRate"] + length * (c["wallLinear"] + c["drainRate"]))})
    wall = sum(w["cost"] for w in walls)
    peak = max(w["peak"] for w in walls)
    breakdown = {"topsoil": strip * c["stripRate"], "excavation": cut * c["cutRate"], "rockPremium": rock * c["rockRate"],
                 "fillPlacement": fill * c["fillRate"], "importSupply": imp * c["importRate"],
                 "exportDisposal": exp * c["exportRate"], "retainingAndDrainage": wall}
    cost = sum(breakdown.values())
    return {"rl": r2(rl), "cut": r2(cut), "fill": r2(fill), "rock": r2(rock), "reuse": r2(reusable),
            "import": r2(imp), "export": r2(exp), "topsoil": r2(strip), "walls": walls, "peak": peak, "cost": r2(cost),
            "breakdown": {k: r2(v) for k, v in breakdown.items()}, "review": peak > c["wallMax"],
            "range": [r2(max(0.0, cost * (1 - c["uncertainty"]))), r2(cost * (1 + c["uncertainty"]))]}
