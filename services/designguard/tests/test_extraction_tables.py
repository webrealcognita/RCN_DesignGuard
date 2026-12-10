"""Drawing reader on setback tables (required vs achieved) and floor area schedules. Made-up sample text only."""
from reportlab.lib.pagesizes import A3
from reportlab.pdfgen import canvas

from app import extraction


def _pdf(tmp_path, lines, name="sample.pdf"):
    path = tmp_path / name
    c = canvas.Canvas(str(path), pagesize=A3)
    y = 1100
    for line in lines:
        c.drawString(60, y, line)
        y -= 18
    c.save()
    return path


def _values(ex, key):
    return [m["value"] for m in ex["measures"][key]]


SETBACK_TABLE = [
    "SITE AREA 410.0m2",
    "SETBACK: REQ. ACHIEVED",
    "GARAGE SETBACK 4.5m MIN 5.10m",
    "FRONT SETBACK 2.0m MIN 4.10m",
    "SIDE SETBACK 1.0m MIN 1.25m",
]


def test_setback_table_reads_the_achieved_column(tmp_path):
    ex = extraction.extract(_pdf(tmp_path, SETBACK_TABLE))
    assert _values(ex, "front_setback_m") == [4.10]
    assert _values(ex, "side_setback_m") == [1.25]
    assert _values(ex, "site_area_m2") == [410.0]


def test_two_figures_without_a_table_header_keep_both(tmp_path):
    # Without a REQ / ACHIEVED header the reader cannot tell which figure is the design: keep both, so a single-value
    # measure becomes a conflict (VERIFY) and a min/max measure takes the governing figure.
    ex = extraction.extract(_pdf(tmp_path, ["FRONT SETBACK 6.0m (MIN 4.0m)"]))
    assert sorted(_values(ex, "front_setback_m")) == [4.0, 6.0]


def test_single_figure_unchanged(tmp_path):
    ex = extraction.extract(_pdf(tmp_path, ["FRONT SETBACK 5.5m", "REAR SETBACK: 6000mm"]))
    assert _values(ex, "front_setback_m") == [5.5]
    assert _values(ex, "rear_setback_m") == [6.0]


def test_single_storey_floor_area_schedule_gives_the_footprint(tmp_path):
    ex = extraction.extract(_pdf(tmp_path, [
        "FLOOR AREA SCHEDULE", "ALFRESCO 15.20 m²", "GARAGE 31.00 m²", "GROUND FLOOR 142.30 m²", "PORCH 2.00 m²",
        "TOTAL 190.50 m²", "Sample Builder Pty Ltd, Level 5, 1 Example Road"]))  # title-block "Level 5" is no storey
    assert _values(ex, "building_footprint_m2") == [190.5]


def test_two_storey_schedule_is_not_a_footprint(tmp_path):
    ex = extraction.extract(_pdf(tmp_path, [
        "FLOOR AREA SCHEDULE", "GROUND FLOOR 120.00 m²", "FIRST FLOOR 95.00 m²", "TOTAL 215.00 m²"]))
    assert _values(ex, "building_footprint_m2") == []
