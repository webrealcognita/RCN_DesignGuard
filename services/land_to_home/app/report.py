"""Preliminary feasibility report (A4 PDF) and the design shortlist (CSV). Every figure is labelled with where it
came from; the report says what it is not."""
import csv
import io

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .assessments import LIMIT_LABELS
from .screening import DISCLAIMER

FIELDS = ["rank", "design", "type", "status", "reasons", "footprint_m2", "coverage_pct", "permeable_pct", "mirrored",
          "living_bearing", "score", "build_indicative", "range_low", "range_high", "earthworks_indicative",
          "retaining_review", "land_plus_build"]


def shortlist_csv(row) -> str:
    res = row["result"] or {}
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(FIELDS)
    for i, r in enumerate(res.get("results") or [], start=1):
        b = r["best"] or {}
        e = b.get("earthworks") or {}
        w.writerow([i, r["product"]["name"], r["product"].get("type"), r["status_text"], " | ".join(r["failures"]),
                    r["footprint"], r["coverage"], r["permeability"], b.get("mirrored"), b.get("bearing"), b.get("score"),
                    b.get("build"), (r["range"] or [None, None])[0], (r["range"] or [None, None])[1], e.get("cost"),
                    e.get("review"), b.get("total")])
    w.writerow([])
    w.writerow(["note", DISCLAIMER])
    if row["training"]:
        w.writerow(["note", "Training example: fictional lot, designs and rates."])
    return out.getvalue()


def _p(text, style):
    return Paragraph(str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"), style)


def _table(rows, widths):
    t = Table(rows, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle([("FONT", (0, 0), (-1, -1), "Helvetica", 8), ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8),
                           ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eef1f4")), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                           ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#c9d0d6"))]))
    return t


def _money(v) -> str:
    return "-" if v is None else f"${v:,.0f}"


def report_pdf(row) -> bytes:
    ss = getSampleStyleSheet()
    body, small, h1, h2 = ss["BodyText"], ss["BodyText"].clone("small", fontSize=8, leading=10), ss["Title"], ss["Heading2"]
    doc, res, plan = row["doc"], row["result"] or {}, row["plan_result"]
    lot = doc["lot"]
    s = [_p("Preliminary feasibility report", h1)]
    if row["training"]:
        s.append(_p("TRAINING EXAMPLE - fictional lot, designs and rates. Not for any real decision.", body))
    s += [_p(f"{row['title']} - {lot.get('address') or 'address not entered'}", body),
          _p(f"Job: {row['job_ref'] or 'not linked'} | Client: {row['client'] or '-'} | Lot {lot.get('width') or '-'} x "
             f"{lot.get('depth') or '-'} m, street faces {lot.get('facing') or '-'} | State {lot.get('state') or '-'}", body),
          _p(DISCLAIMER, small), Spacer(1, 4 * mm)]
    if row["result"] and row["result_of"] != row["version"]:
        s.append(_p("The lot changed after these results were made: they are out of date until matched again.", body))
    s.append(_p("Limits used", h2))
    rows = [["Limit", "Value", "Source"]]
    for k, label in LIMIT_LABELS.items():
        lim = doc["limits"].get(k) or {}
        rows.append([label, "-" if lim.get("value") is None else f"{lim['value']:g}",
                     _p(lim.get("source") or "not stated", small)])
    s += [_table(rows, [45 * mm, 20 * mm, 115 * mm]),
          _p(f"Lot and limits confirmed: {'yes' if lot.get('verified') else 'no'} ({lot.get('source') or 'no source'}).", small)]
    if res:
        s += [_p("Designs", h2), _p(f"Product range: {res['catalogue']['name']} (v{res['catalogue']['version']}, "
                                     f"{res['catalogue']['status'].lower()}). Matched {res['run_at'][:16]} by {res['run_by']}.", small)]
        rows = [["#", "Design", "Result", "Indicative build", "Earthworks", "Why not / notes"]]
        for i, r in enumerate(res["results"], start=1):
            b = r["best"] or {}
            e = b.get("earthworks") or {}
            rows.append([i, _p(r["product"]["name"], small), _p(r["status_text"], small), _money(b.get("build")),
                         _money(e.get("cost")) if e else "-", _p("; ".join(r["failures"]) or "", small)])
        s.append(_table(rows, [8 * mm, 32 * mm, 32 * mm, 24 * mm, 20 * mm, 64 * mm]))
        s += [_p("Warnings", h2)] + [_p(f"- {w}", small) for w in res.get("warnings") or []]
    ch = row["chosen"]
    if ch:
        b = ch["best"]
        s += [_p("Chosen design", h2),
              _p(f"{ch['name']}{' (mirrored)' if b['mirrored'] else ''} at {b['rect']['x']} m from the left boundary and "
                 f"{b['rect']['y']} m from the street; indicative build {_money(b['build'])} "
                 f"({_money(ch['range'][0])} to {_money(ch['range'][1])}). Chosen by {ch['chosen_by']}.", body)]
        if b.get("earthworks"):
            e = b["earthworks"]
            s.append(_p(f"Earthworks (indicative): formation RL {e['rl']} (not finished floor level), cut {e['cut']} m³, "
                        f"fill {e['fill']} m³, retaining peak {e['peak']} m, cost {_money(e['cost'])} "
                        f"({_money(e['range'][0])} to {_money(e['range'][1])}). Rates: "
                        f"{doc['terrain'].get('rate_source') or 'source not stated'}.", small))
    if plan:
        s += [_p("Floor plan review", h2), _p(f"{plan['outcome_text']} Plan {plan['plan']['name'] or '-'} rev "
                                              f"{plan['plan']['revision'] or '-'}.", body)]
        rows = [["Check", "Actual", "Limit", "Result", "Note"]]
        for r in plan["rows"]:
            rows.append([_p(r["name"], small), "-" if r["actual"] is None else f"{r['actual']:.2f}",
                         "-" if r["limit"] is None else f"{r['limit']:.2f}", r["status"],
                         _p(" ".join(x for x in (r.get("note"), r.get("action") if r["status"] != "PASS" else "") if x), small)])
        s.append(_table(rows, [42 * mm, 18 * mm, 18 * mm, 18 * mm, 84 * mm]))
    note = row["ai_note"] or {}
    if note.get("status") == "DONE":
        s += [_p("AI explanation (a suggestion, not a decision)", h2), _p(note.get("summary") or "", small)]
        if note.get("of") != row["version"]:
            s.append(_p("Out of date: the assessment changed after it was written.", small))
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=15 * mm, bottomMargin=15 * mm,
                      title="Preliminary feasibility report").build(s)
    return buf.getvalue()
