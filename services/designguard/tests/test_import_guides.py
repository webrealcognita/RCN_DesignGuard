"""Bulk import of the compliance team's guide folder (scripts/import_guides.py). Fictional names only."""
import sys
from pathlib import Path

import pytest

from app import guides
from tests.guide_fixtures import make_table_pdf

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import import_guides as ig  # noqa: E402


@pytest.fixture
def team_folder(tmp_path):
    pdf = make_table_pdf(tmp_path).read_bytes()
    root = tmp_path / "Compliance"
    files = {
        "WA/WA_Residential_Compliance_Reference_Guide.pdf": pdf,
        "WA/COUNCIL/PDF/City_of_Testvale_Residential_Compliance_Reference_Guide.pdf": pdf,
        "WA/DEVELOPER/Sampleland_All_WA_Communities_Compliance_Guide.pdf": pdf,
        "VIC/COUNCIL/PDF/Mockton_Residential_Planning_Compliance_Guide_2026_A3_Landscape.pdf": pdf,
        "VIC/COUNCIL/PDF/Mockton_Residential_Planning_Compliance_and_Drawing_Review_Guide_2026_V1_0 2.pdf": pdf,
        "VIC/COUNCIL/PDF/Mockton_Clause 57.pdf": pdf,
        "VIC/COUNCIL/DOC/Mockton_Residential_Planning_Compliance_Guide_2026.docx": b"word",
        "VIC/COUNCIL/DOC/Fakeshire_Residential_Planning_Checklist_2026.docx": b"word",
        "VIC/COUNCIL/DOC/~$keshire_Residential.docx": b"lock",
        "VIC/Thumbs.db": b"x",
        "Schedule_Guide.pdf": pdf,
    }
    for rel, data in files.items():
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
    return root


def test_names_and_short_names():
    assert ig.guide_name("Bayside_Residential_Planning_Compliance_and_Drawing_Review_Guide_2026_V1_0 2") == (
        "Bayside Residential Planning Compliance and Drawing Review Guide 2026 V1.0")
    assert ig.short_name("City of Port Adelaide Enfield Residential Compliance Guide", "SA", "council") == (
        "port-adelaide-enfield")
    assert ig.short_name("Light Regional Council Residential Compliance Guide", "SA", "council") == "light"
    assert ig.short_name("Sampleland All WA Communities Compliance Guide", "WA", "estate") == "sampleland"
    assert ig.short_name("WA Residential Compliance Reference Guide", "WA", "state") == "wa-state"


def test_plan_sorts_the_folder(team_folder):
    items, skipped = ig.plan(team_folder)
    got = {(i.state, i.authority, i.slug): i.path.name for i in items}
    assert got == {
        ("WA", "state", "wa-state"): "WA_Residential_Compliance_Reference_Guide.pdf",
        ("WA", "council", "testvale"): "City_of_Testvale_Residential_Compliance_Reference_Guide.pdf",
        ("WA", "estate", "sampleland"): "Sampleland_All_WA_Communities_Compliance_Guide.pdf",
    }
    why = {Path(f).name: w for f, w in skipped}
    for two in ("Mockton_Residential_Planning_Compliance_Guide_2026_A3_Landscape.pdf",
                "Mockton_Residential_Planning_Compliance_and_Drawing_Review_Guide_2026_V1_0 2.pdf"):
        assert why[two].startswith("2 PDFs for one guide")  # a person chooses; file dates are not trusted
    assert why["Mockton_Clause 57.pdf"].startswith("not a guide")
    assert why["Schedule_Guide.pdf"] == "no state folder"
    assert why["Fakeshire_Residential_Planning_Checklist_2026.docx"].startswith("Word file with no PDF")
    assert "Mockton_Residential_Planning_Compliance_Guide_2026.docx" not in why  # its PDF is imported
    assert "~$keshire_Residential.docx" not in why


def test_import_creates_unreviewed_guides_and_is_safe_to_rerun(team_folder):
    dry = ig.run(team_folder, "Test Importer", dry_run=True)
    assert sum(r["result"] == "would import" for r in dry) == 3
    assert not any(g["authority_slug"] == "testvale" for g in guides.list_all())

    report = ig.run(team_folder, "Test Importer", dry_run=False)
    done = [r for r in report if r["result"] == "imported"]
    assert len(done) == 3 and all(r["rows"] > 0 for r in done)
    g = guides.get(next(r["id"] for r in done if r["slug"] == "testvale"))
    assert (g["state"], g["authority"], g["published_on"], g["rows_confirmed_by"]) == ("WA", "council", None, None)

    again = ig.run(team_folder, "Test Importer", dry_run=False)
    assert not any(r["result"] == "imported" for r in again)
    assert sum(r.get("note") == "already in DesignGuard" for r in again) == 3
    for r in done:
        guides.delete(r["id"], "Test Importer")


def test_guide_with_no_readable_rows_is_not_added(team_folder, monkeypatch):
    real = guides.extract
    monkeypatch.setattr(guides, "extract", lambda p: real(p) | {"rows": []})
    report = ig.run(team_folder, "Test Importer", dry_run=False)
    assert not any(r["result"] == "imported" for r in report)
    assert sum(r.get("note") == "no rows could be read from this layout yet" for r in report) == 3
    assert not any(g["authority_slug"] in ("testvale", "sampleland", "wa-state") for g in guides.list_all())
