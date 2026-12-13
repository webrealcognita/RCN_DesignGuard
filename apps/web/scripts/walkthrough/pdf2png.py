"""Render one PDF page to PNG for the walkthrough's document preview: pdf2png.py IN.pdf OUT.png [PAGE] [WIDTH].

Uses pypdfium2 (already installed with the engine's pdfplumber). PAGE is 1-based; a page past the end renders the last.
"""
import sys

import pypdfium2 as pdfium


def main() -> None:
    src, dst = sys.argv[1], sys.argv[2]
    page_no = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    width = int(sys.argv[4]) if len(sys.argv) > 4 else 2000
    pdf = pdfium.PdfDocument(src)
    page = pdf[min(max(page_no, 1), len(pdf)) - 1]
    scale = width / page.get_width()
    page.render(scale=scale).to_pil().save(dst)
    print(len(pdf))


if __name__ == "__main__":
    main()
