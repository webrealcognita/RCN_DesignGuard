"""Read-only views of files the gateway may read: the shared file store (the web writes `jobs/<job_ref>/<id>`) and the
Quality Gate's synthetic test set (fictional) for the AI accuracy check (`qg-accuracy/<case>/<file>`, committed in
the Quality Gate source tree, mounted read-only in Docker). The gateway only reads."""
import os
import re
from pathlib import Path

from .config import BASE_DIR

_KEY = re.compile(r"^jobs/[A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?/[0-9a-f-]{8,36}$")
ACCURACY_PREFIX = "qg-accuracy/"
_ACCURACY_KEY = re.compile(r"^qg-accuracy/[a-z0-9][a-z0-9-]{0,39}/[a-z0-9][a-z0-9_-]{0,59}\.(pdf|png|jpe?g)$")


def root() -> Path:
    return Path(os.environ.get("AI_FILE_STORE") or BASE_DIR.parent.parent / "data" / "files")


def accuracy_root() -> Path:
    """AI_QG_ACCURACY_DIR, else services/quality_gate/accuracy (Docker: a read-only mount at /opt/qg-accuracy)."""
    return Path(os.environ.get("AI_QG_ACCURACY_DIR") or BASE_DIR.parent / "quality_gate" / "accuracy")


def path_for(key: str) -> Path:
    key = key or ""
    if _KEY.fullmatch(key):
        base, rel = root().resolve(), key
    elif _ACCURACY_KEY.fullmatch(key):
        base, rel = accuracy_root().resolve(), key[len(ACCURACY_PREFIX):]
    else:
        raise ValueError(f"Invalid file key: {key!r}")
    path = (base / rel).resolve()
    if not path.is_relative_to(base):
        raise ValueError(f"Invalid file key: {key!r}")
    return path
