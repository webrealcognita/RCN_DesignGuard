"""Rule library loader. Layers: national -> state -> council -> estate -> client.

Library status: "validated" | "training" (fictional, treated as validated for demos) | "draft".
A rule inherits validated=True only from validated/training libraries unless set explicitly.
"""
import json
from pathlib import Path

from .config import RULES_DIR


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
        base = RULES_DIR / kind
        if base.exists():
            for sdir in sorted(p for p in base.iterdir() if p.is_dir()):
                out[kind][sdir.name] = [_summary(f) for f in sorted(sdir.glob("*.json"))]
    out["clients"] = [_summary(f) for f in sorted((RULES_DIR / "clients").glob("*.json"))]
    for f in sorted((RULES_DIR / "states").glob("*.json")):
        if _read(f)[1]:
            out["states_configured"].append(f.stem)
    return out


def library_files(p: dict):
    files = sorted((RULES_DIR / "national").glob("*.json"))
    files.append(RULES_DIR / "states" / f"{p['state']}.json")
    if p.get("council"):
        files.append(RULES_DIR / "councils" / p["state"] / f"{p['council']}.json")
    if p.get("estate"):
        files.append(RULES_DIR / "estates" / p["state"] / f"{p['estate']}.json")
    if p.get("client"):
        files.append(RULES_DIR / "clients" / f"{p['client']}.json")
    return [f for f in files if f.exists()]


def load_for_project(p: dict):
    return _load(library_files(p))


def load_all():
    return _load(sorted(RULES_DIR.rglob("*.json")))


def _load(files):
    loaded = []
    for f in files:
        lib, rules = _read(f)
        status = lib.get("status", "draft")
        for r in rules:
            r = dict(r)
            r.setdefault("layer", lib.get("layer", "other"))
            r.setdefault("validated", status in ("validated", "training"))
            r["library"] = lib.get("name", lib["id"])
            r["library_status"] = status
            r["library_version"] = lib.get("version", "")
            loaded.append(r)
    return loaded
