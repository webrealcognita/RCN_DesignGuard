"""Bulk-import the compliance team's guide PDFs into DesignGuard (same as uploading each on the Guides page).

Folder layout (the team's own):  <STATE>/<guide>.pdf               -> state guide
                                 <STATE>/COUNCIL/**/<guide>.pdf    -> council guide
                                 <STATE>/DEVELOPER/**/<guide>.pdf  -> estate (developer) guide
Word files, lock files and Thumbs.db are ignored; a PDF whose name says neither "Guide" nor "Checklist"
(for example an official planning clause) is skipped. One guide per state + authority: when a council has
several PDFs none is imported and all are listed, so a person chooses (file dates are not trusted). A guide already in DesignGuard (same state, authority and short name) is left alone.

Imported guides start unreviewed: rows confirmed, figures decided and publishing stay with named people.

    python scripts/import_guides.py <folder> --by "Name of the person importing" [--dry-run]
"""
from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import activity, guides  # noqa: E402
from app.config import MAX_UPLOAD_MB, STATES  # noqa: E402

# Words that name the kind of body, not the body itself: "City of Blacktown" -> "blacktown".
_BODY_WORDS = r"\b(city of|borough of|the city of|city|council|shire|rural|municipal|district|regional)\b"
# The guide title starts where these words start: "City_of_Ryde_Residential_Compliance..." -> "City of Ryde".
_TITLE_START = re.compile(r"\b(residential|vpp|compliance|planning|wa compliance)\b", re.I)


@dataclass
class Item:
    path: Path
    state: str
    authority: str          # state | council | estate
    name: str
    slug: str


def _state_of(rel: Path) -> str | None:
    for part in rel.parts[:-1]:
        up = part.upper()
        if up in STATES:
            return up
        if part.replace("_", " ").title() in STATES.values():
            return next(k for k, v in STATES.items() if v == part.replace("_", " ").title())
    return None


def _authority_of(rel: Path) -> str:
    parts = {p.upper() for p in rel.parts[:-1]}
    if "DEVELOPER" in parts or "ESTATE" in parts:
        return "estate"
    return "council" if "COUNCIL" in parts else "state"


def guide_name(stem: str) -> str:
    """Readable name from a file name: underscores to spaces, a trailing copy number (" 2") dropped."""
    name = re.sub(r"\s+", " ", stem.replace("_", " ")).strip()
    name = re.sub(r"\bV(\d+) (\d+)\b", r"V\1.\2", name)   # "V1 0" -> "V1.0"
    return re.sub(r"\s+\d$", "", name)                    # "... Guide 2" (a copy) -> "... Guide"


def short_name(name: str, state: str, authority: str) -> str:
    """Short name (authority_slug) for a guide: the body's own name, lower-case, hyphenated."""
    if authority == "state":
        return f"{state.lower()}-state"
    m = _TITLE_START.search(name)
    body = name[: m.start()] if m and m.start() > 0 else name
    body = re.sub(_BODY_WORDS, " ", body, flags=re.I)
    if authority == "estate":
        body = re.sub(r"\b(all )?(wa|vic|nsw|qld|sa) communities\b|\b(wa|vic|nsw|qld|sa)\b", " ", body, flags=re.I)
    slug = re.sub(r"[^a-z0-9]+", "-", body.lower()).strip("-")
    return slug or re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60]


def _words(stem: str) -> list[str]:
    return re.findall(r"[a-z]+", stem.lower().replace("-", ""))[:3]


def _has_pdf(folder: Path, doc: Path) -> bool:
    """A PDF anywhere in the folder whose name starts with the same three words (Word copies sit elsewhere)."""
    w = _words(doc.stem)
    return any(_words(p.stem) == w for p in folder.rglob("*.pdf"))


def plan(folder: Path) -> tuple[list[Item], list[tuple[Path, str]]]:
    """(guides to import, [(file, reason skipped)])."""
    found: dict[tuple[str, str, str], list[Item]] = {}
    skipped: list[tuple[Path, str]] = []
    for p in sorted(folder.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(folder)
        if p.suffix.lower() != ".pdf":
            if p.suffix.lower() in (".docx", ".doc") and not p.name.startswith("~$") and not _has_pdf(folder, p):
                skipped.append((rel, "Word file with no PDF copy: export it to PDF, then import again"))
            continue
        if not re.search(r"guide|checklist", p.stem, re.I):
            skipped.append((rel, "not a guide (name has no Guide or Checklist)"))
            continue
        if p.stat().st_size > MAX_UPLOAD_MB * 1024 * 1024:
            skipped.append((rel, f"larger than {MAX_UPLOAD_MB} MB"))
            continue
        state = _state_of(rel)
        if not state:
            skipped.append((rel, "no state folder"))
            continue
        authority = _authority_of(rel)
        name = guide_name(p.stem)
        item = Item(p, state, authority, name, short_name(name, state, authority))
        found.setdefault((state, authority, item.slug), []).append(item)
    picked = []
    for same in found.values():
        if len(same) == 1:
            picked.append(same[0])
            continue
        # File dates are not trusted (a zip or a copy resets them): a person chooses which file is the guide.
        for it in same:
            skipped.append((it.path.relative_to(folder),
                            f"{len(same)} PDFs for one guide: keep the right one in the folder and run again"))
    return picked, skipped


def existing_keys() -> set[tuple[str, str, str]]:
    return {(g["state"], g["authority"], g["authority_slug"]) for g in guides.list_all()}


def run(folder: Path, by: str, dry_run: bool) -> list[dict]:
    items, skipped = plan(folder)
    have = existing_keys()
    report = [{"file": str(f), "result": "skipped", "note": why} for f, why in skipped]
    for it in items:
        rel = str(it.path.relative_to(folder))
        base = {"file": rel, "state": it.state, "authority": it.authority, "slug": it.slug, "name": it.name}
        if (it.state, it.authority, it.slug) in have:
            report.append(base | {"result": "skipped", "note": "already in DesignGuard"})
            continue
        if dry_run:
            report.append(base | {"result": "would import"})
            continue
        try:
            g = guides.create(it.name, it.authority, it.slug, it.state, it.path.read_bytes(), [])
        except ValueError as e:
            report.append(base | {"result": "failed", "note": str(e)})
            continue
        if not g["rows"]:
            guides.delete(g["id"], by)
            report.append(base | {"result": "skipped", "note": "no rows could be read from this layout yet"})
            continue
        activity.record("guide_upload", f'Uploaded the guide "{it.name}" ({len(g["rows"])} rows read, bulk import)',
                        actor={"id": None, "name": by})
        report.append(base | {"result": "imported", "id": g["id"], "rows": len(g["rows"]), "readable": g.get("readable")})
    return report


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("folder", type=Path)
    ap.add_argument("--by", required=True, help="the person importing (shown in activity)")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    if not a.folder.is_dir():
        sys.exit(f"Not a folder: {a.folder}")
    report = run(a.folder, a.by.strip(), a.dry_run)
    for r in sorted(report, key=lambda r: (r["result"], r["file"])):
        extra = f' rows={r["rows"]}' if "rows" in r else ""
        print(f'{r["result"]:<13} {r.get("state", ""):<4} {r.get("authority", ""):<8} {r.get("slug", ""):<28}'
              f' {r["file"]}{extra} {r.get("note", "")}'.rstrip())
    counts: dict[str, int] = {}
    for r in report:
        counts[r["result"]] = counts.get(r["result"], 0) + 1
    print(", ".join(f"{k}: {v}" for k, v in sorted(counts.items())))


if __name__ == "__main__":
    main()
