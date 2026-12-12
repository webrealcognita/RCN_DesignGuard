"""Synthetic test files and round helpers (no client material)."""
import io
from pathlib import Path

from pypdf import PdfWriter
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

SAMPLES = Path(__file__).resolve().parent.parent / "samples"
JOB = "A1-0001-26"


def make_pdf(pages: list[list[str]]) -> bytes:
    """One PDF page per entry; each string is a text line."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    for lines in pages:
        y = 780
        for line in lines:
            c.drawString(60, y, line)
            y -= 20
        c.showPage()
    c.save()
    return buf.getvalue()


def blank_pdf(n: int) -> bytes:
    w = PdfWriter()
    for _ in range(n):
        w.add_blank_page(width=595, height=842)
    buf = io.BytesIO()
    w.write(buf)
    return buf.getvalue()


def encrypted_pdf() -> bytes:
    w = PdfWriter()
    w.add_blank_page(width=595, height=842)
    w.encrypt(user_password="secret", owner_password="owner", algorithm="RC4-128")
    buf = io.BytesIO()
    w.write(buf)
    return buf.getvalue()


def sample(name: str) -> bytes:
    return (SAMPLES / name).read_bytes()


MARKUP = ["REV A | SHEET A101 | SCALE 1:100", "REDLINE: Move bedroom 2 door 250 mm east.",
          "CHANGE REQUEST: Change window W03 width to 1200 mm."]


def round_body(store_file, job_ref=JOB, files=None, **over) -> dict:
    files = files if files is not None else [("markup.pdf", make_pdf([MARKUP]))]
    body = {"job_ref": job_ref, "client": "Demo Homes (fictional)", "job_name": "Lot 12 Sample Street",
            "region": "VIC", "client_email": "client@example.com", "ai_consent": False,
            "files": [{"key": store_file(job_ref, data), "filename": name} for name, data in files]}
    return body | over


def create_round(c, store_file, **kw) -> dict:
    r = c.post("/api/rounds", json=round_body(store_file, **kw))
    assert r.status_code == 201, r.text
    return r.json()


def approved_round(c, store_file, **kw) -> dict:
    """A round scanned, sent for approval and approved by the client (status APPROVED_FOR_DRAFTING)."""
    rnd = create_round(c, store_file, **kw)
    rid = rnd["id"]
    assert c.post(f"/api/rounds/{rid}/scan").status_code == 200
    r = c.post(f"/api/rounds/{rid}/request-approval", json={"reconciled": True})
    assert r.status_code == 200, r.text
    token = r.json()["approval_link"].rsplit("/", 1)[-1]
    r = c.post(f"/api/client/rounds/{token}/decision", json={"approved": True})
    assert r.status_code == 200, r.text
    return c.get(f"/api/rounds/{rid}").json()
