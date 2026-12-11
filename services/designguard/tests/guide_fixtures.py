"""Synthetic guide PDFs (reportlab) shaped like the council guides: item | sub | R-code columns | principle | reference | status."""
from pathlib import Path

from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle

HEADER = [["Compliance Item", "", "Deemed-to-Comply", "", "", "Design Principles", "Reference", "Review Status"],
          ["", "", "R20 (Standard)", "R40 (Infill)", "R60 / R-MD60", "", "", ""]]
ROWS = [["Street Setbacks", "Primary Street", "6.0m", "4.0m", "3.0m", "Consistent streetscape.",
         "WA R-Codes Vol 1 / LPP 4.19", "Meets requirement Needs review N/A"],
        ["", "Secondary Street", "1.5m", "1.0m", "1.0m", "", "", "Meets requirement Needs review N/A"]]


def make_table_pdf(tmp: Path, rows=None, blank: str | None = None) -> Path:
    rows = [list(r) for r in (rows or ROWS)]
    if blank:
        col = {"R20": 2, "R40": 3, "R60": 4}[blank]
        rows[0][col] = ""
    path = tmp / "guide.pdf"
    t = Table(HEADER + rows)
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, "black"), ("FONTSIZE", (0, 0), (-1, -1), 7)]))
    SimpleDocTemplate(str(path), pagesize=landscape(A4)).build([t])
    return path


def make_cid_pdf(tmp: Path) -> Path:
    path = tmp / "cid.pdf"
    c = canvas.Canvas(str(path))
    for i in range(20):
        c.drawString(40, 800 - i * 14, "".join(f"(cid:{n})" for n in range(i, i + 12)))
    c.save()
    return path


def make_tables_pdf(tmp: Path, tables: list[list[list[str]]], name: str = "tables.pdf") -> Path:
    """Several tables in one PDF, each a list of rows (a title row first, as the real guides have)."""
    path = tmp / name
    flow = []
    for rows in tables:
        t = Table(rows)
        t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, "black"), ("FONTSIZE", (0, 0), (-1, -1), 6)]))
        flow.append(t)
    SimpleDocTemplate(str(path), pagesize=landscape(A4)).build(flow)
    return path
