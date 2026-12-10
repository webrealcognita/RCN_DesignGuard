"""A state's compliance guide, generated from its rule library (one source of truth).

The guide lists the rules in rules/states/<STATE>.json plus the national (NCC) rules that apply in every state, with
the figure (or a table by density code / zone), clause, source and review status. Corrections go through rule versions
on the rule page; the guide and its PDF always show the current rules. Nothing here calls a design compliant.
"""
import io
from datetime import datetime
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from . import measures, rule_fields, rules, value_table
from .config import RULES_DIR, STATES
from .guide_report import FOOTER, MIDNIGHT, TEAL, TEAL_SOFT

KEY_LABEL = {"density_code": "Density code", "zone": "Zone", "building_type": "Building type",
             "building_class": "Building class", "overlays_any": "Overlay", "council": "Council", "estate": "Estate",
             "client": "Client", "suburb": "Suburb", "state": "State"}
STATUSES = ("validated", "draft", "stale")
CELL_FONT, CELL_SIZE = "Helvetica", 7.4
# The Rule column fits the longest rule ID on one line (IDs have no spaces to wrap at); the room comes out of the
# Requirement column. Past the maximum (IDs of 30+ characters) the ID wraps.
ID_COL_MIN, ID_COL_MAX = 40 * mm, 62 * mm
CELL_PADDING = 12   # points: reportlab's default 6 left + 6 right


def _library(state: str) -> dict | None:
    f = RULES_DIR / "states" / f"{state}.json"
    return rules._read(f)[0] if f.exists() else None


def _num(v) -> str:
    return f"{v:g}" if isinstance(v, (int, float)) else str(v)


def _requirement(r: dict) -> str:
    t, u = r.get("type"), measures.unit(r.get("measure") or "")
    word = "min." if str(t).startswith("min") else "max."
    if t in ("min", "max") and r.get("value_table"):
        keys = dict.fromkeys(k for row in r["value_table"]["rows"] for k in row["when"])
        return f"{word} by {' and '.join(measures.label(k).lower() for k in keys)} (table)"
    if t in ("min", "max") and r.get("value_by"):
        return f"{word} by {KEY_LABEL.get(r['value_by']['key'], r['value_by']['key']).lower()} (table)"
    if t in ("min", "max"):
        return f"{word} {_num(r.get('value'))} {u}".strip() if r.get("value") is not None else f"{word} (no figure yet)"
    if t in ("min_expr", "max_expr"):
        return f"{word} {r.get('expr_label') or r.get('expr')}"
    if t == "required":
        return f"{measures.label(r['measure'])} documented"
    if t == "text_present":
        return r.get("requirement") or "Shown on drawings"
    return "-"


def _table(r: dict) -> list[dict] | None:
    if r.get("value_table"):
        return [{"key": value_table.row_text(row), "value": row["value"],
                 "text": value_table.value_text(row, r.get("measure") or ""), "verify": row.get("on_breach") == "VERIFY",
                 "firm": row.get("firm")}
                for row in r["value_table"]["rows"]]
    vb = r.get("value_by")
    if not vb:
        return None
    u = measures.unit(r.get("measure") or "")
    return [{"key": k, "value": v, "text": f"{_num(v)} {u}".strip()} for k, v in vb["values"].items()]


def _value_text(key: str, v) -> str:
    if key == "building_type":
        return str(v).replace("-", " ").capitalize()
    return f"Class {v}" if key == "building_class" else str(v)


def _applies(r: dict) -> str:
    aw = r.get("applies_when") or {}
    return "; ".join(f"{KEY_LABEL.get(k, k)}: {', '.join(_value_text(k, x) for x in v)}" for k, v in aw.items()) or "All"


def _in_state(r: dict, state: str) -> bool:
    """A national rule limited to some states (applies_when.state) belongs only in those states' guides."""
    pats = (r.get("applies_when") or {}).get("state")
    return not pats or any(rule_fields.matches(state, p) for p in pats)


def _status(r: dict) -> tuple[str, str]:
    if r.get("stale"):
        return "stale", f"Needs re-verification: {r.get('stale_reason')}"
    if r.get("validated"):
        by, on = r.get("validated_by"), str(r.get("validated_on") or "")[:10]
        return "validated", f"Validated by {by} on {on}" if by else "Validated"
    return "draft", "Draft (not validated by a qualified reviewer)"


def _entry(r: dict, section: str) -> dict:
    status, status_text = _status(r)
    m = r.get("measure")
    return {"section": section, "library_id": r.get("library_id"), "id": r["id"], "title": r.get("title") or r["id"],
            "type": r.get("type"), "measure": m, "measure_label": measures.label(m) if m else None,
            "unit": measures.unit(m) if m else None, "requirement": _requirement(r),
            "table_key": "value_table" if r.get("value_table") else (r.get("value_by") or {}).get("key"), "table": _table(r), "applies": _applies(r),
            "clause": r.get("clause"), "source": r.get("source_ref"), "status": status, "status_text": status_text,
            "open_version": bool(r.get("open_version")), "on_breach_verify": r.get("on_breach") == "VERIFY",
            "explanation": r.get("explanation"), "corrective_action": r.get("corrective_action")}


def _counts(entries: list[dict]) -> dict:
    return {"rules": len(entries), **{s: sum(e["status"] == s for e in entries) for s in STATUSES}}


def _rules(state: str, all_rules: list[dict]) -> tuple[list[dict], list[dict]]:
    live = [r for r in all_rules if not r.get("archived") and not rules._pending_only(r)]
    own = [_entry(r, "state") for r in live if r.get("layer") == "state" and r.get("library_id") == state]
    national = [_entry(r, "national") for r in live if r.get("layer") == "national" and _in_state(r, state)]
    return own, national


def state_guides() -> list[dict]:
    """Every state and territory, with how many rules its guide has and how many are validated."""
    all_rules = rules.load_all()
    out = []
    for code, name in sorted(STATES.items()):
        lib = _library(code)
        own, _ = _rules(code, all_rules)
        out.append({"state": code, "name": name, "library": lib, "counts": _counts(own)})
    return out


def state_guide(state: str) -> dict:
    """The guide for one state; LookupError for an unknown state."""
    state = state.upper()
    if state not in STATES:
        raise LookupError(f"Unknown state {state}.")
    own, national = _rules(state, rules.load_all())
    return {"state": state, "name": STATES[state], "library": _library(state), "rules": own, "national": national,
            "counts": _counts(own), "national_counts": _counts(national)}


def _p(text, style):
    return Paragraph(escape(str(text if text not in (None, "") else "-")).replace("\n", "<br/>"), style)


def _id_col_width(entries: list[dict]) -> float:
    w = max((stringWidth(e["id"], CELL_FONT, CELL_SIZE) for e in entries), default=0) + CELL_PADDING
    return min(max(w, ID_COL_MIN), ID_COL_MAX)


def _verify_note(t: dict, u: str | None) -> str:
    if not t.get("verify"):
        return ""
    firm = f"; under {_num(t['firm'])} {u or ''}".rstrip() + " is a shortfall" if t.get("firm") is not None else ""
    return f" (short of it: VERIFY{firm})"


def _requirement_text(e: dict) -> str:
    if not e["table"]:
        return e["requirement"]
    if e["table_key"] == "value_table":
        rows = "\n".join(f"{t['key']}: {t['text']}" + _verify_note(t, e["unit"]) for t in e["table"])
        return f"{e['requirement'].removesuffix(' (table)')}:\n{rows}"
    label = KEY_LABEL.get(e["table_key"], e["table_key"])
    rows = "   ".join(f"{t['key']}: {t['text']}" for t in e["table"])
    return f"{e['requirement'].split(' by ')[0]} by {label.lower()}:\n{rows}"


def _source_text(e: dict) -> str:
    s = e["source"]
    src = f"\nSource: {s['title']} ({s['edition']}), {s['status']}" if s else "\nSource: not linked"
    return f"{e['clause'] or 'No clause recorded'}{src}"


def state_guide_pdf(guide: dict, generated_by: str) -> bytes:
    buf = io.BytesIO()
    page_w, _ = landscape(A4)
    title = f"{guide['name']} compliance guide"
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=12 * mm, rightMargin=12 * mm, topMargin=12 * mm,
                            bottomMargin=14 * mm, title=title)
    ss = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=ss["Title"], fontSize=16, leading=19, alignment=0, textColor=MIDNIGHT, spaceAfter=2)
    h2 = ParagraphStyle("h2", parent=ss["Heading2"], fontSize=11, leading=14, textColor=TEAL, spaceBefore=8)
    small = ParagraphStyle("s", parent=ss["Normal"], fontSize=8, leading=10, textColor=colors.HexColor("#4A5866"))
    cell = ParagraphStyle("c", parent=ss["Normal"], fontName=CELL_FONT, fontSize=CELL_SIZE, leading=9.1)
    cellb = ParagraphStyle("cb", parent=cell, fontName="Helvetica-Bold")
    head = ParagraphStyle("hd", parent=cellb, textColor=colors.white)

    def footer(c, d):
        c.saveState()
        c.setFont("Helvetica", 7)
        c.setFillColor(colors.HexColor("#6B7785"))
        c.drawString(12 * mm, 7 * mm, FOOTER)
        c.drawRightString(page_w - 12 * mm, 7 * mm, f"Page {d.page}")
        c.restoreState()

    lib, n = guide["library"] or {}, guide["counts"]
    s = [Paragraph(escape(title), h1),
         _p(f"RCN DesignGuard   |   Generated {datetime.now().strftime('%Y-%m-%d %H:%M')} by {generated_by or '-'}"
            f"   |   From the rule library as it stands now", small), Spacer(1, 3 * mm)]
    info = [("State", f"{guide['name']} ({guide['state']})"),
            ("Rule library", f"{lib.get('name', 'None yet')}, version {lib.get('version', '-')}, {lib.get('status', '-')}"),
            ("State rules", f"{n['rules']}: {n['validated']} validated, {n['draft']} draft, {n['stale']} to re-verify"),
            ("National rules", f"{guide['national_counts']['rules']} (NCC; apply in every state, check state variations)")]
    rows = [[_p(info[i][0], cellb), _p(info[i][1], cell), _p(info[i + 1][0], cellb), _p(info[i + 1][1], cell)]
            for i in range(0, len(info), 2)]
    it = Table(rows, colWidths=[30 * mm, 106 * mm, 30 * mm, 107 * mm])
    it.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9AA5B1")),
                            ("BACKGROUND", (0, 0), (0, -1), TEAL_SOFT), ("BACKGROUND", (2, 0), (2, -1), TEAL_SOFT),
                            ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    s += [it, Spacer(1, 2 * mm),
          _p("Each rule's figure, clause and source come from the official document named. Draft rules are candidates "
             "until a qualified reviewer validates them; DesignGuard reports a draft rule's breach as REVIEW, never as a "
             "confirmed breach. Corrections are made on the rule page in DesignGuard, then this guide is generated again.",
             small)]
    id_w = _id_col_width(guide["rules"] + guide["national"])   # same width in both tables
    cols = [id_w, 30 * mm, 86 * mm - (id_w - ID_COL_MIN), 24 * mm, 63 * mm, 30 * mm]   # 273 mm in total

    def section(heading: str, entries: list[dict], empty: str):
        s.append(Paragraph(escape(heading), h2))
        if not entries:
            s.append(_p(empty, small))
            return
        data = [[Paragraph(h, head) for h in ("Rule", "Item", "Requirement", "Applies to", "Clause / source", "Status")]]
        for e in entries:
            status = e["status_text"] + ("\nChange pending review" if e["open_version"] else "")
            ml = e["measure_label"]
            item = e["title"] + (f"\n({ml})" if ml and ml.lower() not in e["title"].lower() else "")
            data.append([_p(e["id"], cell), _p(item, cell), _p(_requirement_text(e), cell), _p(e["applies"], cell),
                         _p(_source_text(e), cell), _p(status, cell)])
        t = Table(data, colWidths=cols, repeatRows=1)
        t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), MIDNIGHT), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#C5CDD6")),
                               ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F6F8FA")])]))
        s.append(t)

    section(f"{guide['name']} rules", guide["rules"],
            "No rules are configured for this state yet. They are added from the official documents, then reviewed.")
    section("National rules (NCC)", guide["national"], "No national rules are configured.")
    doc.build(s, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()
