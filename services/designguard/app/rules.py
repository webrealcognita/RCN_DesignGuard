"""Rule library loader. Layers: national -> state -> council -> estate -> client.

Library status: "validated" | "training" (fictional, treated as validated for demos) | "draft".
A rule inherits validated=True only from validated/training libraries unless set explicitly.
Rules added in the app live only in the database (rule_versions) and join their library here.
A validated rule is stale (evaluated as a draft) when its source is superseded or unknown, or it has not been
verified within DG_RULE_VERIFY_MAX_DAYS; training libraries are exempt.
"""
import json
from datetime import date
from pathlib import Path

from . import rule_versions, sources
from .config import PUBLISHED_RULES_DIR, RULES_DIR, SOURCE_CITATIONS_FILE, SOURCES_FILE, rule_verify_max_days

LIBRARY_KINDS = ("national", "states", "councils", "estates", "clients")  # where rules may be added in the app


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


def guide_libraries(p: dict) -> list[dict]:
    """The published compliance guides a project is checked against (council / estate), with their edition."""
    out = []
    for f in library_files(p):
        if PUBLISHED_RULES_DIR in f.parents:
            lib = _read(f)[0]
            out.append({"name": lib.get("name", f.stem), "layer": lib.get("layer"), "guide_id": lib.get("version"),
                        "edition": lib.get("edition", 1), "published_on": lib.get("published_on"),
                        "published_by": lib.get("published_by")})
    return out


def outdated_guides(p: dict) -> list[dict]:
    """Guides the saved result was checked against that have been republished since (new edition or new
    decisions): the result is out of date until the check is run again."""
    used = (p.get("results") or {}).get("guides") or []
    now = {(g["guide_id"], g["name"]): g for g in guide_libraries(p)}
    out = []
    for g in used:
        cur = now.get((g.get("guide_id"), g.get("name")))
        if cur and (cur["edition"], cur["published_on"]) != (g.get("edition"), g.get("published_on")):
            out.append({"name": g["name"], "checked_edition": g.get("edition"), "current_edition": cur["edition"],
                        "current_published_on": cur["published_on"]})
    return out


def load_for_project(p: dict):
    """The rules a project is assessed against: archived rules are withdrawn."""
    return [r for r in _load(library_files(p)) if not r.get("archived") and not _pending_only(r)]


def _pending_only(r: dict) -> bool:
    """An app-added rule whose versions are all dated in the future: it has no content to assess yet."""
    return bool(r.get("db_only")) and r.get("rule_version") is None and r.get("open_version") is None


def load_all(apply_versions: bool = True):
    files = [f for f in sorted(RULES_DIR.rglob("*.json")) if f not in (SOURCES_FILE, SOURCE_CITATIONS_FILE)]
    return _load(files + sorted(PUBLISHED_RULES_DIR.rglob("*.json")), apply_versions=apply_versions)


def rule_libraries() -> list[dict]:
    """Libraries a new rule can be added to (the rule library files in the repo, not published guides)."""
    out = []
    for kind in LIBRARY_KINDS:
        for f in sorted((RULES_DIR / kind).rglob("*.json")):
            lib, _ = _read(f)
            out.append({"id": lib["id"], "name": lib.get("name", lib["id"]), "layer": lib.get("layer", "other"),
                        "status": lib.get("status", "draft")})
    return out


def _source_ref(src: dict | None) -> dict | None:
    keys = ("id", "title", "issuer", "edition", "status", "superseded_by", "url")
    return {k: src.get(k) for k in keys} if src else None


def _stale_reason(r: dict, srcs: dict, today: date) -> str | None:
    if not r.get("validated") or r.get("library_status") == "training":
        return None
    sid = r.get("source_id")
    src = srcs.get(sid) if sid else None
    if sid and src is None:
        return f"Source {sid} is not in the source register."
    if src and src["status"] == "superseded":
        new = srcs.get(src.get("superseded_by") or "")
        to = f"{new['title']} ({new['edition']})" if new else src.get("superseded_by") or "a newer edition"
        return f"Source {src['title']} ({src['edition']}) was replaced by {to}."
    last = r.get("last_verified_on")
    if not last:
        return "No verification date is recorded."
    if (today - date.fromisoformat(str(last)[:10])).days > rule_verify_max_days():
        return f"Not verified since {str(last)[:10]}."
    return None


def _annotate(r: dict, srcs: dict, today: date) -> dict:
    reason = _stale_reason(r, srcs, today)
    return {**r, "source_ref": _source_ref(srcs.get(r.get("source_id") or "")), "stale": reason is not None,
            "stale_reason": reason}


def _db_only(lib: dict, file_ids: set, versions: dict) -> list[dict]:
    """Bases for this library's rules that exist only as versions (added in the app); never validated by default."""
    ids = sorted(rid for (lid, rid) in versions if lid == lib["id"] and rid not in file_ids)
    return [{"id": rid, "title": rid, "db_only": True, "validated": False} for rid in ids]


def _load(files, today: date | None = None, apply_versions: bool = True):
    """Rules from the library files, each with its reviewed versions overlaid (one query for all rules)."""
    today = today or date.today()
    versions = rule_versions.fetch_current() if apply_versions else {}
    srcs = sources.fetch_all() if apply_versions else {}
    loaded = []
    for f in files:
        lib, rules = _read(f)
        status = lib.get("status", "draft")
        if apply_versions:
            rules = rules + _db_only(lib, {r["id"] for r in rules}, versions)
        for r in rules:
            r = dict(r)
            r.setdefault("layer", lib.get("layer", "other"))
            r.setdefault("validated", status in ("validated", "training"))
            r["library"] = lib.get("name", lib["id"])
            r["library_id"] = lib["id"]
            r["library_status"] = status
            r["library_version"] = lib.get("version", "")
            if apply_versions:
                r = _annotate(rule_versions.overlay(r, lib["id"], today, versions.get((lib["id"], r["id"]), [])),
                              srcs, today)
            loaded.append(r)
    return loaded
