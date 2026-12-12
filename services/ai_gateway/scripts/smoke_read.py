"""Smoke test of the local model: read redlines from each page of a PDF. No DB, no file store.
Usage: python scripts/smoke_read.py [pdf]   (needs Ollama at AI_LOCAL_URL with the model pulled)"""
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app import pages, prompts, validate  # noqa: E402
from app.config import settings  # noqa: E402
from app.providers.ollama import OllamaProvider  # noqa: E402

DEFAULT_PDF = ROOT.parent / "quality_gate" / "samples" / "original_markup_DEMO.pdf"
LONG_EDGE = 1280  # same as the gateway's LOCAL setting


def main() -> int:
    pdf = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PDF
    s = settings()
    provider = OllamaProvider(s.local_url, s.local_model, s.local_timeout_s)
    ready, reason = provider.status()
    if not ready:
        print(f"Ollama not ready at {s.local_url}: {reason}")
        return 1
    total = 0
    for page in range(1, pages.page_count(pdf, pdf.name) + 1):
        image = pages.render(pdf, pdf.name, page, LONG_EDGE)
        t0 = time.time()
        r = provider.run(prompts.SYSTEM, prompts.read_prompt(pdf.name, page), [image], prompts.READ_SCHEMA)
        items = validate.clean_items(r.data)
        total += len(items)
        print(f"Page {page}: {len(items)} item(s) in {time.time() - t0:.1f}s")
        for it in items:
            print(f"  - {it['description']} [{it['location']}] ({it['confidence']})")
    print(f"Expected 3 redlines; found {total}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
