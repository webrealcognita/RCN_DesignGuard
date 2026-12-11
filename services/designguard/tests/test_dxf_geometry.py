"""DXF geometry: dimensions that name what they measure, and closed outlines on named layers. Made-up drawings only."""
import ezdxf
import pytest

from app import engine, extraction


def _dxf(tmp_path, units=4, texts=(), build=None):
    doc = ezdxf.new(units=units)
    msp = doc.modelspace()
    for i, t in enumerate(texts):
        msp.add_text(t, dxfattribs={"height": 350, "insert": (0, -5000 - i * 600)})
    if build:
        build(msp)
    path = tmp_path / "site.dxf"
    doc.saveas(path)
    return path


def _rect(msp, x, y, w, h, layer, closed=True):
    msp.add_lwpolyline([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], close=closed, dxfattribs={"layer": layer})


def _dim(msp, length, text="<>", layer="DIM"):
    msp.add_linear_dim(base=(0, -1500), p1=(0, 0), p2=(length, 0), text=text, dxfattribs={"layer": layer}).render()


def _vals(ex, key):
    return sorted(m["value"] for m in ex["measures"][key])


def test_outlines_on_named_layers_give_areas(tmp_path):
    def build(msp):
        _rect(msp, 0, 0, 20000, 25000, "LOT-BOUNDARY")                 # 500 m²
        _rect(msp, 2000, 4500, 10000, 12000, "BUILDING_FOOTPRINT")      # 120 m²
        _rect(msp, 12000, 4500, 6000, 5000, "BUILDING_FOOTPRINT")       # + 30 m² (garage)
        _rect(msp, 0, 20000, 20000, 5000, "LANDSCAPE")                  # 100 m²
        _rect(msp, -1000, -1000, 40000, 30000, "SITE PLAN")             # sheet border: not the site
        _rect(msp, 1000, 1000, 3000, 3000, "BUILDING_FOOTPRINT", closed=False)   # open: not an area
    ex = extraction.extract(_dxf(tmp_path, build=build))
    assert _vals(ex, "site_area_m2") == [500.0]
    assert _vals(ex, "building_footprint_m2") == [150.0]
    assert _vals(ex, "landscaped_area_m2") == [100.0]
    (lot,) = ex["measures"]["site_area_m2"]
    assert lot["geometry"] is True and lot["point"] == [10000.0, 12500.0] and "LOT-BOUNDARY" in lot["text"]


def test_dimensions_count_when_text_or_layer_names_the_measure(tmp_path):
    def build(msp):
        _dim(msp, 4500, text="FRONT SETBACK <>")
        _dim(msp, 1200, layer="SIDE-SETBACK")
        _dim(msp, 9999)                                   # plain dimension on DIM: measures nothing named
    ex = extraction.extract(_dxf(tmp_path, build=build))
    assert _vals(ex, "front_setback_m") == [4.5] and _vals(ex, "side_setback_m") == [1.2]
    assert sum(len(v) for v in ex["measures"].values()) == 2


def test_metres_drawing(tmp_path):
    ex = extraction.extract(_dxf(tmp_path, units=6, build=lambda msp: _rect(msp, 0, 0, 16, 32, "LOT")))
    assert _vals(ex, "site_area_m2") == [512.0]


def test_drawing_without_units_reads_text_only(tmp_path):
    ex = extraction.extract(_dxf(tmp_path, units=0, texts=["SITE AREA 512 m2"],
                                 build=lambda msp: _rect(msp, 0, 0, 20, 20, "LOT-BOUNDARY")))
    assert _vals(ex, "site_area_m2") == [512.0] and "not measured" in ex["warnings"][0]


@pytest.mark.parametrize("stated,drawn", [("500.4", [500.4]), ("500", [500.0])])
def test_drawn_area_agreeing_with_the_text_adds_no_conflict(tmp_path, stated, drawn):
    # 500.4 vs 500.00 drawn: within 1%, the stated figure governs; exactly equal: the outline is extra evidence
    ex = extraction.extract(_dxf(tmp_path, texts=[f"SITE AREA {stated} m2"],
                                 build=lambda msp: _rect(msp, 0, 0, 20000, 25000, "LOT-BOUNDARY")))
    assert sorted(set(_vals(ex, "site_area_m2"))) == drawn


def test_drawn_area_differing_from_the_text_is_a_conflict(tmp_path):
    ex = extraction.extract(_dxf(tmp_path, texts=["SITE AREA 540 m2"],
                                 build=lambda msp: _rect(msp, 0, 0, 20000, 25000, "LOT-BOUNDARY")))
    assert _vals(ex, "site_area_m2") == [500.0, 540.0]
    M = engine.resolve({"files": [{"name": "site.dxf", "measures": ex["measures"]}], "manual": {}})
    assert M["site_area_m2"]["conflict"] is True and M["site_area_m2"]["value"] is None   # -> VERIFY, never PASS


def test_coverage_from_outlines(tmp_path):
    def build(msp):
        _rect(msp, 0, 0, 20000, 25000, "LOT-BOUNDARY")
        _rect(msp, 2000, 4500, 15000, 20000, "BUILDING-FOOTPRINT")   # 300 m² of 500 m² = 60 %
    ex = extraction.extract(_dxf(tmp_path, build=build))
    M = engine.resolve({"files": [{"name": "site.dxf", "measures": ex["measures"]}], "manual": {}})
    assert M["site_coverage_pct"]["value"] == pytest.approx(60.0)
    rule = {"id": "T-SC", "title": "Site coverage", "type": "max", "measure": "site_coverage_pct", "value": 50,
            "severity": "high", "clause": "Clause X", "validated": True}
    assert engine.evaluate_rule(rule, M, {})["status"] == "FAIL"
