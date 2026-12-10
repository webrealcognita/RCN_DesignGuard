"""Rule library loader. Layers: national -> state -> council -> estate -> client.

Library status: "validated" | "training" (fictional, treated as validated for demos) | "draft".
A rule inherits validated=True only from validated/training libraries unless set explicitly.
"""
import json
from datetime import date
from pathlib import Path

from . import rule_versions
from .config import PUBLISHED_RULES_DIR, RULES_DIR, SOURCES_FILE


def _read(path: Path):
    data = json.loads(path.read_text(encoding="utf-8"))
    lib = data.get("library", {})
    lib.setdefault("id", path.stem)
    return lib, data.get("rules", [])


def _summary(path: Path):
    lib, rules = _read(path)
    return {"id": lib["id"], "name": lib.get("name", lib["id"]),
            "status": lib.get("status", "draft"), "rule_count": len(rules)}


def catalog():
    out = {"councils": {}, "estates": {}, "clients": [], "states_configured": []}
    for kind in ("councils", "estates"):
        for root in (RULES_DIR, PUBLISHED_RULES_DIR):   # published guide libraries (data/rules) sit beside rules/
            base = root / kind
            if base.exists():
                for sdir in sorted(p for p in base.iterdir() if p.is_dir()):
                    out[kind].setdefault(sdir.name, []).extend(_summary(f) for f in sorted(sdir.glob("*.json")))
    out["clients"] = [_summary(f) for f in sorted((RULES_DIR / "clients").glob("*.json"))]
    for f in sorted((RULES_DIR / "states").glob("*.json")):
        if _read(f)[1]:
            out["states_configured"].append(f.stem)
    return out


def library_files(p: dict):
    files = sorted((RULES_DIR / "national").glob("*.json"))
    files.append(RULES_DIR / "states" / f"{p['state']}.json")
    for kind, slug in (("councils", p.get("council")), ("estates", p.get("estate"))):
        if slug:
            files += [root / kind / p["state"] / f"{slug}.json" for root in (RULES_DIR, PUBLISHED_RULES_DIR)]
    if p.get("client"):
        files.append(RULES_DIR / "clients" / f"{p['client']}.json")
    return [f for f in files if f.exists()]


def load_for_project(p: dict):
    return _load(library_files(p))


def load_all(apply_versions: bool = True):
    files = [f for f in sorted(RULES_DIR.rglob("*.json")) if f != SOURCES_FILE]
    return _load(files + sorted(PUBLISHED_RULES_DIR.rglob("*.json")), apply_versions=apply_versions)


def _load(files, today: date | None = None, apply_versions: bool = True):
    """Rules from the library files, each with its reviewed versions overlaid (one query for all rules)."""
    today = today or date.today()
    versions = rule_versions.fetch_current() if apply_versions else {}
    loaded = []
    for f in files:
        lib, rules = _read(f)
        status = lib.get("status", "draft")
        for r in rules:
            r = dict(r)
            r.setdefault("layer", lib.get("layer", "other"))
            r.setdefault("validated", status in ("validated", "training"))
            r["library"] = lib.get("name", lib["id"])
            r["library_id"] = lib["id"]
            r["library_status"] = status
            r["library_version"] = lib.get("version", "")
            if apply_versions:
                r = rule_versions.overlay(r, lib["id"], today, versions.get((lib["id"], r["id"]), []))
            loaded.append(r)
    return loaded
