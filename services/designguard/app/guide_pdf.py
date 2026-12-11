"""A compliance guide printed back in the compliance team's own format: their tables, column headings, merged
item / principle / reference cells and Review Status boxes, landscape A4, a few pages. DesignGuard's R-Codes check
is one short line under each figure; a Review Status box is ticked only from a named reviewer's decision.
The long comparison report is guide_report.py."""
import io
import os
import re
from datetime import datetime
from xml.sax.saxutils import escape

import reportlab
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Flowable, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .guides import TEXT_COL, _key_unit

FONT, BOLD = "DGSans", "DGSans-Bold"   # Bitstream Vera (ships with reportlab): has ≤, ², °, × unlike Helvetica
TITLE_C, BAR_C, HEAD_C, ITEM_C, LIGHT_C = "#1E4D33", "#24503A", "#1B3A2B", "#1F3D2D", "#E6F0E8"
INK, MUTED, GRID_C, PALE = "#13261C", "#5B6B61", "#A9B8AE", "#D3E2D7"
RESULT_C = {"ok": "#1E7A46", "bad": "#B42318", "warn": "#B54708", "muted": "#5B6B61"}
PAGE_W = landscape(A4)[0]
WIDTH = 273   # mm between the margins
STATUSES = ("Meets requirement", "Needs review", "N/A")
_PER_CODE_RE = re.compile(r"\s*\b(R-?(?:MD)?\d+(?:\.\d)?)\s*:\s*")
_TABLE_NO_RE = re.compile(r"^Table\s+(\d+)", re.I)
_STATUS_RE = re.compile(r"review\s+status", re.I)


def _fonts() -> None:
    if FONT in pdfmetrics.getRegisteredFontNames():
        return
    d = os.path.join(os.path.dirname(reportlab.__file__), "fonts")
    pdfmetrics.registerFont(TTFont(FONT, os.path.join(d, "Vera.ttf")))
    pdfmetrics.registerFont(TTFont(BOLD, os.path.join(d, "VeraBd.ttf")))
    pdfmetrics.registerFontFamily(FONT, normal=FONT, bold=BOLD, italic=FONT, boldItalic=BOLD)


def _style(name, size, bold=False, color=INK, center=False, leading=None) -> ParagraphStyle:
    return ParagraphStyle(name, fontName=BOLD if bold else FONT, fontSize=size, leading=leading or size * 1.25,
                          textColor=colors.HexColor(color), alignment=TA_CENTER if center else 0)


def _styles() -> dict:
    return {"title": _style("t", 15, True, TITLE_C, leading=19), "legend": _style("l", 6.6, color=MUTED),
            "bar": _style("b", 8.4, True, "#FFFFFF"), "head": _style("h", 7.2, True, "#FFFFFF", True),
            "head_l": _style("hl", 7.2, True, "#FFFFFF"), "item": _style("i", 7.3, True, "#FFFFFF"),
            "sub": _style("s", 7, True), "val": _style("v", 7.2, True, center=True), "body": _style("bd", 6.5),
            "ref": _style("r", 6.5, True, TITLE_C), "note": _style("n", 6.6)}


def _split(text: str) -> tuple[str, str]:
    """"Street Setbacks (minimum)" -> ("Street Setbacks", "(minimum)")."""
    m = re.match(r"^(.*?\S)\s*(\([^()]*(?:\([^()]*\)[^()]*)*\))\s*$", text or "", re.S)
    return (m.group(1), m.group(2)) if m else (text or "", "")


def _p(text, st) -> Paragraph:
    return Paragraph(escape(str(text or "")), st)


def _lead(text: str, st: ParagraphStyle, small: str, small_color: str = MUTED) -> Paragraph:
    """Bold-ish lead text and a small parenthetical under it, as the guides print "1.0m / (R15 & R25)"."""
    main, paren = _split(text)
    out = escape(main)
    if paren:
        out += f"<br/><font name='{FONT}' size='{small}' color='{small_color}'>{escape(paren)}</font>"
    return Paragraph(out, st)


def _fig(v: float, unit: str) -> str:
    return f"{v:g}{'m²' if unit == 'm2' else unit or ''}"


def result_line(row: dict, code: str) -> tuple[str, str] | None:
    """DesignGuard's check of one figure, in a few words, and its colour key; None for a text checklist cell."""
    res = (row.get("results") or {}).get(code)
    dec = ((row.get("review") or {}).get(code) or {}).get("decision")
    if not res:
        return None
    if dec == "correct":
        return f"Corrected (guide: {(row['values'].get(code) or '-')[:18]})", "ok"
    if dec == "accept":
        return "Accepted", "ok"
    if dec == "not_applicable":
        return "Not applicable", "muted"
    unit = res.get("unit") or _key_unit(row.get("key")) or ""   # a range in the guide has no unit of its own
    ref = f"R-Codes {_fig(res['rcodes'], unit)}" if res.get("rcodes") is not None else None
    s = res["status"]
    if s == "match":
        return "Matches R-Codes", "ok"
    if s == "mismatch":
        return ref or "Differs from R-Codes", "bad"
    if s == "source_needed":
        return (f"{ref} · check source" if ref else "Check the cited source"), "warn"
    if s in ("needs_judgement", "not_in_reference"):
        return (f"{ref} · judgement" if ref else "Needs judgement"), "muted"
    return None


def review_status(row: dict) -> tuple[str | None, str]:
    """Which Review Status box to tick, and who decided: Meets requirement / N/A only when a named reviewer has
    decided every checked figure of the row, otherwise Needs review. None when the row has nothing checked."""
    decs = [((row.get("review") or {}).get(c) or {}) for c in (row.get("results") or {})]
    if not decs:
        return None, ""
    if any(not d.get("decision") for d in decs):
        return "Needs review", ""
    who = f"{', '.join(dict.fromkeys(d['by'] for d in decs))} · {max(d['on'] for d in decs)}"
    return ("N/A" if all(d["decision"] == "not_applicable" for d in decs) else "Meets requirement"), who


class Checks(Flowable):
    """The guide's three Review Status boxes, one ticked (or none), with the deciding reviewer under them."""
    STEP = 7.6

    def __init__(self, ticked: str | None, who: str = ""):
        super().__init__()
        self.ticked, self.who = ticked, who
        self.height = 3 * self.STEP + (6.5 if who else 0)

    def wrap(self, aw, ah):
        self.width = aw
        return aw, self.height

    def draw(self):
        c, y = self.canv, self.height - 6
        for label in STATUSES:
            on = label == self.ticked
            c.setLineWidth(0.5)
            c.setStrokeColor(colors.HexColor(INK))
            c.setFillColor(colors.HexColor(ITEM_C) if on else colors.white)
            c.rect(0, y, 5.4, 5.4, fill=1, stroke=1)
            if on:
                c.setStrokeColor(colors.white)
                c.setLineWidth(0.9)
                path = c.beginPath()
                path.moveTo(1.1, y + 2.9)
                path.lineTo(2.4, y + 1.4)
                path.lineTo(4.6, y + 4.4)
                c.drawPath(path, stroke=1, fill=0)
            c.setFillColor(colors.HexColor(INK))
            c.setFont(BOLD if on else FONT, 6)
            c.drawString(8, y + 0.7, label)
            y -= self.STEP
        if self.who:
            text = self.who
            while text and pdfmetrics.stringWidth(text, FONT, 5.4) > self.width:
                text = text[:-2] + "…"
            c.setFont(FONT, 5.4)
            c.setFillColor(colors.HexColor(MUTED))
            c.drawString(0, y + 2.2, text)


def _value(row: dict, code: str, st: dict) -> Paragraph:
    """A Deemed-to-Comply cell: the guide's figure (or the reviewer's correction) and the R-Codes check under it."""
    dec = (row.get("review") or {}).get(code) or {}
    raw = dec["value"] if dec.get("decision") == "correct" and dec.get("value") else (row["values"].get(code) or "")
    main, paren = _split(raw)
    parts = _PER_CODE_RE.split(main)
    if len(parts) > 1:   # "R15: 580m² R25: 300m²" -> one line per code, code in bold
        lines = [escape(parts[0])] if parts[0].strip() else []
        lines += [f"<b>{escape(parts[i])}:</b> <font name='{FONT}'>{escape(parts[i + 1].strip())}</font>"
                  for i in range(1, len(parts) - 1, 2)]
        out = "<br/>".join(lines)
    else:
        out = escape(main)
    if paren:
        out += f"<br/><font name='{FONT}' size='5.7' color='{MUTED}'>{escape(paren)}</font>"
    line = result_line(row, code)
    if line:
        out += f"<br/><font name='{FONT}' size='5.6' color='{RESULT_C[line[1]]}'>{escape(line[0])}</font>"
    return Paragraph(out, st["val"])


def _spans(rows: list[dict], keys: tuple[str, ...]) -> list[tuple[int, int]]:
    """(first, last) row index of each run of 2+ rows with the same `keys` values (one merged cell)."""
    runs, start = [], 0
    for i in range(1, len(rows) + 1):
        if i == len(rows) or any(rows[i].get(k) != rows[start].get(k) for k in keys):
            if i - 1 > start:
                runs.append((start, i - 1))
            start = i
    return runs


def _merge(data: list, style: list, rows: list[dict], top: int, cols: dict[int, tuple[str, ...]]) -> None:
    """Merge a column's cells down runs of rows that repeat it, as the guides print an item over its sub-rows."""
    for col, keys in cols.items():
        for a, b in _spans(rows, keys):
            style.append(("SPAN", (col, a + top), (col, b + top)))
            for j in range(a + 1, b + 1):
                data[j + top][col] = ""


def _base_style(head_rows: int, n_rows: int) -> list:
    """Row 0 is the table's title bar, rows 1..head_rows its column headings (all repeated on a new page)."""
    last = head_rows + n_rows
    return [("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor(GRID_C)), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("SPAN", (0, 0), (-1, 0)), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(BAR_C)),
            ("TOPPADDING", (0, 0), (-1, 0), 4.5), ("BOTTOMPADDING", (0, 0), (-1, 0), 4.5),
            ("BACKGROUND", (0, 1), (-1, head_rows), colors.HexColor(HEAD_C)),
            ("BACKGROUND", (0, head_rows + 1), (0, last), colors.HexColor(ITEM_C)),
            ("BACKGROUND", (1, head_rows + 1), (1, last), colors.HexColor(LIGHT_C)),
            ("LEFTPADDING", (0, 0), (-1, -1), 3.5), ("RIGHTPADDING", (0, 0), (-1, -1), 3.5),
            ("TOPPADDING", (0, 1), (-1, -1), 3), ("BOTTOMPADDING", (0, 1), (-1, -1), 3)]


def _code_table(title: str, lay: dict, rows: list[dict], codes: list[str], st: dict) -> Table:
    header = lay.get("header") or []
    idx = lay.get("col_index") or {}
    last = max(idx.values()) if idx else 1 + len(codes)

    def name(i, default):
        return header[i] if len(header) > i and header[i] else default

    heads = lay.get("columns") or {}
    group = lay.get("group") or (header[2] if len(header) > 2 and header[2] and header[2] not in heads.values()
                                 else "Deemed-to-Comply")
    n = len(codes)
    principle_w = min(60, max(36, 138 - 29 * n))
    widths = [35, 34] + [(138 - principle_w) / n] * n + [principle_w, 34, 32]
    top = [_p(name(0, "Compliance Item"), st["head_l"]), _p(name(1, "Sub-Requirement"), st["head_l"]),
           _p(group, st["head"])] + [""] * (n - 1) + [_p(name(last + 1, "Design Principles"), st["head"]),
                                                     _p(name(last + 2, "Reference"), st["head"]),
                                                     _p(name(last + 3, "Review Status"), st["head"])]
    second = ["", ""] + [_lead(heads.get(c, c), st["head"], "5.6", PALE) for c in codes] + ["", "", ""]
    data = [[_p(title, st["bar"])] + [""] * (len(widths) - 1), top, second]
    style = _base_style(2, len(rows))
    for col in (0, 1, n + 2, n + 3, n + 4):
        style.append(("SPAN", (col, 1), (col, 2)))
    style.append(("SPAN", (2, 1), (n + 1, 1)))
    for i, r in enumerate(rows):
        present = [c for c in codes if c in r["values"]]
        merged = n > 1 and present == codes and r["values"].get(codes[0]) and not any(r["values"].get(c) for c in codes[1:])
        vals = [_value(r, c, st) if c in r["values"] and (not merged or c == codes[0]) else "" for c in codes]
        if merged:
            style.append(("SPAN", (2, i + 3), (n + 1, i + 3)))
        data.append([_lead(r.get("item"), st["item"], "5.8", PALE), _p(r.get("sub"), st["sub"]), *vals,
                     _p(r.get("principle"), st["body"]), _p(r.get("reference"), st["ref"]), Checks(*review_status(r))])
    _merge(data, style, rows, 3, {0: ("item",), n + 2: ("item", "principle"), n + 3: ("item", "reference")})
    t = Table(data, colWidths=[w * mm for w in widths], repeatRows=3)
    t.setStyle(TableStyle(style))
    return t


def _text_table(title: str, lay: dict, rows: list[dict], st: dict) -> Table:
    header = lay.get("header") or []
    defaults = ("Compliance Topic", "Applicable Context", "Key Rule / Requirement", "Drafting & Design Action Required",
                "Policy Reference", "Review Status")
    heads = [header[i] if len(header) > i and header[i] else d for i, d in enumerate(defaults)]
    widths = [37, 42, 66, 62, 34, 32]
    data = [[_p(title, st["bar"])] + [""] * 5, [_p(h, st["head_l"]) for h in heads]]
    for r in rows:
        data.append([_lead(r.get("item"), st["item"], "5.8", PALE), _p(r.get("sub"), st["sub"]),
                     _p(r["values"].get(TEXT_COL), st["body"]), _p(r.get("principle"), st["body"]),
                     _p(r.get("reference"), st["ref"]), Checks(*review_status(r))])
    t = Table(data, colWidths=[w * mm for w in widths], repeatRows=2)
    t.setStyle(TableStyle(_base_style(1, len(rows))))
    return t


def _matrix_table(title: str, lay: dict, rows: list[dict], st: dict) -> Table:
    """A side-by-side table as the guide prints it: one row per place, one column per topic, one status per place."""
    header = lay.get("header") or []
    topics = lay.get("topics") or list(dict.fromkeys(r["sub"] for r in rows))
    context = any(r.get("context") for r in rows)
    places: dict[tuple, list[dict]] = {}
    for r in rows:
        places.setdefault((r["item"], r.get("context") or ""), []).append(r)
    fixed = 36 + (40 if context else 0) + 32
    text = [max(20, sum(len(r["values"].get(TEXT_COL) or "") for r in rows if r["sub"] == t) / len(places))
            for t in topics]   # wider columns for the topics with more to say: fewer wrapped lines, shorter rows
    widths = [36] + ([40] if context else []) + [(WIDTH - fixed) * w / sum(text) for w in text] + [32]
    heads = [header[0] if header else "Place"] + ([header[1] if len(header) > 1 else "Context"] if context else []) \
        + topics + [header[-1] if header and _STATUS_RE.search(header[-1]) else "Review Status"]
    data = [[_p(title, st["bar"])] + [""] * (len(widths) - 1), [_p(h, st["head_l"]) for h in heads]]
    for (place, ctx), cells in places.items():
        by_topic = {r["sub"]: r for r in cells}
        both = {"results": {r["id"]: r["results"][TEXT_COL] for r in cells if (r.get("results") or {}).get(TEXT_COL)},
                "review": {r["id"]: r["review"][TEXT_COL] for r in cells if (r.get("review") or {}).get(TEXT_COL)}}
        data.append([_p(place, st["item"])] + ([_p(ctx, st["sub"])] if context else [])
                    + [_p((by_topic.get(t) or {}).get("values", {}).get(TEXT_COL), st["body"]) for t in topics]
                    + [Checks(*review_status(both))])
    t = Table(data, colWidths=[w * mm for w in widths], repeatRows=2)
    style = _base_style(1, len(places))
    if not context:   # the light second column is a topic here, not the place's context
        style = [s for s in style if not (s[0] == "BACKGROUND" and s[1][0] == 1 and s[2][0] == 1)]
    t.setStyle(TableStyle(style))
    return t


def _kind(rows: list[dict]) -> str:
    if all(r.get("matrix") for r in rows):
        return "matrix"
    return "text" if all(set(r["values"]) == {TEXT_COL} for r in rows) else "code"


def _groups(guide: dict, code: str | None) -> list[tuple[dict, list[dict], str]]:
    """(layout, rows, kind: code / text / matrix) per table, in the guide's order; `code` keeps only that column."""
    layouts = {(l.get("title") or ""): l for l in guide.get("layout") or []}
    order: dict[str, list[dict]] = {}
    for r in guide.get("rows", []):
        key = r.get("table") or ("\x00matrix" if r.get("matrix") else "\x00text" if set(r["values"]) == {TEXT_COL} else "")
        order.setdefault(key, []).append(r)
    out = []
    for key, rows in order.items():
        kind = _kind(rows)
        if code:
            rows = rows if (kind != "code" and code == TEXT_COL) else [r for r in rows if kind == "code" and code in r["values"]]
        if rows:
            out.append((layouts.get(key, {"title": None}), rows, kind))
    return out


def _fallback_title(n: int, kind: str, codes: list[str]) -> str:
    return f"Table {n} - " + {"text": "Local rules and drafting reminders", "matrix": "Side-by-side comparison"}.get(
        kind, f"{' / '.join(codes)} Density Codes")


def guide_pdf(guide: dict, generated_by: str, code: str | None = None) -> bytes:
    """The guide in its own format with DesignGuard's check; `code` limits it to one column."""
    _fonts()
    st = _styles()
    doc_title = guide.get("doc_title") or guide["name"]
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=12 * mm, rightMargin=12 * mm, topMargin=11 * mm,
                            bottomMargin=13 * mm, title=f"{doc_title}{f' ({code})' if code else ''}")
    stamp = datetime.now().strftime("%Y-%m-%d %H:%M")

    def footer(c, d):
        c.saveState()
        c.setFont(FONT, 6.2)
        c.setFillColor(colors.HexColor(MUTED))
        c.drawString(12 * mm, 6.5 * mm, f"{doc_title}{f' ({code})' if code else ''} · edition {guide.get('edition', 1)} · "
                     f"generated by RCN DesignGuard on {stamp} for {generated_by or '-'}")
        c.drawRightString(PAGE_W - 12 * mm, 6.5 * mm, f"Page {d.page}")
        c.restoreState()

    state = guide.get("state") or "WA"
    check = ("DesignGuard's check against R-Codes Volume 1." if state == "WA" else
             f"DesignGuard's reading; no reference figures are loaded for {state} yet, so each needs a reviewer's call.")
    story = [_p(doc_title + (f" ({code})" if code else ""), st["title"]),
             _p(f"Under each figure: {check} A Review Status box is ticked only from a named reviewer's decision; "
                "DesignGuard does not approve guides or drawings.", st["legend"]),
             Spacer(1, 2.5 * mm)]
    codes_all = [c for c in guide.get("codes", []) if c != TEXT_COL]
    prev_no = None
    for n, (lay, rows, kind) in enumerate(_groups(guide, code), start=1):
        codes = [code] if code and kind == "code" else [c for c in codes_all if any(c in r["values"] for r in rows)]
        title = lay.get("title") or _fallback_title(n, kind, codes)
        m = _TABLE_NO_RE.match(title)
        table = {"text": _text_table, "matrix": _matrix_table}[kind](title, lay, rows, st) if kind != "code" \
            else _code_table(title, lay, rows, codes, st)
        if prev_no is not None and m and m.group(1) != prev_no:   # a new table number starts like the guide's page 3
            story.append(KeepTogether([_p(f"{doc_title} (Continued)", st["title"]), Spacer(1, 2 * mm), table]))
        else:
            story.append(table)
        prev_no = m.group(1) if m else prev_no
        if lay.get("note"):
            story += [Spacer(1, 1.5 * mm), Paragraph(f"<b>Drafting Note:</b> {escape(lay['note'])}", st["note"])]
        story.append(Spacer(1, 4 * mm))
    for t in guide.get("tables_not_read") or []:
        story.append(_p(f"Not included, could not be read from the PDF: {t}.", st["legend"]))
    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()
