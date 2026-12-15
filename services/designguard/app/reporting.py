"""Compliance & QA report output: PDF (reportlab) and CSV."""
import csv
import io
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .config import STATES, VERSION
from .rules import catalog

STATUS_COLORS = {"FAIL": "#B3261E", "REVIEW": "#B86200", "VERIFY": "#1F5FA8", "PASS": "#2E6B3A"}
OUTCOME_COLORS = {"ACTION_REQUIRED": "#B3261E", "REVIEW_REQUIRED": "#B86200", "NO_BREACHES": "#2E6B3A"}
DISCLAIMER = ("RCN DesignGuard prototype output - not a certification of compliance. DRAFT rules require "
              "validation by a qualified reviewer. Fictional/sanitised data only.")
INK = colors.HexColor("#1B2A3A")


def _p(text, style):
    return Paragraph(escape(str(text or "")).replace("\n", "<br/>"), style)


def guide_line(g: dict) -> str:
    return f"{g['name']} (edition {g.get('edition', 1)}, published {g.get('published_on') or '-'} by {g.get('published_by') or '-'})"


def pdf_report(project: dict, results: dict) -> bytes:
    buf = io.BytesIO()
    page_w, page_h = landscape(A4)
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=12 * mm, rightMargin=12 * mm,
                            topMargin=12 * mm, bottomMargin=14 * mm, title="RCN DesignGuard - Compliance & QA Report")
    ss = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=ss["Title"], fontSize=16, leading=19, alignment=0, textColor=INK, spaceAfter=2)
    h2 = ParagraphStyle("h2", parent=ss["Heading2"], fontSize=11, leading=14, textColor=INK, spaceBefore=8)
    small = ParagraphStyle("s", parent=ss["Normal"], fontSize=8, leading=10, textColor=colors.HexColor("#4A5866"))
    cell = ParagraphStyle("c", parent=ss["Normal"], fontSize=7.4, leading=9.1)
    cellb = ParagraphStyle("cb", parent=cell, fontName="Helvetica-Bold")
    banner = ParagraphStyle("bn", parent=ss["Normal"], fontSize=10.5, leading=13, textColor=colors.white,
                            fontName="Helvetica-Bold")

    def footer(c, d):
        c.saveState()
        c.setFont("Helvetica", 7)
        c.setFillColor(colors.HexColor("#6B7785"))
        c.drawString(12 * mm, 7 * mm, DISCLAIMER)
        c.drawRightString(page_w - 12 * mm, 7 * mm, f"Page {d.page}")
        c.restoreState()

    s = []
    s.append(Paragraph("RCN DesignGuard - Compliance &amp; QA Report", h1))
    s.append(_p(f"Prototype v{VERSION}   |   Assessed {results['assessed_at'].replace('T', ' ')}", small))
    s.append(Spacer(1, 4 * mm))

    cat = catalog()
    def lib(kind, pid):
        lst = cat["clients"] if kind == "clients" else cat[kind].get(project.get("state"), [])
        other = (project.get(f"{kind[:-1]}_other") or "").strip()
        if not pid and other:
            return f"{other} (no rule library)"
        return next((x["name"] for x in lst if x["id"] == pid), pid or "-")

    info = [
        ("Project", project.get("name")), ("Address", project.get("address")), ("Lot", project.get("lot")),
        ("Suburb", project.get("suburb")), ("State", STATES.get(project.get("state"), project.get("state"))),
        ("Council", lib("councils", project.get("council"))), ("Zone / overlays", f"{project.get('zone') or '-'} / "
                                                                        f"{', '.join(project.get('overlays') or []) or 'none'}"),
        ("Estate", lib("estates", project.get("estate"))), ("Client", lib("clients", project.get("client"))),
        ("Drafter", project.get("drafter") or "-"), ("Revision", project.get("revision") or "-"),
        ("Documents", ", ".join(f["name"] for f in project.get("files", [])) or "none"),
    ]
    rows = [[_p(info[i][0], cellb), _p(info[i][1], cell), _p(info[i + 1][0], cellb), _p(info[i + 1][1], cell),
             _p(info[i + 2][0], cellb), _p(info[i + 2][1], cell)] for i in range(0, len(info), 3)]
    t = Table(rows, colWidths=[22 * mm, 69 * mm, 22 * mm, 69 * mm, 24 * mm, 67 * mm])
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9AA5B1")),
                           ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#EEF1F3")),
                           ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#EEF1F3")),
                           ("BACKGROUND", (4, 0), (4, -1), colors.HexColor("#EEF1F3")),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    s.append(t)
    s.append(Spacer(1, 4 * mm))

    sm = results["summary"]
    bt = Table([[Paragraph(escape(results["outcome_text"]), banner)]], colWidths=[273 * mm])
    bt.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(OUTCOME_COLORS[results["outcome"]])),
                            ("LEFTPADDING", (0, 0), (-1, -1), 8), ("TOPPADDING", (0, 0), (-1, -1), 6),
                            ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
    s.append(bt)
    s.append(Spacer(1, 2 * mm))
    s.append(_p(f"FAIL {sm['FAIL']}  |  REVIEW {sm['REVIEW']}  |  VERIFY {sm['VERIFY']}  |  PASS {sm['PASS']}  |  "
                f"Rules applied: {results['rules_applied']} ({results['rules_validated']} validated, "
                f"{results['rules_draft']} draft)   Not applicable: {len(results['not_applicable'])}".replace("  ", "\u00a0 "), small))
    if results.get("guides"):
        s.append(_p("Checked against compliance guide: " + "; ".join(guide_line(g) for g in results["guides"]), small))
    s.append(_p("FAIL = confirmed breach of a validated rule.  REVIEW = draft rule appears breached; needs "
                "professional assessment.  VERIFY = evidence missing or conflicting; not assumed compliant.", small))

    s.append(Paragraph("Findings", h2))
    head = [_p(h, cellb) for h in ("ID", "Status", "Requirement", "Required", "Design", "Location",
                                   "Why, and corrective action")]
    data = [head]
    for f in results["findings"]:
        col = STATUS_COLORS[f["status"]]
        status = f'<font color="{col}"><b>{f["status"]}</b></font>'
        if not f.get("validated"):
            status += '<br/><font size="6" color="#6B7785">DRAFT RULE</font>'
        req = (f"<b>{escape(f['title'])}</b><br/><font color='#4A5866'>{escape(f.get('clause') or '')}"
               f"<br/>{escape(f.get('layer') or '')} | {escape(f.get('rule_id') or '')}</font>")
        why = escape(f.get("explanation") or "")
        if f.get("corrective_action"):
            why += f"<br/><b>Action:</b> {escape(f['corrective_action'])}"
        data.append([_p(f["fid"], cell), Paragraph(status, cell), Paragraph(req, cell),
                     _p(f.get("requirement"), cell), _p(f.get("actual"), cell), _p(f.get("location"), cell),
                     Paragraph(why, cell)])
    ft = Table(data, colWidths=[13 * mm, 17 * mm, 55 * mm, 22 * mm, 24 * mm, 32 * mm, 110 * mm], repeatRows=1)
    ft.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#B8C1CA")),
                            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#DCE2E7")),
                            ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    s.append(ft)

    s.append(Paragraph("Measurements used", h2))
    mrows = [[_p(h, cellb) for h in ("Measure", "Value", "Source", "Note")]]
    for m in results["measures"].values():
        note = "Conflicting drawing values" if m.get("conflict") else (
            "Drawing differs from entered value" if m.get("discrepancy") else "")
        mrows.append([_p(m["label"], cell), _p(_fmt(m["value"], m["unit"]), cell),
                      _p(m.get("source") or m.get("reason") or "-", cell), _p(note, cell)])
    mt = Table(mrows, colWidths=[70 * mm, 40 * mm, 40 * mm, 123 * mm], repeatRows=1)
    mt.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#B8C1CA")),
                            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#DCE2E7"))]))
    s.append(mt)
    if results["not_applicable"]:
        s.append(Paragraph("Rules not applicable to this project", h2))
        s.append(_p("; ".join(f"{r['rule_id']} {r['title']}" for r in results["not_applicable"]), small))
    doc.build(s, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()


def _fmt(v, u):
    from .engine import fmt
    return fmt(v, u)


def csv_report(results: dict) -> str:
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["finding_id", "status", "rule_validated", "layer", "rule_id", "title", "clause", "required",
                "design", "location", "explanation", "corrective_action"])
    for f in results["findings"]:
        w.writerow([f["fid"], f["status"], "yes" if f.get("validated") else "no (draft)", f.get("layer"),
                    f.get("rule_id"), f.get("title"), f.get("clause"), f.get("requirement"), f.get("actual"),
                    f.get("location"), f.get("explanation"), f.get("corrective_action")])
    return out.getvalue()
