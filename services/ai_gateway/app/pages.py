"""Render a PDF page or image to PNG bytes for the vision models."""
import io
from pathlib import Path

import pypdfium2 as pdfium
from PIL import Image, ImageOps, UnidentifiedImageError

IMAGE_EXT = {".png", ".jpg", ".jpeg"}


class PageError(Exception):
    pass


def _ext(filename: str) -> str:
    return Path(filename).suffix.lower()


def page_count(path: Path, filename: str) -> int:
    ext = _ext(filename)
    if ext in IMAGE_EXT:
        return 1
    if ext == ".pdf":
        pdf = pdfium.PdfDocument(str(path))
        try:
            return len(pdf)
        finally:
            pdf.close()
    raise PageError("Only PDF, PNG and JPG files can be read by AI.")


def render(path: Path, filename: str, page: int, long_edge: int) -> bytes:
    try:
        return _render(path, filename, page, long_edge)
    except (pdfium.PdfiumError, UnidentifiedImageError, Image.DecompressionBombError, OSError) as exc:
        raise PageError(f"{filename} could not be read.") from exc


def _flatten(img: Image.Image) -> Image.Image:
    """RGB with any transparency shown on white (black markup stays readable)."""
    if img.mode == "P" and "transparency" in img.info:
        img = img.convert("RGBA")
    if img.mode in ("RGBA", "LA"):
        base = Image.new("RGB", img.size, "white")
        base.paste(img, mask=img.getchannel("A"))
        return base
    return img.convert("RGB")


def _render(path: Path, filename: str, page: int, long_edge: int) -> bytes:
    count = page_count(path, filename)
    if not 1 <= page <= count:
        raise PageError(f"{filename} has no page {page}.")
    if _ext(filename) == ".pdf":
        pdf = pdfium.PdfDocument(str(path))
        try:
            pg = pdf[page - 1]
            w, h = pg.get_size()
            img = pg.render(scale=long_edge / max(w, h)).to_pil()
        finally:
            pdf.close()
    else:
        img = Image.open(path)
        img.load()
    img = _flatten(ImageOps.exif_transpose(img))
    img.thumbnail((long_edge, long_edge))
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()
