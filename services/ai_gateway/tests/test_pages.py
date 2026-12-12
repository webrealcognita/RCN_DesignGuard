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


def test_transparent_png_flattens_to_white(tmp_path):
    import io
    p = tmp_path / "t.png"
    Image.new("RGBA", (10, 10), (0, 0, 0, 0)).save(p)
    out = Image.open(io.BytesIO(pages.render(p, "t.png", 1, 100)))
    assert out.mode == "RGB" and out.getpixel((5, 5)) == (255, 255, 255)


def test_exif_orientation_is_applied(tmp_path):
    import io
    p = tmp_path / "phone.jpg"
    img = Image.new("RGB", (40, 20), "white")
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90 degrees to display
    img.save(p, exif=exif)
    assert _size(pages.render(p, "phone.jpg", 1, 100)) == (20, 40)
