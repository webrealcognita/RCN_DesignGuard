"""Prototype storage: one folder per project under data/projects/<id>/ (project.json + files/).
Production target: PostgreSQL + Azure Blob Storage (see docs/PROCESS.md)."""
import json
import re
import shutil
import uuid
from datetime import datetime
from pathlib import Path

from .config import DATA_DIR

_ID = re.compile(r"^[A-Za-z0-9_-]{6,64}$")


def pdir(pid: str) -> Path:
    if not _ID.match(pid or ""):
        raise KeyError(pid)
    return DATA_DIR / pid


def create(data: dict) -> dict:
    pid = datetime.now().strftime("%Y%m%d%H%M%S") + "-" + uuid.uuid4().hex[:6]
    p = {"id": pid, "created": datetime.now().isoformat(timespec="seconds"), **data,
         "files": [], "manual": {}, "results": None}
    save(p)
    return p


def save(p: dict) -> None:
    d = pdir(p["id"])
    d.mkdir(parents=True, exist_ok=True)
    (d / "project.json").write_text(json.dumps(p, indent=2), encoding="utf-8")


def load(pid: str) -> dict:
    f = pdir(pid) / "project.json"
    if not f.exists():
        raise KeyError(pid)
    return json.loads(f.read_text(encoding="utf-8"))


def list_all() -> list:
    out = []
    for f in DATA_DIR.glob("*/project.json"):
        try:
            p = json.loads(f.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        out.append({"id": p["id"], "name": p.get("name") or p.get("address") or p["id"], "state": p.get("state"),
                    "created": p.get("created"), "outcome": (p.get("results") or {}).get("outcome"),
                    "address": p.get("address"), "suburb": p.get("suburb"), "revision": p.get("revision"),
                    "summary": (p.get("results") or {}).get("summary")})
    return sorted(out, key=lambda x: x["created"] or "", reverse=True)


def delete(pid: str) -> None:
    shutil.rmtree(pdir(pid), ignore_errors=True)


def texts(p: dict) -> dict:
    out = {}
    for f in p.get("files", []):
        tf = pdir(p["id"]) / "files" / f"{f['id']}.text.json"
        if tf.exists():
            out[f["name"]] = json.loads(tf.read_text(encoding="utf-8"))
    return out
