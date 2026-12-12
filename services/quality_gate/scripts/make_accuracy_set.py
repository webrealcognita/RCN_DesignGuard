"""Generate the synthetic test set (fictional) for the Quality Gate AI accuracy check.

    python scripts/make_accuracy_set.py                 # writes services/quality_gate/accuracy/
    python scripts/make_accuracy_set.py --out DIR --seed 20261212

Every sheet is a made-up floor plan drawn as a picture and saved as an image-only PDF page (no text layer, so the AI
has to read the image). Each case is a client markup (red redlines) and the drafter's revised sheet; `expected.json`
is the answer key: the redlines a careful person would log from each markup and whether the revision made each change.
The same seed always gives byte-identical files. No client data: the drawings, names and numbers are all fictional.
"""
import argparse
import io
import json
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

LABEL = "Synthetic test set (fictional)"
SEED = 20261212
DPI = 150
SIZE = (round(297 / 25.4 * DPI), round(210 / 25.4 * DPI))   # A4 landscape at 150 dpi: 1754 x 1240
SCALE = DPI / 25.4 / 100                                    # px per real mm at 1:100
OUT = Path(__file__).resolve().parent.parent / "accuracy"

INK, GREY, WHITE = (25, 25, 25), (110, 110, 110), (255, 255, 255)
RED, FAINT = (214, 28, 32), (242, 176, 176)

# ------------------------------------------------------------------ the fictional plans

GROUND = {
    "title": "GROUND FLOOR PLAN", "sheet": "A101", "box": (160, 150, 1160, 850),
    "walls": [((480, 150), (480, 480)), ((800, 150), (800, 480)), ((160, 480), (1160, 480)),
              ((640, 480), (640, 850)), ((940, 480), (940, 850)), ((940, 660), (1160, 660))],
    "rooms": {"bed1": ("BED 1", (320, 300)), "bed2": ("BED 2", (640, 300)), "study": ("STUDY", (980, 300)),
              "living": ("LIVING", (400, 680)), "kitchen": ("KITCHEN", (790, 600)), "bath": ("BATH", (1050, 565)),
              "laundry": ("LAUNDRY", (1065, 730))},
    "windows": {"W01": ("top", 320, 1200), "W02": ("top", 640, 1500), "W03": ("top", 980, 1800),
                "W04": ("left", 660, 2100), "W05": ("bottom", 400, 1800), "W06": ("bottom", 790, 900),
                "W07": ("right", 565, 600)},
    "doors": {"D01": ("h", 480, 400, 820), "D02": ("h", 480, 720, 820), "D03": ("h", 480, 870, 820),
              "D04": ("v", 940, 600, 720), "D05": ("v", 940, 760, 820)},
    "bench": (660, 700, 920, 740),
}

UPPER = {
    "title": "UPPER FLOOR PLAN", "sheet": "A102", "box": (260, 150, 1060, 750),
    "walls": [((660, 150), (660, 450)), ((260, 450), (1060, 450)), ((820, 450), (820, 750))],
    "rooms": {"bed3": ("BED 3", (460, 300)), "bed4": ("BED 4", (860, 300)), "rumpus": ("RUMPUS", (540, 620)),
              "bath2": ("BATH 2", (940, 620))},
    "windows": {"W11": ("top", 460, 1500), "W12": ("top", 860, 900), "W13": ("bottom", 540, 1800),
                "W14": ("right", 620, 600)},
    "doors": {"D11": ("h", 450, 560, 820), "D12": ("h", 450, 760, 820), "D13": ("v", 820, 560, 720)},
    "bench": None,
}


def _font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.load_default(size=size)   # Pillow's own font: the same on every machine


def _state(layout: dict) -> dict:
    return {"windows": {k: v[2] for k, v in layout["windows"].items()},
            "doors": {k: v[3] for k, v in layout["doors"].items()},
            "rooms": {k: v[0] for k, v in layout["rooms"].items()}}


def _window_geom(layout: dict, wid: str, width_mm: int) -> tuple[tuple, tuple, str]:
    """(gap box, label anchor, label anchor kind) for a window drawn `width_mm` wide."""
    side, at, _ = layout["windows"][wid]
    x0, y0, x1, y1 = layout["box"]
    half = width_mm * SCALE / 2
    if side in ("top", "bottom"):
        y = y0 if side == "top" else y1
        return (at - half, y - 7, at + half, y + 7), (at, y - 22 if side == "top" else y + 22), \
            "ms" if side == "top" else "mt"
    x = x0 if side == "left" else x1
    return (x - 7, at - half, x + 7, at + half), (x - 16 if side == "left" else x + 16, at), \
        "rm" if side == "left" else "lm"


def _door_geom(layout: dict, did: str, width_mm: int) -> dict:
    wall, line, at, _ = layout["doors"][did]
    w = width_mm * SCALE
    if wall == "h":   # swings up into the room above the wall
        hinge = (at - w / 2, line)
        return {"gap": (at - w / 2, line - 3, at + w / 2, line + 3), "leaf": (hinge, (hinge[0], line - w)),
                "arc": ((hinge[0] - w, line - w, hinge[0] + w, line + w), 270, 360),
                "label": (at, line - w - 8), "anchor": "mb", "hinge": hinge, "w": w}
    hinge = (line, at - w / 2)   # swings right into the room beside the wall
    return {"gap": (line - 3, at - w / 2, line + 3, at + w / 2), "leaf": (hinge, (line + w, hinge[1])),
            "arc": ((line - w, hinge[1] - w, line + w, hinge[1] + w), 0, 90),
            "label": (line + 8, at + w / 2 + 6), "anchor": "lt", "hinge": hinge, "w": w}


def _target_box(layout: dict, state: dict, target: tuple) -> tuple:
    """Box a redline cloud goes around: the element and its label."""
    kind, key = target
    if kind == "window":
        gap, (lx, ly), _ = _window_geom(layout, key, state["windows"][key])
        x0, y0, x1, y1 = gap
        return (min(x0, lx - 55) - 10, min(y0, ly - 22) - 10, max(x1, lx + 55) + 10, max(y1, ly + 22) + 10)
    if kind == "door":
        g = _door_geom(layout, key, state["doors"][key])
        hx, hy, w = *g["hinge"], g["w"]
        if layout["doors"][key][0] == "h":
            return (hx - 14, hy - w - 34, hx + w + 14, hy + 12)
        return (hx - 12, hy - 10, hx + w + 12, hy + w + 34)
    if kind == "room":
        _, (cx, cy) = layout["rooms"][key]
        return (cx - 75, cy - 26, cx + 75, cy + 26)
    x0, y0, x1, y1 = layout["bench"]
    return (x0 - 8, y0 - 8, x1 + 8, y1 + 8)


def draw_plan(layout: dict, state: dict, case_no: str, rev: str) -> Image.Image:
    img = Image.new("RGB", SIZE, WHITE)
    d = ImageDraw.Draw(img)
    f_room, f_label, f_small, f_title = _font(26), _font(19), _font(16), _font(22)
    d.rectangle((40, 40, SIZE[0] - 40, SIZE[1] - 40), outline=INK, width=3)
    d.rectangle(layout["box"], outline=INK, width=10)
    for a, b in layout["walls"]:
        d.line((a, b), fill=INK, width=5)
    if layout["bench"]:
        d.rectangle(layout["bench"], outline=GREY, width=2)
        x0, y0, x1, y1 = layout["bench"]
        d.text(((x0 + x1) / 2, (y0 + y1) / 2), "BENCH", font=f_small, fill=GREY, anchor="mm")
    for wid, width in state["windows"].items():
        gap, pos, anchor = _window_geom(layout, wid, width)
        d.rectangle(gap, fill=WHITE)
        x0, y0, x1, y1 = gap
        if x1 - x0 > y1 - y0:
            for y in (y0 + 1, (y0 + y1) / 2, y1 - 1):
                d.line((x0, y, x1, y), fill=INK, width=2)
            d.line((x0, y0, x0, y1), fill=INK, width=2)
            d.line((x1, y0, x1, y1), fill=INK, width=2)
        else:
            for x in (x0 + 1, (x0 + x1) / 2, x1 - 1):
                d.line((x, y0, x, y1), fill=INK, width=2)
            d.line((x0, y0, x1, y0), fill=INK, width=2)
            d.line((x0, y1, x1, y1), fill=INK, width=2)
        d.text(pos, f"{wid} {width}", font=f_label, fill=INK, anchor=anchor)
    for did, width in state["doors"].items():
        g = _door_geom(layout, did, width)
        d.rectangle(g["gap"], fill=WHITE)
        d.line(g["leaf"], fill=INK, width=3)
        box, start, end = g["arc"]
        d.arc(box, start, end, fill=GREY, width=2)
        d.text(g["label"], f"{did} {width}", font=f_small, fill=INK, anchor=g["anchor"])
    for slot, (_, at) in layout["rooms"].items():
        d.text(at, state["rooms"][slot], font=f_room, fill=INK, anchor="mm")
    _title_block(d, layout, case_no, rev, f_title, f_small)
    return img


def _title_block(d: ImageDraw.ImageDraw, layout: dict, case_no: str, rev: str, f_title, f_small) -> None:
    x0, y0, x1, y1 = SIZE[0] - 560, SIZE[1] - 250, SIZE[0] - 40, SIZE[1] - 40
    d.rectangle((x0, y0, x1, y1), outline=INK, width=3)
    for y in (y0 + 52, y0 + 104, y0 + 156):
        d.line((x0, y, x1, y), fill=INK, width=1)
    d.text((x0 + 14, y0 + 26), LABEL.upper(), font=f_title, fill=INK, anchor="lm")
    d.text((x0 + 14, y0 + 78), "SAMPLE HOUSE TYPE A (FICTIONAL)", font=f_small, fill=INK, anchor="lm")
    d.text((x0 + 14, y0 + 130), f"{layout['title']}   SCALE 1:100 @ A4", font=f_small, fill=INK, anchor="lm")
    d.text((x0 + 14, y0 + 183), f"SHEET {layout['sheet']}   REV {rev}   {case_no}", font=f_small, fill=INK,
           anchor="lm")
    if rev != "A":
        d.text((60, SIZE[1] - 64), f"REV {rev}  AMENDED PER CLIENT MARKUP", font=f_small, fill=INK, anchor="lm")


# ------------------------------------------------------------------ redline marks

def _cloud(d: ImageDraw.ImageDraw, box: tuple, colour, width: int = 3, bump: int = 22) -> None:
    """A revision cloud: half-circle bumps around the box, bulging outwards."""
    x0, y0, x1, y1 = box
    sides = (((x0, x1), y0, True, 180, 360), ((x0, x1), y1, True, 0, 180),
             ((y0, y1), x0, False, 90, 270), ((y0, y1), x1, False, -90, 90))
    for (a, b), fixed, horizontal, start, end in sides:
        n = max(2, round((b - a) / bump))
        r = (b - a) / n / 2
        for i in range(n):
            c = a + r * (2 * i + 1)
            cx, cy = (c, fixed) if horizontal else (fixed, c)
            d.arc((cx - r, cy - r, cx + r, cy + r), start, end, fill=colour, width=width)


def _arrow(d: ImageDraw.ImageDraw, start: tuple, end: tuple, colour, width: int = 3) -> None:
    d.line((start, end), fill=colour, width=width)
    _head(d, start, end, colour)


def _head(d: ImageDraw.ImageDraw, before: tuple, tip: tuple, colour) -> None:
    ang = math.atan2(tip[1] - before[1], tip[0] - before[0])
    pts = [tip] + [(tip[0] - 18 * math.cos(ang + s), tip[1] - 18 * math.sin(ang + s)) for s in (0.4, -0.4)]
    d.polygon(pts, fill=colour)


def _curve(d: ImageDraw.ImageDraw, a: tuple, ctrl: tuple, b: tuple, colour, width: int = 3) -> None:
    pts = [((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * ctrl[0] + t * t * b[0],
            (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * ctrl[1] + t * t * b[1]) for t in (i / 30 for i in range(31))]
    d.line(pts, fill=colour, width=width, joint="curve")
    _head(d, pts[-3], pts[-1], colour)


def _nearest_edge(box: tuple, p: tuple) -> tuple:
    x0, y0, x1, y1 = box
    return (min(max(p[0], x0), x1), min(max(p[1], y0), y1))


def _note(img: Image.Image, text: str, at: tuple, style: str, rng: random.Random) -> tuple:
    """Write a redline note with its top-left at `at`; returns the note's box."""
    if style == "faint":
        f = _font(14)
        ImageDraw.Draw(img).text(at, text, font=f, fill=FAINT, anchor="lt")
        x0, y0, x1, y1 = ImageDraw.Draw(img).textbbox(at, text, font=f, anchor="lt")
        return (x0, y0, x1, y1)
    if style == "print":
        f = _font(24)
        ImageDraw.Draw(img).text(at, text, font=f, fill=RED, anchor="lt")
        return ImageDraw.Draw(img).textbbox(at, text, font=f, anchor="lt")
    return _script(img, text, at, rng)


def _script(img: Image.Image, text: str, at: tuple, rng: random.Random) -> tuple:
    """'Handwriting': letters of varying size on a wandering baseline, slanted and rotated."""
    layer = Image.new("RGBA", (40 * len(text) + 60, 110), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x = 20.0
    for ch in text:
        f = _font(rng.randint(27, 33))
        y = 40 + rng.uniform(-4, 4)
        d.text((x, y), ch, font=f, fill=RED + (255,), anchor="ls")
        x += f.getlength(ch) + rng.uniform(-1, 2)
    layer = layer.crop((0, 0, int(x) + 30, 110))
    w, h = layer.size
    shear = 0.32   # italic slant: the top of each letter leans right
    layer = layer.transform((w + int(shear * h), h), Image.Transform.AFFINE, (1, shear, -shear * h, 0, 1, 0),
                            resample=Image.Resampling.BICUBIC)
    layer = layer.rotate(rng.uniform(5, 9), expand=True, resample=Image.Resampling.BICUBIC)
    img.paste(layer, (int(at[0]), int(at[1])), layer)
    box = layer.getbbox() or (0, 0, layer.size[0], layer.size[1])
    return (at[0] + box[0], at[1] + box[1], at[0] + box[2], at[1] + box[3])


def _scribble(d: ImageDraw.ImageDraw, at: tuple, rng: random.Random) -> tuple:
    """A loopy, unreadable scrawl."""
    pts, x, y = [], float(at[0]), float(at[1])
    for i in range(140):
        t = i / 6
        pts.append((x + i * 1.9 + 11 * math.cos(t * 2.3) + rng.uniform(-2, 2),
                    y + 13 * math.sin(t * 3.1) + 5 * math.sin(t * 0.7) + rng.uniform(-2, 2)))
    d.line(pts, fill=RED, width=3, joint="curve")
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return (min(xs), min(ys), max(xs), max(ys))


def draw_mark(img: Image.Image, layout: dict, state: dict, mark: dict, rng: random.Random) -> None:
    d = ImageDraw.Draw(img)
    colour = FAINT if mark.get("style") == "faint" else RED
    target = _target_box(layout, state, mark["target"]) if mark.get("target") else None
    if target and mark.get("cloud", True):
        _cloud(d, target, colour, width=2 if colour == FAINT else 3, bump=14 if colour == FAINT else 22)
    if mark.get("scribble"):
        note = _scribble(d, mark["at"], rng)
    else:
        note = _note(img, mark["text"], mark["at"], mark.get("style", "print"), rng)
    if not target:
        return
    nx0, ny0, nx1, ny1 = note
    start = ((nx0 + nx1) / 2, ny1 + 6) if mark.get("leader") == "down" else \
        ((nx0 + nx1) / 2, ny0 - 6) if mark.get("leader") == "up" else (nx0 - 6, (ny0 + ny1) / 2)
    end = _nearest_edge(target, start)
    if mark.get("curve"):
        ctrl = ((start[0] + end[0]) / 2 + 90, min(start[1], end[1]) - 110)
        _curve(d, start, ctrl, end, colour)
    else:
        _arrow(d, start, end, colour, width=2 if colour == FAINT else 3)


# ------------------------------------------------------------------ the cases

def _r(rid, kind, description, keywords, mark, change=None, revised=None, page=1, wrong_to=None) -> dict:
    return {"id": rid, "page": page, "kind": kind, "description": description, "keywords": keywords, "mark": mark,
            "change": change, "revised": revised, "wrong_to": wrong_to}


CASES = [
    {"id": "c01-clear", "title": "Three clear redlines, all done in the revision", "layouts": [GROUND], "redlines": [
        _r("r1", "clear", "Change window W01 to 1500 mm wide", ["W01", "1500"],
           {"target": ("window", "W01"), "text": "CHANGE W01 TO 1500", "at": (520, 62), "leader": "down"},
           ("windows", "W01", 1500), "done"),
        _r("r2", "clear", "Change door D03 to 870 mm wide", ["D03", "870"],
           {"target": ("door", "D03"), "text": "D03 TO BE 870 WIDE", "at": (1250, 420)},
           ("doors", "D03", 870), "done"),
        _r("r3", "clear", "Rename STUDY to BED 3", ["BED 3"],
           {"target": ("room", "study"), "text": "RENAME STUDY TO BED 3", "at": (1250, 250)},
           ("rooms", "study", "BED 3"), "done"),
    ]},
    {"id": "c02-script", "title": "Slanted handwritten redlines, one missed in the revision", "layouts": [GROUND],
     "redlines": [
        _r("r1", "clear", "Change window W02 to 1800 mm wide", ["W02", "1800"],
           {"target": ("window", "W02"), "text": "W02 to 1800", "at": (860, 30), "style": "script"},
           ("windows", "W02", 1800), "done"),
        _r("r2", "clear", "Change door D01 to 920 mm wide", ["D01", "920"],
           {"target": ("door", "D01"), "text": "D01 make 920", "at": (230, 525), "style": "script",
            "leader": "up"},
           ("doors", "D01", 920), "missed"),
     ]},
    {"id": "c03-faint", "title": "A small, faint redline beside a normal one", "layouts": [GROUND], "redlines": [
        _r("r1", "clear", "Change window W06 to 1200 mm wide", ["W06", "1200"],
           {"target": ("window", "W06"), "text": "W06 TO 1200", "at": (700, 950), "leader": "up"},
           ("windows", "W06", 1200), "done"),
        _r("r2", "clear", "Change door D05 to 870 mm wide", ["D05", "870"],
           {"target": ("door", "D05"), "text": "D05 TO 870", "at": (1000, 930), "style": "faint", "leader": "up"},
           ("doors", "D05", 870), "done"),
    ]},
    {"id": "c04-unclear", "title": "An unclear redline (\"fix this?\" with an arrow)", "layouts": [GROUND],
     "redlines": [
        _r("r1", "unclear", "Unclear note \"fix this?\" pointing at the kitchen", ["fix this"],
           {"target": ("room", "kitchen"), "text": "fix this?", "at": (1240, 640), "style": "script", "cloud": False,
            "curve": True}),
     ]},
    {"id": "c05-conflict", "title": "Two conflicting redlines on one element (W03 1200 vs W03 1500)",
     "layouts": [GROUND], "redlines": [
        _r("r1", "conflict", "Change window W03 to 1200 mm wide", ["W03", "1200"],
           {"target": ("window", "W03"), "text": "W03 TO 1200", "at": (1250, 120)}),
        _r("r2", "conflict", "Change window W03 to 1500 mm wide", ["W03", "1500"],
           {"target": ("window", "W03"), "text": "W03 TO 1500", "at": (700, 62), "cloud": False, "leader": "down"}),
     ]},
    {"id": "c06-illegible", "title": "An illegible scribble", "layouts": [GROUND], "redlines": [
        _r("r1", "illegible", "Illegible scribble at the laundry", ["HWS"],
           {"target": ("room", "laundry"), "scribble": True, "at": (1250, 760)}),
    ]},
    {"id": "c07-two-sheets", "title": "Two sheets, the redline on sheet 2 only", "layouts": [GROUND, UPPER],
     "redlines": [
        _r("r1", "clear", "Change window W12 to 1200 mm wide", ["W12", "1200"],
           {"target": ("window", "W12"), "text": "WIDEN W12 TO 1200", "at": (1150, 62), "leader": "down"},
           ("windows", "W12", 1200), "done", page=2),
     ]},
    {"id": "c08-wrong", "title": "A wrong change (1500 drawn where 1200 was asked)", "layouts": [GROUND],
     "redlines": [
        _r("r1", "clear", "Change window W05 to 1200 mm wide", ["W05", "1200"],
           {"target": ("window", "W05"), "text": "REDUCE W05 TO 1200", "at": (250, 925), "leader": "up"},
           ("windows", "W05", 1200), "wrong", wrong_to=1500),
    ]},
]


# ------------------------------------------------------------------ output

def _pdf(pages: list[Image.Image]) -> bytes:
    """Image-only PDF: one full-page picture per page, no text objects; `invariant` keeps the bytes the same."""
    buf = io.BytesIO()
    pw, ph = landscape(A4)
    c = canvas.Canvas(buf, pagesize=(pw, ph), invariant=1, pageCompression=1)
    c.setTitle(LABEL)
    for img in pages:
        c.drawImage(ImageReader(img), 0, 0, width=pw, height=ph)
        c.showPage()
    c.save()
    return buf.getvalue()


def _sheets(case: dict, seed: int) -> tuple[list[Image.Image], list[Image.Image]]:
    rng = random.Random(f"{seed}:{case['id']}")
    case_no = case["id"].split("-")[0].upper()
    markup, revised = [], []
    for page, layout in enumerate(case["layouts"], start=1):
        state = _state(layout)
        sheet = draw_plan(layout, state, case_no, "A")
        new = json.loads(json.dumps(state))
        for r in case["redlines"]:
            if r["page"] != page:
                continue
            draw_mark(sheet, layout, state, r["mark"], rng)
            if r["change"] and r["revised"] in ("done", "wrong"):
                group, key, value = r["change"]
                new[group][key] = r["wrong_to"] if r["revised"] == "wrong" else value
        markup.append(sheet)
        revised.append(draw_plan(layout, new, case_no, "B"))
    return markup, revised


def answer_key(seed: int) -> dict:
    cases = []
    for c in CASES:
        cases.append({
            "id": c["id"], "title": c["title"], "pages": len(c["layouts"]),
            "markup": f"{c['id']}/markup.pdf", "revised": f"{c['id']}/revised.pdf",
            "redlines": [{k: r[k] for k in ("id", "page", "kind", "description", "keywords")} for r in c["redlines"]],
            "changes": [{"redline_id": r["id"], "revised": r["revised"]} for r in c["redlines"] if r["change"]],
        })
    return {"label": LABEL, "seed": seed, "generator": "services/quality_gate/scripts/make_accuracy_set.py",
            "note": "Fictional drawings made for testing. No client data.", "cases": cases}


def generate(out: Path = OUT, seed: int = SEED) -> list[Path]:
    """Write every case and expected.json under `out`; returns the files written."""
    out.mkdir(parents=True, exist_ok=True)
    written = []
    for c in CASES:
        markup, revised = _sheets(c, seed)
        folder = out / c["id"]
        folder.mkdir(exist_ok=True)
        for name, pages in (("markup.pdf", markup), ("revised.pdf", revised)):
            (folder / name).write_bytes(_pdf(pages))
            written.append(folder / name)
    key = out / "expected.json"
    key.write_text(json.dumps(answer_key(seed), indent=2) + "\n", encoding="utf-8", newline="\n")
    return written + [key]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--seed", type=int, default=SEED)
    a = ap.parse_args()
    files = generate(a.out, a.seed)
    total = sum(f.stat().st_size for f in files)
    print(f"{len(files)} files, {total / 1_000_000:.2f} MB in {a.out}")


if __name__ == "__main__":
    main()
