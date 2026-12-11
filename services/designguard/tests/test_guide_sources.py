"""Local documents a compliance guide relies on beyond the R-Codes (app/guide_sources.py)."""
import io
import json

import pdfplumber

from app import guide_report, guide_sources
from app.config import SOURCE_CITATIONS_FILE, SOURCES_FILE


def _row(rid, item, sub, reference, results):
    return {"id": rid, "item": item, "sub": sub, "reference": reference, "values": {c: "x" for c in results},
            "results": {c: {"status": s} for c, s in results.items()}, "review": {}}


GUIDE = {"id": "g1", "name": "City of Armadale guide", "authority_slug": "armadale", "codes": ["R15", "R40"],
         "tables_not_read": ["Table 3 - Estates"],
         "rows": [_row("r1", "Street Setbacks", "Primary Street", "WA R-Codes Vol 1 / TPS 4 Clause 4.2 & PLN 3.1",
                       {"R15": "source_needed", "R40": "match"}),
                  _row("r2", "Building Height", "Top of Wall", "WA R-Codes Vol 1 Part B (Table 3) / Part C",
                       {"R15": "mismatch"}),
                  _row("r3", "Crossovers", "All lots", "City of Armadale Crossover Specs / WA R-Codes Sec 5.3.5",
                       {"ALL": "checklist"}),
                  _row("r4", "Urban zones", "Growth corridors", "TPS 4 Part 5 & Approved Structure Plans / LDPs",
                       {"ALL": "needs_judgement"})]}


def test_citations_keep_local_documents_and_drop_rcodes_parts():
    assert guide_sources.citations("WA R-Codes Vol 1 / TPS 4 Clause 4.2 & PLN 3.1") == ["TPS 4 Clause 4.2 & PLN 3.1"]
    assert guide_sources.citations("WA R-Codes Sec 5.2.1 & 5.3.5 / Armadale PLN 3.1") == ["Armadale PLN 3.1"]
    assert guide_sources.citations("WA R-Codes Vol 1 Part B (Table 3) / Part C") == []
    assert guide_sources.citations("Stockland Corner & Park Lot Guidelines") == ["Stockland Corner & Park Lot Guidelines"]


def test_a_citation_maps_to_the_register_only_for_its_own_council():
    cat = guide_sources._catalogue()
    assert guide_sources.sources_for("TPS 4 Clause 4.2 & PLN 3.1", GUIDE, cat) == ["armadale-tps4", "armadale-pln-3-1"]
    other = {"name": "City of Rockingham guide", "authority_slug": "rockingham"}
    assert guide_sources.sources_for("TPS 4 Clause 4.2", other, cat) == []


def test_local_documents_group_unsettled_cells_by_cited_document():
    register = {"armadale-tps4": {"id": "armadale-tps4", "title": "Town Planning Scheme No. 4", "issuer": "City of Armadale",
                                  "edition": "Not confirmed yet", "status": "current", "checked_on": None}}
    ld = guide_sources.local_documents(GUIDE, register)
    by = {d["source_id"] or d["cited_as"][0]: d for d in ld["documents"]}
    assert [c["code"] for c in by["armadale-tps4"]["cells"]] == ["R15", "ALL"]   # the R40 match needs nothing
    assert by["armadale-tps4"]["source"]["edition"] == "Not confirmed yet"
    assert by["armadale-pln-3-1"]["source"] is None   # in the catalogue, not (yet) in this register
    assert by["LDPs"]["lot_specific"] is True and by["LDPs"]["source_id"] is None
    assert [c["row_id"] for c in by["armadale-crossover-specs"]["cells"]] == ["r3"]
    assert [(c["row_id"], c["status"]) for c in ld["uncited"]] == [("r2", "mismatch")]
    assert ld["tables_not_read"] == ["Table 3 - Estates"]
    assert ld["documents"][-1]["lot_specific"]   # lot plans after register documents


def test_every_catalogued_citation_points_at_a_seeded_source():
    seeded = {s["id"]: s for s in json.loads(SOURCES_FILE.read_text(encoding="utf-8"))}
    for c in json.loads(SOURCE_CITATIONS_FILE.read_text(encoding="utf-8")):
        assert c["source_id"] in seeded, c
        assert seeded[c["source_id"]]["edition"]   # required; "Not confirmed yet" until a person checks it


def test_guide_report_lists_local_documents_and_unread_tables():
    for row in GUIDE["rows"]:
        for res in row["results"].values():
            res.setdefault("note", "")
    pdf = guide_report.guide_report_pdf(GUIDE, "Quinn", local=guide_sources.local_documents(GUIDE, {}))
    with pdfplumber.open(io.BytesIO(pdf)) as doc:
        text = " ".join(p.extract_text() or "" for p in doc.pages)
    assert "Beyond the R-Codes: local documents to check" in text
    assert "Lot-specific: check the plan for the lot" in text
    assert "No local document cited" in text
    assert "Not read from the PDF: Table 3 - Estates" in text
