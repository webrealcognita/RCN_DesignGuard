from pathlib import Path

import pytest
from PIL import Image

from app import pages

SAMPLES = Path(__file__).resolve().parents[2] / "quality_gate" / "samples"


def _size(png: bytes):
    import io
    return Image.open(io.BytesIO(png)).size


def test_render_sample_pdf():
    pdf = SAMPLES / "original_markup_DEMO.pdf"
    assert pages.page_count(pdf, pdf.name) >= 1
    png = pages.render(pdf, pdf.name, 1, 1280)
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    assert max(_size(png)) <= 1280


def test_render_bad_page():
    pdf = SAMPLES / "original_markup_DEMO.pdf"
    with pytest.raises(pages.PageError, match="has no page 99"):
        pages.render(pdf, pdf.name, 99, 1280)


def test_render_image_passthrough(tmp_path):
    p = tmp_path / "wide.png"
    Image.new("RGB", (3000, 1000), "white").save(p)
    assert pages.page_count(p, "wide.png") == 1
    assert max(_size(pages.render(p, "wide.png", 1, 1280))) == 1280
    with pytest.raises(pages.PageError):
        pages.render(p, "wide.png", 2, 1280)


def test_render_rejects_xlsx():
    x = SAMPLES / "estimate_BOQ_DEMO.xlsx"
    with pytest.raises(pages.PageError):
        pages.page_count(x, x.name)
    with pytest.raises(pages.PageError):
        pages.render(x, x.name, 1, 1280)
