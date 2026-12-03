"""Edit guide details and delete guides (WA compliance)."""
import json

import pytest
from fastapi.testclient import TestClient

from app import guides, rcodes_ref, rules
from app.config import PUBLISHED_RULES_DIR
from app.main import app
from tests.guide_fixtures import make_table_pdf

c = TestClient(app)
ROWS = [["Street Setbacks", "Primary Street", "6.0m", "4.0m", "2.0m", "", "WA R-Codes Vol 1", ""]]


@pytest.fixture
def gid(tmp_path):
    before = rcodes_ref.load()
    rcodes_ref.verify("Ref Reviewer")
    g = guides.create("Edittown guide", "council", "edittown", "WA", make_table_pdf(tmp_path, rows=ROWS).read_bytes(), [])
    yield g["id"]
    rcodes_ref.save(before)
    for f in PUBLISHED_RULES_DIR.rglob("edittown.json*"):
        f.unlink()


def publish(gid):
    guides.confirm_rows(gid, guides.get(gid)["rows"], "Row Checker")
    guides.save(guides.compare(guides.get(gid)))
    row = guides.get(gid)["rows"][0]
    guides.decide(gid, row["id"], "R40", "correct", "Reviewer", value="3m")
    return guides.publish(gid, "Publisher")


def test_edit_name_and_links(gid):
    g = guides.update_meta(gid, "Editor", name="Edittown guide v2", links=[{"label": "LPP", "url": "https://example.org"}])
    assert g["name"] == "Edittown guide v2" and g["links"][0]["url"] == "https://example.org"
    assert guides.get(gid)["edited_by"] == "Editor"


def test_edit_needs_name_and_nonblank_title(gid):
    with pytest.raises(ValueError):
        guides.update_meta(gid, "  ", name="x")
    with pytest.raises(ValueError):
        guides.update_meta(gid, "Editor", name="   ")


def test_edit_authority_fields_before_publish(gid):
    g = guides.update_meta(gid, "Editor", authority="estate", authority_slug="edittown", state="WA")
    assert g["authority"] == "estate"


def test_authority_fields_locked_after_publish(gid):
    publish(gid)
    with pytest.raises(ValueError, match="(?i)published"):
        guides.update_meta(gid, "Editor", authority_slug="othertown")
    assert guides.update_meta(gid, "Editor", name="Renamed", authority_slug="edittown")["name"] == "Renamed"


def test_delete_removes_guide_and_pdf(gid):
    pdf = guides.pdf_path(gid)
    assert pdf.exists()
    guides.delete(gid, "Deleter")
    assert not pdf.exists()
    with pytest.raises(KeyError):
        guides.get(gid)


def test_delete_needs_name(gid):
    with pytest.raises(ValueError):
        guides.delete(gid, "")


def test_delete_published_guide_stops_its_rules(gid):
    path = publish(gid)
    assert any(r["id"].startswith("EDITTOWN-") for r in rules.load_all())
    assert guides.delete(gid, "Deleter")["rules_withdrawn"] is True
    assert not path.exists() and path.with_suffix(".json.deleted").exists()
    assert not any(r["id"].startswith("EDITTOWN-") for r in rules.load_all())


def test_delete_keeps_rules_published_by_another_version(gid, tmp_path):
    path = publish(gid)
    other = guides.create("Edittown old", "council", "edittown", "WA", make_table_pdf(tmp_path, rows=ROWS).read_bytes(), [])
    guides.delete(other["id"], "Deleter")
    assert path.exists()


def test_api_edit_and_delete(gid):
    r = c.patch(f"/api/guides/{gid}", json={"by": "Editor", "name": "Via API", "links": [{"label": "x", "url": "javascript:alert(1)"}]})
    assert r.status_code == 200 and r.json()["name"] == "Via API" and r.json()["links"] == []
    assert c.patch(f"/api/guides/{gid}", json={"by": "Editor", "authority_slug": "Bad Slug"}).status_code == 422
    assert c.request("DELETE", f"/api/guides/{gid}", json={"by": ""}).status_code == 422
    assert c.request("DELETE", f"/api/guides/{gid}", json={"by": "Deleter"}).status_code == 200
    assert c.get(f"/api/guides/{gid}").status_code == 404
    assert c.request("DELETE", "/api/guides/nope-1", json={"by": "Deleter"}).status_code == 404
