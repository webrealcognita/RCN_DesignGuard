"""Pages with no text layer read by OCR. The OCR model is faked (its lines are given), so these run fast and the same
everywhere. What OCR reads is located, marked `ocr`, and never passes or fails a check alone (invariant 3)."""
import pdfplumber
import pytest
from reportlab.lib.pagesizes import A3
from reportlab.pdfgen import canvas

from app import engine, extraction, guides, ocr
from tests.guide_fixtures import HEADER, ROWS, make_tables_pdf


def _line(text, x0, top, x1=None, bottom=None):
    return {"text": text, "x0": x0, "x1": x0 + 6 * len(text) if x1 is None else x1, "top": top,
            "bottom": top + 10 if bottom is None else bottom, "score": 0.9}


@pytest.fixture
def fake_ocr(monkeypatch):
    def use(lines):
        monkeypatch.setattr(ocr, "available", lambda: True)
        monkeypatch.setattr(ocr, "lines", lambda page: lines)
    return use


def _scan(tmp_path):
    """A sheet with no text layer (only drawn lines), like a scanned drawing."""
    path = tmp_path / "scan.pdf"
    c = canvas.Canvas(str(path), pagesize=A3)
    c.rect(40, 40, 300, 200)
    c.save()
    return path


def test_page_text_joins_lines_into_rows():
    lines = [_line("FRONT SETBACK 4.5m", 10, 130), _line("SITE", 10, 100), _line("AREA 410m2", 50, 101)]
    assert ocr.page_text(lines) == "SITE AREA 410m2\nFRONT SETBACK 4.5m"


def test_joined_words_are_split():
    assert ocr._spaced("ComplianceItem") == "Compliance Item"
    assert ocr._spaced("R40 (Infill)") == "R40 (Infill)"


@pytest.mark.parametrize("read,fixed", [("7.O STARS", "7.0 STARS"), ("R4O", "R40"), ("1O.5m", "10.5m"),
                                        ("2No. bins", "2No. bins"), ("Open space", "Open space")])
def test_letter_o_inside_a_number_is_zero(read, fixed):
    assert ocr._spaced(read) == fixed


def test_scanned_drawing_is_read_by_ocr_and_marked(tmp_path, fake_ocr):
    fake_ocr([_line("SITE AREA 410.0m2", 60, 100), _line("FRONT SETBACK 4.10m", 60, 120)])
    ex = extraction.extract(_scan(tmp_path))
    (front,) = ex["measures"]["front_setback_m"]
    assert front["value"] == 4.1 and front["ocr"] is True and front["page"] == 1
    assert front["bbox"] == [60, 120, 60 + 6 * len("FRONT SETBACK 4.10m"), 130]   # located for the redline
    assert [m["value"] for m in ex["measures"]["site_area_m2"]] == [410.0]
    assert ex["ocr_pages"] == [1] and "read by OCR" in ex["warnings"][0]
    assert "FRONT SETBACK 4.10m" in ex["page_text"][0]


def test_scan_without_ocr_asks_for_manual_measurements(tmp_path):
    ex = extraction.extract(_scan(tmp_path))
    assert ex["ocr_pages"] == [] and not any(ex["measures"].values())
    assert "OCR is not installed" in ex["warnings"][0] and "manually" in ex["warnings"][0]


# ------------------------------------------------------------------ engine: an OCR figure alone is VERIFY
RULE = {"id": "T-FS", "title": "Front setback", "type": "min", "measure": "front_setback_m", "value": 6,
        "severity": "high", "clause": "Clause X", "validated": True}


def _file(name, value, ocr_read=True, key="front_setback_m"):
    ev = {"value": value, "page": 1, "text": f"{value}m", "bbox": [0, 0, 1, 1]} | ({"ocr": True} if ocr_read else {})
    return {"name": name, "measures": {key: [ev]}}


@pytest.mark.parametrize("value", [4.1, 7.0])
def test_ocr_reading_is_verify_never_pass_or_fail(value):
    M = engine.resolve({"files": [_file("scan.pdf", value)], "manual": {}})
    assert M["front_setback_m"]["unconfirmed"] == ["ocr"]
    f = engine.evaluate_rule(RULE, M, {})
    assert f["status"] == "VERIFY" and "OCR" in f["explanation"]
    assert "manual measurement" in f["corrective_action"] and f["evidence"][0]["ocr"] is True


def test_text_layer_value_confirms_the_ocr_reading():
    M = engine.resolve({"files": [_file("scan.pdf", 4.1), _file("plan.pdf", 4.1, ocr_read=False)], "manual": {}})
    assert M["front_setback_m"]["unconfirmed"] == []
    assert engine.evaluate_rule(RULE, M, {})["status"] == "FAIL"


def test_manual_measurement_replaces_the_ocr_reading():
    M = engine.resolve({"files": [_file("scan.pdf", 4.1)], "manual": {"front_setback_m": 4.1}})
    assert not M["front_setback_m"].get("unconfirmed")
    assert engine.evaluate_rule(RULE, M, {})["status"] == "FAIL"


def test_ratio_from_an_ocr_reading_is_ocr():
    files = [_file("scan.pdf", 300.0, key="building_footprint_m2"), _file("plan.pdf", 400.0, False, "site_area_m2")]
    M = engine.resolve({"files": files, "manual": {}})
    assert M["site_coverage_pct"]["unconfirmed"] == ["ocr"]
    rule = {**RULE, "type": "max", "measure": "site_coverage_pct", "value": 50}
    assert engine.evaluate_rule(rule, M, {})["status"] == "VERIFY"


# ------------------------------------------------------------------ guides: a table whose text only OCR can read
def test_guide_without_a_text_layer_is_read_by_ocr(tmp_path, fake_ocr):
    grid = HEADER + ROWS
    path = make_tables_pdf(tmp_path, [[[""] * len(r) for r in grid]], name="scan_guide.pdf")   # ruled, no text
    with pdfplumber.open(str(path)) as pdf:
        (table,) = pdf.pages[0].find_tables()
        lines = [_line(text, (box[0] + box[2]) / 2 - 2, (box[1] + box[3]) / 2 - 1, (box[0] + box[2]) / 2 + 2,
                       (box[1] + box[3]) / 2 + 1)
                 for row, texts in zip(table.rows, grid) for box, text in zip(row.cells, texts) if box and text]
    fake_ocr(lines)
    g = guides.extract(path)
    assert g["readable"] and g["ocr"] is True and g["codes"] == ["R20", "R40", "R60"]
    row = next(r for r in g["rows"] if r["key"] == "primary_street_setback_m")
    assert row["values"] == {"R20": "6.0m", "R40": "4.0m", "R60": "3.0m"}
