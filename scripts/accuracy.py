"""Score DesignGuard against a filled-in answer key.

Usage:
    python scripts/accuracy.py ANSWER_KEY.xlsx DRAWINGS_FOLDER [OUTPUT_FOLDER]

DRAWINGS_FOLDER holds the PDF/DXF files named in the answer key's Jobs sheet.
Writes a Markdown summary plus CSV detail (reading + rules) to OUTPUT_FOLDER (default: reports/).
"""
import csv
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from app.accuracy import score, summary  # noqa: E402


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__)
        return 2
    key, drawings = Path(argv[0]), Path(argv[1])
    out = Path(argv[2]) if len(argv) > 2 else ROOT / "reports"
    out.mkdir(parents=True, exist_ok=True)
    res = score(key, drawings)
    stamp = f"{datetime.now():%Y%m%d_%H%M}"
    text = summary(res)
    (out / f"accuracy_{stamp}.md").write_text(text, encoding="utf-8")
    for part in ("reading", "rules"):
        rows = res[part]
        with (out / f"accuracy_{stamp}_{part}.csv").open("w", newline="", encoding="utf-8") as f:
            if rows:
                w = csv.DictWriter(f, fieldnames=list(rows[0]))
                w.writeheader()
                w.writerows(rows)
    print(text)
    print(f"\nSaved to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
