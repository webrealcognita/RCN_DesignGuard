"""Redline mark-up: overlays finding boxes on the original PDF + appends a review summary sheet."""
import io
from collections import defaultdict

from pypdf import PdfReader, PdfWriter
from reportlab.lib import colors
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas

STATUS_RGB = {"FAIL": "#C62828", "REVIEW": "#D97800", "VERIFY": "#1F5FA8"}
MARKED = ("FAIL", "REVIEW", "VERIFY")


def annotate_pdf(pdf_path, file_name: str, results: dict) -> bytes:
    reader = PdfReader(str(pdf_path))
    writer = PdfWriter()
    marks = defaultdict(dict)  # page -> bbox-key -> {bbox, labels[], status}
    for f in results["findings"]:
        if f["status"] not in MARKED:
            continue
        for e in f.get("evidence", []):
            if e.get("source") != file_name or not e.get("bbox"):
                continue
            key = tuple(round(v) for v in e["bbox"])
            slot = marks[e["page"]].setdefault(key, {"bbox": e["bbox"], "labels": [], "status": f["status"]})
            slot["labels"].append(f"{f['fid']} {f['status']}")
            if MARKED.index(f["status"]) < MARKED.index(slot["status"]):
                slot["status"] = f["status"]

    for i, src_page in enumerate(reader.pages, start=1):
        page = writer.add_page(src_page)
        box = page.mediabox
        w, h = float(box.width), float(box.height)
        ox, oy = float(box.left), float(box.bottom)
        if marks.get(i):
            buf = io.BytesIO()
            c = canvas.Canvas(buf, pagesize=(w, h))
            for slot in marks[i].values():
                x0, top, x1, bottom = slot["bbox"]
                col = colors.HexColor(STATUS_RGB[slot["status"]])
                c.setStrokeColor(col)
                c.setLineWidth(1.6)
                c.setDash(4, 2) if slot["status"] == "VERIFY" else c.setDash()
                # circle the evidence: an ellipse through the corners of the text box (x 1.42), plus a margin
                cx, cy = (x0 + x1) / 2, h - (top + bottom) / 2
                rx, ry = (x1 - x0) * 0.71 + 4, (bottom - top) * 0.71 + 4
                c.ellipse(cx - rx, cy - ry, cx + rx, cy + ry, stroke=1, fill=0)
                c.setDash()
                text = ", ".join(dict.fromkeys(slot["labels"]))
                c.setFont("Helvetica-Bold", 7)
                tw = c.stringWidth(text, "Helvetica-Bold", 7)
                c.setFillColor(col)
                lx = cx + rx + 3   # label just outside the circle
                c.rect(lx, h - bottom - 2, tw + 6, 10, stroke=0, fill=1)
                c.setFillColor(colors.white)
                c.drawString(lx + 3, h - bottom + 0.5, text)
            c.save()
            buf.seek(0)
            overlay = PdfReader(buf).pages[0]
            if ox or oy:
                from pypdf import Transformation
                overlay.add_transformation(Transformation().translate(ox, oy))
            page.merge_page(overlay)

    for sp in PdfReader(io.BytesIO(_summary_sheet(file_name, results, reader))).pages:
        writer.add_page(sp)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _summary_sheet(file_name, results, reader) -> bytes:
    p0 = reader.pages[0].mediabox
    w, h = float(p0.width), float(p0.height)
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(w, h))
    m = 40
    c.setFillColor(colors.HexColor("#1B2A3A"))
    c.setFont("Helvetica-Bold", 16)
    c.drawString(m, h - m - 10, "RCN DesignGuard - review mark-up summary")
    c.setFont("Helvetica", 9)
    c.drawString(m, h - m - 26, f"{file_name}   |   {results['outcome_text']}")
    y = h - m - 50
    for f in results["findings"]:
        if f["status"] not in MARKED:
            continue
        located = any(e.get("source") == file_name and e.get("bbox") for e in f.get("evidence", []))
        head = f"{f['fid']}  {f['status']}  {f['title']}  [{f.get('rule_id')}]" + ("" if located else "  (not located on this drawing)")
        body = f"{f.get('explanation', '')}  Action: {f.get('corrective_action', '')}"
        lines = simpleSplit(body, "Helvetica", 8, w - 2 * m - 12)
        if y - 14 - 10 * len(lines) < m:
            c.showPage()
            y = h - m
        c.setFillColor(colors.HexColor(STATUS_RGB[f["status"]]))
        c.setFont("Helvetica-Bold", 9)
        c.drawString(m, y, head)
        c.setFillColor(colors.HexColor("#333F4B"))
        c.setFont("Helvetica", 8)
        for ln in lines:
            y -= 10
            c.drawString(m + 12, y, ln)
        y -= 16
    c.setFont("Helvetica", 7)
    c.setFillColor(colors.HexColor("#6B7785"))
    c.drawString(m, 20, "Prototype mark-up - not a certification of compliance. Solid box = FAIL/REVIEW, dashed = VERIFY.")
    c.save()
    return buf.getvalue()
