"""Round reports built from RoundDetail: the CSV change register, the A4 completion report (PDF) and the RDMS CSV.

The PDF is a documentation-control record. It never states that drawings meet a code or are certified.
"""
import csv
import io
from datetime import datetime, timezone
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import (CondPageBreak, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table,
                                TableStyle)

FOOTER = "Internal documentation-control record. Not a statutory certification."
BRAND = "Realcognita · RCN AI Quality Gate"
STATUS_LABEL = {"INTAKE_REVIEW": "Intake review", "AWAITING_CLIENT_APPROVAL": "Awaiting client",
                "APPROVED_FOR_DRAFTING": "Approved for drafting", "IN_PROGRESS": "Drafting",
                "READY_FOR_LEAD": "Team Leader review", "READY_FOR_QA": "QA/QC review",
                "READY_TO_NOTIFY": "Ready to notify client", "CLOSED": "Closed"}

# ------------------------------------------------------------------ CSV

CSV_HEADER = ["client", "job_ref", "round", "region", "status", "change_no", "sheet", "source_file", "change", "done",
              "done_by", "done_at", "minutes", "completion_note"]
RDMS_HEADER = ["entry_id", "rdms_job_id", "job_ref", "round_no", "task_seq", "task_description", "user", "user_id",
               "started_at", "stopped_at", "minutes"]


def _cell(value) -> str:
    """Spreadsheet-safe text: a leading = + - @ would run as a formula in Excel."""
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def _csv(header: list[str], rows: list[list]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(header)
    writer.writerows([[_cell(v) for v in row] for row in rows])
    return buf.getvalue().encode("utf-8-sig")


def csv_bytes(d: dict) -> bytes:
    rows = [[d["client"], d["job_ref"], f"R{d['round_no']}", d["region"], STATUS_LABEL[d["status"]], t["seq"],
             t["page"], t["source_file"], t["description"], "yes" if t["done"] else "no", t["done_by"], t["done_at"],
             t["minutes"], t["done_note"]] for t in d["tasks"]]
    return _csv(CSV_HEADER, rows)


def rdms_csv(entries: list[dict]) -> bytes:
    return _csv(RDMS_HEADER, [[e.get(k) for k in RDMS_HEADER] for e in entries])


# ------------------------------------------------------------------ PDF look

NAVY = colors.HexColor("#0B1F3A")
ACCENT = colors.HexColor("#2563EB")
INK = colors.HexColor("#0F172A")
MUTED = colors.HexColor("#64748B")
LINE = colors.HexColor("#E2E8F0")
HEAD_BG = colors.HexColor("#EAF1FE")
ZEBRA = colors.HexColor("#F8FAFC")
TAGS = {"PASS": ("#166534", "#DCFCE7"), "REVIEW": ("#92400E", "#FEF3C7"), "FAIL": ("#991B1B", "#FEE2E2")}
PAGE_W, PAGE_H = A4
MARGIN = 18 * mm
CONTENT_W = PAGE_W - 2 * MARGIN
BAND_H = 50 * mm


def _style(name: str, size: float = 8.6, color=INK, bold: bool = False, leading: float | None = None,
           **kw) -> ParagraphStyle:
    return ParagraphStyle(name, fontName="Helvetica-Bold" if bold else "Helvetica", fontSize=size,
                          leading=leading or size * 1.35, textColor=color, **kw)


S_BODY = _style("body")
S_SMALL = _style("small", 7.6, MUTED)
S_HEAD = _style("head", 7.4, NAVY, bold=True)
S_H2 = _style("h2", 12.5, NAVY, bold=True, spaceBefore=4, spaceAfter=2)
S_CAPTION = _style("caption", 8.2, MUTED, spaceAfter=6)
S_LABEL = _style("label", 6.8, MUTED, bold=True)
S_VALUE = _style("value", 10, INK, bold=True)
S_KPI = _style("kpi", 19, NAVY, bold=True, leading=22)


def _p(text, style=S_BODY) -> Paragraph:
    return Paragraph(escape("" if text is None else str(text)).replace("\n", "<br/>"), style)


def _date(iso: str | None) -> str:
    """'12 Dec 2026' from an ISO date or UTC timestamp."""
    if not iso:
        return "—"
    value = datetime.fromisoformat(iso)
    return (value.astimezone(timezone.utc) if value.tzinfo else value).strftime("%d %b %Y")


def _hours(minutes: int) -> str:
    return f"{minutes // 60} h {minutes % 60:02d} m" if minutes >= 60 else f"{minutes} m"


def _fit(text: str, font: str, size: float, width: float) -> str:
    if stringWidth(text, font, size) <= width:
        return text
    while text and stringWidth(text + "…", font, size) > width:
        text = text[:-1]
    return text + "…"


# ------------------------------------------------------------------ PDF page furniture

def _first_page(d: dict):
    def draw(c: rl_canvas.Canvas, _doc) -> None:
        c.saveState()
        c.setFillColor(NAVY)
        c.rect(0, PAGE_H - BAND_H, PAGE_W, BAND_H, stroke=0, fill=1)
        c.setFillColor(ACCENT)
        c.rect(0, PAGE_H - BAND_H, PAGE_W, 1.2 * mm, stroke=0, fill=1)
        x, top = MARGIN, PAGE_H - 13 * mm
        c.setFillColor(colors.HexColor("#93C5FD"))
        c.setFont("Helvetica-Bold", 8)
        c.drawString(x, top, BRAND.upper())
        c.setFillColor(colors.white)
        c.setFont("Helvetica-Bold", 21)
        c.drawString(x, top - 11 * mm, "Completion report")
        c.setFont("Helvetica-Bold", 11)
        line = f"{d['job_ref']} · R{d['round_no']} · {d['job_name']}"
        c.drawString(x, top - 19 * mm, _fit(line, "Helvetica-Bold", 11, CONTENT_W - 42 * mm))
        c.setFillColor(colors.HexColor("#CBD5E1"))
        c.setFont("Helvetica", 9.5)
        c.drawString(x, top - 25.5 * mm, _fit(f"{d['client']} · {d['region']}", "Helvetica", 9.5, CONTENT_W - 42 * mm))
        _status_pill(c, STATUS_LABEL[d["status"]], PAGE_W - MARGIN, top - 11 * mm)
        c.restoreState()
    return draw


def _status_pill(c: rl_canvas.Canvas, label: str, right: float, y: float) -> None:
    w = stringWidth(label, "Helvetica-Bold", 8.5) + 7 * mm
    c.setFillColor(ACCENT)
    c.roundRect(right - w, y - 2 * mm, w, 7 * mm, 3.5 * mm, stroke=0, fill=1)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawCentredString(right - w / 2, y + 0.3 * mm, label)


def _later_pages(d: dict):
    def draw(c: rl_canvas.Canvas, _doc) -> None:
        c.saveState()
        c.setFillColor(NAVY)
        c.rect(0, PAGE_H - 12 * mm, PAGE_W, 12 * mm, stroke=0, fill=1)
        c.setFillColor(colors.white)
        c.setFont("Helvetica-Bold", 8)
        c.drawString(MARGIN, PAGE_H - 7.5 * mm, BRAND)
        c.setFont("Helvetica", 8)
        c.drawRightString(PAGE_W - MARGIN, PAGE_H - 7.5 * mm, f"{d['job_ref']} · R{d['round_no']}")
        c.restoreState()
    return draw


class _NumberedCanvas(rl_canvas.Canvas):
    """Draws the footer on every page once the page count is known ("Page n of m")."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._pages: list[dict] = []

    def showPage(self):
        self._pages.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._pages)
        for state in self._pages:
            self.__dict__.update(state)
            self._footer(total)
            super().showPage()
        super().save()

    def _footer(self, total: int) -> None:
        self.saveState()
        self.setStrokeColor(LINE)
        self.setLineWidth(0.6)
        self.line(MARGIN, 14 * mm, PAGE_W - MARGIN, 14 * mm)
        self.setFillColor(MUTED)
        self.setFont("Helvetica", 7.5)
        self.drawString(MARGIN, 9.5 * mm, FOOTER)
        self.drawRightString(PAGE_W - MARGIN, 9.5 * mm, f"Page {self._pageNumber} of {total}")
        self.restoreState()


# ------------------------------------------------------------------ PDF sections

def _table(rows: list[list], widths: list[float], extra: list | None = None) -> Table:
    t = Table(rows, colWidths=widths, repeatRows=1)
    style = [("BACKGROUND", (0, 0), (-1, 0), HEAD_BG),
             ("LINEBELOW", (0, 0), (-1, 0), 0.8, ACCENT),
             ("LINEBELOW", (0, 1), (-1, -1), 0.4, LINE),
             ("VALIGN", (0, 0), (-1, -1), "TOP"),
             ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
             ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5)]
    style += [("BACKGROUND", (0, i), (-1, i), ZEBRA) for i in range(2, len(rows), 2)]
    t.setStyle(TableStyle(style + (extra or [])))
    return t


def _section(title: str, caption: str) -> list:
    """Heading + caption; starts a new page when too little room is left for the first rows."""
    return [CondPageBreak(45 * mm), Spacer(1, 7 * mm), Paragraph(escape(title), S_H2),
            Paragraph(escape(caption), S_CAPTION)]


def _facts(d: dict) -> Table:
    facts = [("STATUS", STATUS_LABEL[d["status"]]), ("DUE DATE", _date(d.get("due_date"))),
             ("RDMS JOB ID", d.get("rdms_job_id") or "—"),
             ("REPORT DATE", datetime.now(timezone.utc).strftime("%d %b %Y"))]
    cells = [[_p(label, S_LABEL), _p(value, S_VALUE)] for label, value in facts]
    t = Table([cells], colWidths=[CONTENT_W / 4] * 4)
    t.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return t


def _kpis(d: dict) -> Table:
    results = [c["result"] for c in d["checks"]]
    tiles = [("CHANGES", f"{d['done_count']} / {d['task_count']}", "ticked off by drafting"),
             ("CHECKS", str(len(results)),
              f"{results.count('FAIL')} FAIL · {results.count('REVIEW')} REVIEW · {results.count('PASS')} PASS"),
             ("HOURS", f"{d['minutes_total'] / 60:.1f}", f"{_hours(d['minutes_total'])} captured on timers")]
    gap = 4 * mm
    w = (CONTENT_W - 2 * gap) / 3
    cells, widths = [], []
    for i, (label, value, sub) in enumerate(tiles):
        tile = Table([[_p(label, S_LABEL)], [_p(value, S_KPI)], [_p(sub, S_SMALL)]], colWidths=[w])
        tile.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), ZEBRA), ("BOX", (0, 0), (-1, -1), 0.6, LINE),
                                  ("LINEBEFORE", (0, 0), (0, -1), 2.2, ACCENT),
                                  ("LEFTPADDING", (0, 0), (-1, -1), 9), ("TOPPADDING", (0, 0), (-1, -1), 3),
                                  ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
        cells.append(tile)
        widths.append(w)
        if i < 2:
            cells.append("")
            widths.append(gap)
    t = Table([cells], colWidths=widths)
    t.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)]))
    return t


def _register(d: dict) -> list:
    out = _section("Change register", "Each change the client approved, with the drafter's completion note.")
    if not d["tasks"]:
        return out + [_p("No changes recorded.", S_SMALL)]
    head = [_p(h, S_HEAD) for h in ("No.", "Sheet", "Change", "Completion note", "Done by", "Time")]
    rows = [head] + [[_p(t["seq"]), _p(t["page"]), _p(t["description"]), _p(t["done_note"] or "—"),
                      _p(t["done_by"] or "Not ticked off"), _p(_hours(t["minutes"]) if t["minutes"] else "—")]
                     for t in d["tasks"]]
    return out + [_table(rows, [10 * mm, 13 * mm, 60 * mm, 47 * mm, 28 * mm, 16 * mm])]


def _tag(result: str) -> Table:
    ink, bg = TAGS.get(result, ("#334155", "#E2E8F0"))
    tag = Table([[Paragraph(result, _style(f"tag{result}", 7.2, colors.HexColor(ink), bold=True, alignment=1))]],
                colWidths=[17 * mm])
    tag.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(bg)),
                             ("ROUNDEDCORNERS", [3, 3, 3, 3]),
                             ("TOPPADDING", (0, 0), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))
    return tag


def _checks(d: dict) -> list:
    out = _section("Quality check", "Rules-only checks of the revised files. Every REVIEW check carries the "
                                    "QA/QC reviewer's own evidence.")
    if not d["checks"]:
        return out + [_p("The quality check has not been run for this round.", S_SMALL)]
    order = {"FAIL": 0, "REVIEW": 1, "PASS": 2}
    head = [_p(h, S_HEAD) for h in ("Result", "Check", "QA/QC evidence")]
    rows = [head]
    for c in sorted(d["checks"], key=lambda c: order.get(c["result"], 3)):
        check = Paragraph(f"<b>{escape(c['title'])}</b><br/><font color='#64748B'>{escape(c['explanation'])}</font>",
                          S_BODY)
        evidence = c["qa_evidence"] and f"{c['qa_evidence']}\n— {c['qa_by']}, {_date(c['qa_at'])}"
        rows.append([_tag(c["result"]), check, _p(evidence or "—")])
    return out + [_table(rows, [22 * mm, 88 * mm, 64 * mm])]


def _signoff_card(title: str, who: dict | None, empty: str, verb: str = "Signed") -> Table:
    lines = [[_p(title.upper(), S_LABEL)]]
    if who:
        lines += [[_p(who["by"], S_VALUE)], [_p(f"{verb} {_date(who['at'])}", S_SMALL)]]
        if who.get("note"):
            lines.append([_p(who["note"], S_SMALL)])
    else:
        lines.append([_p(empty, S_SMALL)])
    card = Table(lines, colWidths=[(CONTENT_W - 8 * mm) / 3])
    card.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.6, LINE), ("BACKGROUND", (0, 0), (-1, -1), colors.white),
                              ("LINEABOVE", (0, 0), (-1, 0), 2.2, NAVY),
                              ("LEFTPADDING", (0, 0), (-1, -1), 8), ("TOPPADDING", (0, 0), (-1, -1), 3),
                              ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
    return card


def _signoffs(d: dict) -> list:
    out = _section("Sign-off", "Team Leader approval, then independent QA/QC, then the client is told.")
    sent = next((n for n in d["notifications"] if n["kind"] == "client_completion" and n["status"] == "SENT"), None)
    client = {"by": sent["sent_by"], "at": sent["sent_at"], "note": sent["sent_note"]} if sent else None
    cards = [_signoff_card("Team Leader", d.get("lead"), "Not signed off yet."),
             _signoff_card("QA/QC", d.get("qa"), "Not signed off yet."),
             _signoff_card("Client notified", client, "Completion message not sent yet.", verb="Recorded as sent")]
    w = (CONTENT_W - 8 * mm) / 3
    row = Table([[cards[0], "", cards[1], "", cards[2]]], colWidths=[w, 4 * mm, w, 4 * mm, w])
    row.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                             ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return [KeepTogether(out + [row])]


ABOUT = ("This report records the documentation-control steps for this markup round: the change list the client "
         "approved, drafting completion notes, the rules-only quality check and the Team Leader and QA/QC sign-offs. "
         "REVIEW checks were confirmed by a person, whose evidence is shown. AI assist is not connected. This record "
         "does not certify that the drawings meet any building code or standard.")


def pdf_bytes(d: dict) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=MARGIN, rightMargin=MARGIN, topMargin=20 * mm,
                            bottomMargin=20 * mm, title=f"Completion report {d['job_ref']} R{d['round_no']}",
                            author="Realcognita", subject="RCN AI Quality Gate completion report")
    story = [Spacer(1, BAND_H - 20 * mm + 6 * mm), _facts(d), Spacer(1, 6 * mm), _kpis(d)]
    story += _register(d) + _checks(d) + _signoffs(d)
    story += [Spacer(1, 8 * mm), _p(ABOUT, S_SMALL)]
    doc.build(story, onFirstPage=_first_page(d), onLaterPages=_later_pages(d), canvasmaker=_NumberedCanvas)
    return buf.getvalue()
