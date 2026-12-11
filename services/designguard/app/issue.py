"""Ready for issue: a named reviewer signs off the current drawing revision once its check is clear.

Clear = the check on the current drawings has no FAIL, REVIEW or VERIFY finding and no tracked action is open.
The sign-off is a person's decision, never the system's: DesignGuard only reports that it found no breaches against
the configured rules. A sign-off belongs to one check of one revision; a new check or a new revision replaces it.
"""
import io
from xml.sax.saxutils import escape
from datetime import datetime, timezone

from fastapi import HTTPException
from pypdf import PdfReader, PdfWriter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from . import annotate, filestore, reporting, revisions

BLOCKING = ("FAIL", "REVIEW", "VERIFY")


def blockers(p: dict) -> list[str]:
    res = p.get("results")
    if not p.get("files"):
        return ["Add the drawings for this revision."]
    if not res:
        return ["Run the check on the current drawings."]
    out = []
    counts = [f"{res['summary'][s]} {s}" for s in BLOCKING if res["summary"].get(s)]
    if counts:
        out.append(f"Clear {', '.join(counts)} finding(s): fix the drawings in a new revision, or settle VERIFY items "
                   "with manual measurements, then run the check again.")
    open_actions = [a for a in p.get("actions", []) if a.get("status") != "Closed"]
    if open_actions:
        out.append(f"Close {len(open_actions)} tracked action(s) with a reviewer sign-off.")
    return out


def current(p: dict) -> dict | None:
    """The sign-off, if it still belongs to the current revision and check."""
    s = p.get("issued")
    res = p.get("results") or {}
    if s and s["revision"] == revisions.current_label(p) and s["assessed_at"] == res.get("assessed_at"):
        return s
    return None


def status(p: dict) -> dict:
    b = blockers(p)
    return {"revision": revisions.current_label(p), "ready": not b, "blockers": b, "issued": current(p)}


def sign(doc: dict, by: str, note: str | None) -> dict:
    """Mutator for storage.update: record the sign-off. Refuses while anything blocks it."""
    if not (by or "").strip():
        raise HTTPException(422, "Ready for issue needs a named reviewer sign-off.")
    b = blockers(doc)
    if b:
        raise HTTPException(409, "Not ready for issue: " + " ".join(b))
    res = doc["results"]
    doc["issued"] = {"revision": revisions.current_label(doc), "assessed_at": res["assessed_at"], "by": by.strip(),
                     "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                     "note": (note or "").strip() or None, "outcome_text": res["outcome_text"]}
    return doc["issued"]


def _history(p: dict) -> list[list[str]]:
    rows = []
    for r in p.get("revisions", []):
        res = r.get("results") or {}
        sm = res.get("summary") or {}
        rows.append([r["label"], (r.get("closed_at") or "")[:10],
                     " | ".join(f"{s} {sm.get(s, 0)}" for s in ("FAIL", "REVIEW", "VERIFY", "PASS")) if sm else "Not checked"])
    return rows


def _cover(p: dict, s: dict) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=14 * mm, rightMargin=14 * mm, topMargin=14 * mm,
                            bottomMargin=14 * mm, title="RCN DesignGuard - Ready for issue")
    ss = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=ss["Title"], fontSize=18, leading=22, alignment=0, textColor=reporting.INK)
    h2 = ParagraphStyle("h2", parent=ss["Heading2"], fontSize=11, leading=14, textColor=reporting.INK, spaceBefore=8)
    cell = ParagraphStyle("c", parent=ss["Normal"], fontSize=9, leading=11.5)
    cellb = ParagraphStyle("cb", parent=cell, fontName="Helvetica-Bold")
    small = ParagraphStyle("s", parent=ss["Normal"], fontSize=8, leading=10, textColor=colors.HexColor("#4A5866"))
    res = p["results"]
    sm = res["summary"]
    label = revisions.current_label(p)
    info = [("Job", f"{p.get('name') or '-'}{'  (' + p['job_ref'] + ')' if p.get('job_ref') else ''}"),
            ("Address", ", ".join(x for x in (p.get("lot"), p.get("address"), p.get("suburb"), p.get("state")) if x) or "-"),
            ("Drawing revision", label),
            ("Drawings", ", ".join(f["name"] for f in p.get("files", [])) or "-"),
            ("Check run", res["assessed_at"].replace("T", " ")),
            ("Findings", f"PASS {sm['PASS']} | FAIL 0 | REVIEW 0 | VERIFY 0 | Rules applied {res['rules_applied']} "
                         f"({res['rules_validated']} validated, {res['rules_draft']} draft)"),
            ("Compliance guide", "; ".join(reporting.guide_line(g) for g in res.get("guides", [])) or "None applied"),
            ("Signed off by", s["by"]),
            ("Signed off on", s["at"].replace("T", " ").replace("+00:00", " UTC")),
            ("Note", s.get("note") or "-")]
    prev = (p.get("revisions") or [])[-1:] if p.get("revisions") else []
    if prev and prev[0].get("results"):
        f = revisions.compare(p, prev[0]["label"], "current")["findings"]
        info.append((f"Since revision {prev[0]['label']}",
                     f"{len(f['resolved'])} resolved, {len(f['new'])} new, {len(f['changed'])} changed"))
    t = Table([[Paragraph(k, cellb), Paragraph(escape(str(v)), cell)] for k, v in info],
              colWidths=[45 * mm, 224 * mm])
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9AA5B1")),
                           ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#E8F1F2")),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    flow = [Paragraph("Ready for issue: reviewer sign-off", h1),
            Paragraph(escape(res["outcome_text"]), cellb), Spacer(1, 4 * mm), t]
    hist = _history(p)
    if hist:
        ht = Table([[Paragraph(h, cellb) for h in ("Revision", "Closed", "Check")]] +
                   [[Paragraph(escape(c), cell) for c in r] for r in hist], colWidths=[30 * mm, 35 * mm, 204 * mm])
        ht.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9AA5B1")),
                                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E8F1F2"))]))
        flow += [Paragraph("Earlier revisions", h2), ht]
    flow += [Spacer(1, 6 * mm),
             Paragraph("This pack holds: this sign-off, the compliance report, and each PDF drawing marked up with its "
                       "findings. The sign-off is the reviewer's decision; DesignGuard reports only that it found no "
                       "breaches against the configured rules. It is not a certification of compliance.", small),
             Paragraph(reporting.DISCLAIMER, small)]
    doc.build(flow)
    return buf.getvalue()


def pack(p: dict) -> bytes:
    s = current(p)
    if not s:
        raise HTTPException(409, "Sign off the current revision as ready for issue first.")
    w = PdfWriter()
    parts = [_cover(p, s), reporting.pdf_report(p, p["results"])]
    parts += [annotate.annotate_pdf(filestore.path_for(f["key"]), f["name"], p["results"])
              for f in p.get("files", []) if f.get("type") == "pdf"]
    for part in parts:
        for page in PdfReader(io.BytesIO(part)).pages:
            w.add_page(page)
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()
