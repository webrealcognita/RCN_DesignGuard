import io

import pdfplumber
import pytest
from fastapi.testclient import TestClient

from app import rcodes_ref
from app.main import app
from tests.conftest import ALL_DG_PERMS
from tests.guide_fixtures import make_table_pdf

c = TestClient(app)
FOOTER = "First-pass check for a qualified reviewer. Not an approval and not a statement of compliance."


@pytest.fixture(autouse=True)
def _restore():
    before = rcodes_ref.load()
    yield
    rcodes_ref.save(before)


def _guide(tmp_path, decide=True, c=c):
    g = c.post("/api/guides", data={"name": "Reportville guide (fictional)", "authority": "council",
                                    "authority_slug": "reportville", "state": "WA", "links": "[]"},
               files={"file": ("g.pdf", make_table_pdf(tmp_path).read_bytes(), "application/pdf")}).json()
    c.put(f"/api/guides/{g['id']}/rows", json={"rows": g["rows"], "by": "Row Checker"})
    c.post("/api/reference/wa-rcodes/verify", json={"by": "Ref Reviewer"})
    g = c.post(f"/api/guides/{g['id']}/compare").json()
    if decide:
        row = next(r for r in g["rows"] if r["key"] == "primary_street_setback_m")
        c.put(f"/api/guides/{g['id']}/review", json={"row_id": row["id"], "code": "R60", "decision": "accept",
                                                     "by": "Dee Decider", "citation": "LPP 4.19 cl 2"})
    return g["id"]


def _pages(resp):
    with pdfplumber.open(io.BytesIO(resp.content)) as pdf:
        return [p.extract_text() or "" for p in pdf.pages]


def test_report_pdf_content(tmp_path):
    gid = _guide(tmp_path)
    r = c.get(f"/api/guides/{gid}/report.pdf?format=detailed")
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    assert "attachment" in r.headers["content-disposition"]
    pages = _pages(r)
    text = "\n".join(pages)
    assert "Compliance guide check: Reportville guide (fictional)" in text
    assert "Decided 1/" in text and "Differs" in text and "Source needed" in text
    assert "Dee Decider" in text and "LPP 4.19 cl 2" in text and "Not decided" in text
    assert "R-Codes" in text and "Row Checker" in text and "Ref Reviewer" in text
    for p in pages:
        assert FOOTER in p
    assert "compliant" not in text.lower()


def test_report_works_before_comparison_or_decisions(tmp_path):
    gid = _guide(tmp_path, decide=False)
    text = "\n".join(_pages(c.get(f"/api/guides/{gid}/report.pdf?format=detailed")))
    assert "Decided 0/" in text and "Not decided" in text


def test_report_unknown_guide_404():
    assert c.get("/api/guides/nope-1/report.pdf").status_code == 404


def test_report_needs_view_permission(platform_as, tmp_path):
    gid = _guide(tmp_path, c=platform_as(ALL_DG_PERMS))
    assert platform_as(["jobs.view"]).get(f"/api/guides/{gid}/report.pdf").status_code == 403
    ok = platform_as(["designguard.view"], name="Vera Viewer").get(f"/api/guides/{gid}/report.pdf")
    assert ok.status_code == 200 and "Vera Viewer" in "\n".join(_pages(ok))

def test_default_report_is_the_guide_in_its_own_format(tmp_path):
    gid = _guide(tmp_path)
    r = c.get(f"/api/guides/{gid}/report.pdf")
    assert r.status_code == 200 and 'filename="reportville-compliance-guide.pdf"' in r.headers["content-disposition"]
    pages = _pages(r)
    text = "\n".join(pages)
    assert len(pages) <= 3
    for heading in ("Compliance Item", "Sub-Requirement", "Deemed-to-Comply", "Design Principles", "Reference",
                    "Review Status", "Meets requirement", "Needs review", "N/A", "Street Setbacks", "R20"):
        assert heading in text, heading
    assert "Dee Decider" not in text   # one of the row's three codes decided: the row still needs review
    assert "compliant" not in text.lower()
    r = c.get(f"/api/guides/{gid}/report.pdf?code=R60")
    assert 'filename="reportville-compliance-guide-R60.pdf"' in r.headers["content-disposition"]
    assert "R40" not in "\n".join(_pages(r))


def test_report_format_is_checked(tmp_path):
    gid = _guide(tmp_path, decide=False)
    assert c.get(f"/api/guides/{gid}/report.pdf?format=word").status_code == 422
