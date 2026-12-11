"""Areas from closed outlines on named PDF layers, at the sheet's stated scale. Made-up drawings only."""
import pymupdf
import pytest

from app import engine, extraction, pdf_geometry

A3 = (1190.55, 841.89)        # landscape, points
MM = 72 / 25.4                # points per paper mm


def _pdf(tmp_path, outlines, texts=("SCALE 1:200 @ A3",), size=A3):
    """`outlines`: (layer, x mm, y mm, w m, h m) at 1:200, drawn as rectangles on PDF layers."""
    doc = pymupdf.open()
    page = doc.new_page(width=size[0], height=size[1])
    ocgs = {}
    sh = page.new_shape()
    for layer, x, y, w, h in outlines:
        ocgs.setdefault(layer, doc.add_ocg(layer))
        sh.draw_rect(pymupdf.Rect(x * MM, y * MM, (x + w * 1000 / 200) * MM, (y + h * 1000 / 200) * MM))
        sh.finish(color=(0, 0, 0), width=0.5, oc=ocgs[layer])
    sh.commit()
    for i, t in enumerate(texts):
        page.insert_text((800, 700 + i * 14), t, fontsize=9)
    path = tmp_path / "plan.pdf"
    doc.save(path)
    return path


def _vals(ex, key):
    return sorted(round(m["value"], 1) for m in ex["measures"][key])


def test_outlines_on_pdf_layers_are_measured_at_the_stated_scale(tmp_path):
    ex = extraction.extract(_pdf(tmp_path, [("LOT-BOUNDARY", 20, 20, 20, 25), ("BUILDING-FOOTPRINT", 30, 30, 10, 12),
                                            ("BUILDING-FOOTPRINT", 85, 30, 6, 5), ("SITE PLAN", 5, 5, 200, 140)]))
    assert _vals(ex, "site_area_m2") == [500.0] and _vals(ex, "building_footprint_m2") == [150.0]
    (lot,) = ex["measures"]["site_area_m2"]
    assert lot["pdf_geometry"] is True and lot["page"] == 1 and "1:200" in lot["text"]
    assert lot["bbox"] == pytest.approx([20 * MM, 20 * MM, 120 * MM, 145 * MM], abs=0.1)


def test_linework_alone_is_verify_never_pass_or_fail(tmp_path):
    ex = extraction.extract(_pdf(tmp_path, [("LOT-BOUNDARY", 20, 20, 20, 25), ("BUILDING-FOOTPRINT", 30, 30, 15, 20)]))
    M = engine.resolve({"files": [{"name": "plan.pdf", "measures": ex["measures"]}], "manual": {}})
    assert M["site_coverage_pct"]["value"] == pytest.approx(60.0, abs=0.1)
    rule = {"id": "T-SC", "title": "Site coverage", "type": "max", "measure": "site_coverage_pct", "value": 50,
            "severity": "high", "clause": "Clause X", "validated": True}
    f = engine.evaluate_rule(rule, M, {})
    assert f["status"] == "VERIFY" and "PDF linework" in f["explanation"] and "scale" in f["explanation"]


def test_drawn_area_off_the_stated_one_is_a_conflict(tmp_path):
    ex = extraction.extract(_pdf(tmp_path, [("LOT-BOUNDARY", 20, 20, 20, 25)],
                                 texts=("SCALE 1:200 @ A3", "SITE AREA 540 m2")))
    assert _vals(ex, "site_area_m2") == [500.0, 540.0]
    M = engine.resolve({"files": [{"name": "plan.pdf", "measures": ex["measures"]}], "manual": {}})
    assert M["site_area_m2"]["conflict"] is True


def test_drawn_area_agreeing_with_the_text_confirms_nothing_new(tmp_path):
    ex = extraction.extract(_pdf(tmp_path, [("LOT-BOUNDARY", 20, 20, 20, 25)],
                                 texts=("SCALE 1:200 @ A3", "SITE AREA 501 m2")))
    assert _vals(ex, "site_area_m2") == [501.0]   # within 1%: the stated figure governs, and stays confirmed


@pytest.mark.parametrize("texts,why", [
    ((), "no scale"),
    (("SCALE 1:200", "DETAIL SCALE 1:20"), "several scales"),
    (("SCALE 1:200 @ A1",), "stated for A1"),
])
def test_no_usable_scale_measures_nothing(tmp_path, texts, why):
    ex = extraction.extract(_pdf(tmp_path, [("LOT-BOUNDARY", 20, 20, 20, 25)], texts=texts))
    assert ex["measures"]["site_area_m2"] == [] and why in ex["warnings"][0]


def test_closed_chains_of_lines_are_shapes():
    p = lambda x, y: pymupdf.Point(x, y)   # noqa: E731
    sq = [("l", p(0, 0), p(10, 0)), ("l", p(10, 0), p(10, 10)), ("l", p(10, 10), p(0, 10)), ("l", p(0, 10), p(0, 0))]
    assert len(pdf_geometry.polygons({"items": sq, "closePath": False})) == 1
    assert pdf_geometry.polygons({"items": sq[:3], "closePath": False}) == []       # open
    assert len(pdf_geometry.polygons({"items": sq[:3], "closePath": True})) == 1     # closed by the path
