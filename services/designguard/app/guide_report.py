"""PDF comparing a compliance guide with the R-Codes reference: every checked value, result and reviewer decision.

First-pass evidence for a qualified reviewer. It never calls a guide or value compliant or approved.
"""
import io
from datetime import datetime
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from . import rcodes_ref
from .config import STATES

FOOTER = "First-pass check for a qualified reviewer. Not an approval and not a statement of compliance."
MIDNIGHT, TEAL, TEAL_SOFT = colors.HexColor("#07171C"), colors.HexColor("#00776F"), colors.HexColor("#E9F5F3")
RESULTS = {"match": ("Matches", "#2E6B3A"), "mismatch": ("Differs", "#B3261E"),
           "source_needed": ("Source needed", "#B86200"), "needs_judgement": ("Needs judgement", "#1F5FA8"),
           "not_in_reference": ("Not in R-Codes", "#4A5866"), "checklist": ("Checklist (no figure)", "#4A5866")}
DECISIONS = {"accept": "Accepted", "correct": "Corrected", "not_applicable": "Not applicable"}
COLS = [30, 32, 14, 28, 26, 52, 38, 53]   # mm, 273 in total


def _p(text, style):
    return Paragraph(escape(str(text if text not in (None, "") else "-")).replace("\n", "<br/>"), style)


def _day(iso) -> str:
    return str(iso or "-")[:10]


def _decision(rev: dict | None) -> str:
    if not rev or not rev.get("decision"):
        return "Not decided"
    out = DECISIONS.get(rev["decision"], rev["decision"])
    if rev.get("value"):
        out += f": {rev['value']}"
    out += f"\nby {rev.get('by') or '-'} on {_day(rev.get('on'))}"
    if rev.get("citation"):
        out += f"\nCitation: {rev['citation']}"
    if rev.get("note"):
        out += f"\nNote: {rev['note']}"
    return out


def _ref_value(res: dict) -> str:
    if res.get("rcodes") is None:
        return "-"
    return f"{res['rcodes']:g} {res.get('unit') or ''}".strip()


def _cells(guide: dict, only: str | None = None):
    """(row, code, guide value, result) per reported cell; `only` keeps one density code. After a check, cells
    without a result (header rows, blank cells of text rows) are left out by design."""
    for r in guide["rows"]:
        for code, val in r["values"].items():
            res = (r.get("results") or {}).get(code)
            if (only and code != only) or (not res and guide.get("compared_on")):
                continue
            yield r, code, val, res


def totals(guide: dict, only: str | None = None) -> dict:
    t = {k: 0 for k in RESULTS} | {"cells": 0, "decided": 0}
    for r, code, _, res in _cells(guide, only):
        t["cells"] += 1
        t["decided"] += bool(((r.get("review") or {}).get(code) or {}).get("decision"))
        if res:
            t[res["status"]] += 1
    return t


def _register_text(doc: dict) -> str:
    """How the source register holds a cited document."""
    src = doc.get("source")
    if doc.get("lot_specific"):
        return "Lot-specific: check the plan for the lot"
    if not doc.get("source_id"):
        return "Not in the source register"
    if not src:
        return f"In the register ({doc['source_id']})"
    state = (f"checked {_day(src.get('checked_on'))} by {src.get('checked_by') or '-'}" if src.get("checked_on")
             else "not checked yet")
    return f"{src.get('title')}, {src.get('issuer')}; edition: {src.get('edition')}; {src.get('status')}, {state}"


def _local_section(local: dict, code: str | None, h2, small, cell, head) -> list:
    """Cells the R-Codes can't settle, by the local document each row cites (guide_sources.local_documents)."""
    def keep(cells):
        return [c for c in cells if not code or c["code"] == code]

    def where(cells):
        return "; ".join(dict.fromkeys(f"{c['item']} - {c['sub']}".strip(" -") for c in cells))

    out = [Paragraph("Beyond the R-Codes: local documents to check", h2),
           _p("Cells the R-Codes reference can't settle (they differ, need judgement or are text checklist items), "
              "grouped by the council or estate document each row cites. Check each against that document.", small)]
    data = [[Paragraph(h, head) for h in ("Document cited", "Source register", "Cells", "Rows")]]
    for d in local.get("documents", []):
        cells = keep(d["cells"])
        if cells:
            data.append([_p("\n".join(d["cited_as"]), cell), _p(_register_text(d), cell), _p(len(cells), cell),
                         _p(where(cells), cell)])
    uncited = keep(local.get("uncited", []))
    if uncited:
        data.append([_p("No local document cited", cell), _p("The row cites only the R-Codes, or nothing", cell),
                     _p(len(uncited), cell), _p(where(uncited), cell)])
    if len(data) > 1:
        t = Table(data, colWidths=[62 * mm, 78 * mm, 14 * mm, 119 * mm], repeatRows=1)
        t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#B8C1CA")),
                               ("BACKGROUND", (0, 0), (-1, 0), TEAL), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
        out.append(t)
    else:
        out.append(_p("Every checked cell matches the R-Codes reference.", small))
    out += [_p(f"Not read from the PDF: {title}. Check it against the PDF directly.", small)
            for title in local.get("tables_not_read", [])]
    return out


def guide_report_pdf(guide: dict, generated_by: str, ref: dict | None = None, code: str | None = None,
                     local: dict | None = None) -> bytes:
    """The comparison report; `code` limits it to one density code (a short report for that code). `local`
    (guide_sources.local_documents) adds the cells that need council or estate documents."""
    lib = (ref or rcodes_ref.load())["library"]
    verified = rcodes_ref.is_verified(ref)
    buf = io.BytesIO()
    page_w, _ = landscape(A4)
    title = f"Compliance guide check: {guide['name']}" + (f" ({code})" if code else "")
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=12 * mm, rightMargin=12 * mm, topMargin=12 * mm,
                            bottomMargin=14 * mm, title=title)
    ss = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=ss["Title"], fontSize=16, leading=19, alignment=0, textColor=MIDNIGHT, spaceAfter=2)
    h2 = ParagraphStyle("h2", parent=ss["Heading2"], fontSize=11, leading=14, textColor=TEAL, spaceBefore=8)
    small = ParagraphStyle("s", parent=ss["Normal"], fontSize=8, leading=10, textColor=colors.HexColor("#4A5866"))
    cell = ParagraphStyle("c", parent=ss["Normal"], fontSize=7.4, leading=9.1)
    cellb = ParagraphStyle("cb", parent=cell, fontName="Helvetica-Bold")
    head = ParagraphStyle("hd", parent=cellb, textColor=colors.white)

    def footer(c, d):
        c.saveState()
        c.setFont("Helvetica", 7)
        c.setFillColor(colors.HexColor("#6B7785"))
        c.drawString(12 * mm, 7 * mm, FOOTER)
        c.drawRightString(page_w - 12 * mm, 7 * mm, f"Page {d.page}")
        c.restoreState()

    t = totals(guide, code)
    s = [Paragraph(escape(title), h1),
         _p(f"RCN DesignGuard   |   Generated {datetime.now().strftime('%Y-%m-%d %H:%M')} by {generated_by or '-'}", small),
         Spacer(1, 3 * mm)]
    ref_state = (f"verified by {lib.get('verified_by')} on {_day(lib.get('verified_on'))}" if verified
                 else "not verified (reference values are unconfirmed)")
    codes = ", ".join(guide.get("codes") or []) or "-"
    info = [("Density code", f"{code} (this report; the guide covers {codes})" if code else codes),
            ("Authority", f"{guide.get('authority') or '-'}: {guide.get('authority_slug') or '-'}"),
            ("State", STATES.get(guide.get("state"), guide.get("state"))),
            ("Uploaded", _day(guide.get("uploaded_on"))),
            ("Rows confirmed", f"{_day(guide.get('rows_confirmed_on'))} by {guide.get('rows_confirmed_by') or '-'}"
             if guide.get("rows_confirmed_by") else "Not confirmed"),
            ("R-Codes reference", f"{lib.get('name', 'R-Codes')}, {lib.get('edition', '-')}"),
            ("Reference status", ref_state),
            ("Dwelling type", guide.get("dwelling") or "Not stated (R30-R40 figures that differ by type need judgement)"),
            ("Checked against R-Codes", _day(guide.get("compared_on")) if guide.get("compared_on") else "Not checked")]
    info += [("", "")] * (len(info) % 2)
    rows = [[_p(info[i][0], cellb), _p(info[i][1], cell), _p(info[i + 1][0], cellb), _p(info[i + 1][1], cell)]
            for i in range(0, len(info), 2)]
    it = Table(rows, colWidths=[30 * mm, 106 * mm, 30 * mm, 107 * mm])
    it.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9AA5B1")),
                            ("BACKGROUND", (0, 0), (0, -1), TEAL_SOFT), ("BACKGROUND", (2, 0), (2, -1), TEAL_SOFT),
                            ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    s += [it, Spacer(1, 3 * mm)]
    banner = Table([[Paragraph(
        f"<font color='white'><b>Matches {t['match']}  |  Differs {t['mismatch']}  |  Source needed {t['source_needed']}"
        f"  |  Needs judgement {t['needs_judgement'] + t['not_in_reference']}  |  Checklist {t['checklist']}  |  Decided {t['decided']}/{t['cells']}</b></font>",
        ParagraphStyle("b", parent=cell, fontSize=10, leading=13))]], colWidths=[273 * mm])
    banner.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), MIDNIGHT), ("LEFTPADDING", (0, 0), (-1, -1), 8),
                                ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
    s += [banner, Spacer(1, 2 * mm),
          _p("Differs = guide value differs from the R-Codes with no cited instrument. Source needed = differs, cites a "
             "council or estate instrument to check. Needs judgement = no single comparable figure. Checklist = text "
             "guidance with no figure, ticked off by a reviewer. Reviewer decisions "
             "are by named people; DesignGuard does not decide.", small),
          Paragraph(f"Checked values: {code}" if code else "Checked values", h2)]
    data = [[Paragraph(h, head) for h in ("Item", "Sub-item", "Code", "Guide value", "R-Codes value",
                                           "Clause / reference", "Result", "Reviewer decision")]]
    for r, cell_code, val, res in _cells(guide, code):
        label, col = RESULTS[res["status"]] if res else ("Not checked", "#4A5866")
        ref_txt = " | ".join(x for x in ((res or {}).get("clause"), (res or {}).get("table"),
                                         f"p.{res['page']}" if res and res.get("page") else None) if x)
        clause = f"R-Codes: {ref_txt}\n" if ref_txt else ""
        clause += f"Guide: {r['reference']}" if r.get("reference") else ""
        result = f'<font color="{col}"><b>{label}</b></font>'
        if res and res.get("note"):
            result += f"<br/><font size='6.4' color='#4A5866'>{escape(res['note'])}</font>"
        data.append([_p(r.get("item"), cell), _p(r.get("sub"), cell), _p(cell_code, cell), _p(val, cell),
                     _p(_ref_value(res or {}), cell), _p(clause.strip(), cell), Paragraph(result, cell),
                     _p(_decision((r.get("review") or {}).get(cell_code)), cell)])
    dt = Table(data, colWidths=[w * mm for w in COLS], repeatRows=1)
    dt.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#B8C1CA")),
                            ("BACKGROUND", (0, 0), (-1, 0), TEAL), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    s.append(dt)
    if local is not None:
        s += _local_section(local, code, h2, small, cell, head)
    doc.build(s, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()
