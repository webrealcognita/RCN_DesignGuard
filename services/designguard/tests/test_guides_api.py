import json

import pytest
from fastapi.testclient import TestClient

from app import rcodes_ref, rules
from app.config import PUBLISHED_RULES_DIR
from app.main import app
from tests.guide_fixtures import make_table_pdf

c = TestClient(app)


@pytest.fixture(autouse=True)
def _restore():
    before = rcodes_ref.load()
    yield
    rcodes_ref.save(before)
    for f in PUBLISHED_RULES_DIR.rglob("apitown.json*"):
        f.unlink()


def upload(tmp_path, **form):
    data = {"name": "Apitown guide", "authority": "council", "authority_slug": "apitown", "state": "WA",
            "links": json.dumps([{"label": "LPPs", "url": "https://example.org/lpp"}]), **form}
    return c.post("/api/guides", data=data,
                  files={"file": ("guide.pdf", make_table_pdf(tmp_path).read_bytes(), "application/pdf")})


def test_guide_api_flow(tmp_path):
    g = upload(tmp_path).json()
    assert g["readable"] and g["links"][0]["url"] == "https://example.org/lpp"
    gid = g["id"]
    assert c.get(f"/api/guides/{gid}/file").headers["content-type"] == "application/pdf"
    assert c.put(f"/api/guides/{gid}/rows", json={"rows": g["rows"], "by": "Row Checker"}).status_code == 200
    assert c.get("/api/reference/wa-rcodes").json()["verified"] is False
    assert c.post("/api/reference/wa-rcodes/verify", json={"by": "Ref Reviewer"}).json()["verified"] is True
    g = c.post(f"/api/guides/{gid}/compare").json()
    row = next(r for r in g["rows"] if r["key"] == "primary_street_setback_m")
    assert row["results"]["R60"]["status"] == "source_needed"   # 3.0m vs Table 3.3a 2 m; cites LPP 4.19
    assert row["results"]["R40"]["status"] == "needs_judgement"  # single house (Part B) vs grouped (Part C)
    r = c.put(f"/api/guides/{gid}/review", json={"row_id": row["id"], "code": "R60", "decision": "correct",
                                                 "by": "Reviewer", "value": "2m"})
    assert r.status_code == 200
    g = c.patch(f"/api/guides/{gid}", json={"by": "Editor", "dwelling": "single house"}).json()
    row = next(r for r in g["rows"] if r["key"] == "primary_street_setback_m")
    assert g["dwelling"] == "single house" and row["results"]["R40"]["status"] != "needs_judgement"
    assert c.patch(f"/api/guides/{gid}", json={"by": "Editor", "dwelling": "villa"}).status_code == 422
    acc = c.post(f"/api/guides/{gid}/accept-matches", json={"by": "Bulk Reviewer"}).json()
    assert acc["accepted"] >= 1 and row["review"]["R60"]["decision"] == "correct"
    assert c.post(f"/api/guides/{gid}/publish", json={"by": "Publisher"}).status_code == 200
    loaded = rules.load_for_project({"state": "WA", "council": "apitown", "density_code": "R60"})
    assert any(x["id"] == "APITOWN-primary_street_setback_m-R60" for x in loaded)
    summary = next(s for s in c.get("/api/guides").json() if s["id"] == gid)
    assert summary["decided"] == 1 + acc["accepted"] and summary["published_on"]
    kinds = {a["kind"] for a in c.get("/api/activity").json()}
    assert {"guide_upload", "guide_compare", "guide_review", "guide_publish", "reference_verify"} <= kinds


def test_upload_rejects_non_pdf(tmp_path):
    r = c.post("/api/guides", data={"name": "x", "authority": "council", "authority_slug": "apitown", "state": "WA"},
               files={"file": ("guide.txt", b"hello", "text/plain")})
    assert r.status_code == 400


def test_upload_rejects_bad_slug(tmp_path):
    assert upload(tmp_path, authority_slug="Bad Slug!").status_code == 422


def test_accept_mismatch_without_citation_422(tmp_path):
    g = upload(tmp_path).json()
    c.post("/api/reference/wa-rcodes/verify", json={"by": "Ref Reviewer"})
    g = c.post(f"/api/guides/{g['id']}/compare").json()
    row = next(r for r in g["rows"] if r["key"] == "primary_street_setback_m")
    r = c.put(f"/api/guides/{g['id']}/review", json={"row_id": row["id"], "code": "R60", "decision": "accept",
                                                    "by": "Reviewer"})
    assert r.status_code == 422 and "citation" in r.json()["detail"]


def test_unknown_guide_404():
    assert c.get("/api/guides/nope-1").status_code == 404
    assert c.post("/api/guides/nope-1/compare").status_code == 404


def test_new_edition_api(tmp_path):
    gid = upload(tmp_path).json()["id"]
    r = c.post(f"/api/guides/{gid}/edition", data={"by": "Paul"},
               files={"file": ("guide-v2.pdf", make_table_pdf(tmp_path, blank="R60").read_bytes(), "application/pdf")})
    assert r.status_code == 200 and r.json()["edition"] == 2
    assert [x["kind"] for x in r.json()["edition_changes"]] == ["changed"]
    bad = c.post(f"/api/guides/{gid}/edition", files={"file": ("x.txt", b"hi", "text/plain")})
    assert bad.status_code == 400
    assert c.post("/api/guides/nope/edition", data={"by": "Paul"},
                  files={"file": ("g.pdf", make_table_pdf(tmp_path).read_bytes(), "application/pdf")}).status_code == 404
    assert "guide_edition" in {a["kind"] for a in c.get("/api/activity").json()}
    c.request("DELETE", f"/api/guides/{gid}", json={"by": "Paul"})


def test_project_density_code_saved():
    p = c.post("/api/projects", json={"name": "WA lot", "state": "WA", "density_code": "R-MD40"}).json()
    assert p["density_code"] == "R-MD40"
    assert c.post("/api/projects", json={"name": "x", "state": "WA", "density_code": "R40; drop"}).status_code == 422
    c.delete(f"/api/projects/{p['id']}")
