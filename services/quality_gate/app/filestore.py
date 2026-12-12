"""Read-only view of the shared file store. The web writes `jobs/<job_ref>/<id>`; the engine only reads."""
import os
import re
from pathlib import Path

from .config import BASE_DIR

_KEY = re.compile(r"^jobs/[A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?/[0-9a-f-]{8,36}$")


def root() -> Path:
    return Path(os.environ.get("QG_FILE_STORE") or BASE_DIR.parent.parent / "data" / "files")


def path_for(key: str) -> Path:
    if not _KEY.fullmatch(key or ""):
        raise ValueError(f"Invalid file key: {key!r}")
    base = root().resolve()
    path = (base / key).resolve()
    if not path.is_relative_to(base):
        raise ValueError(f"Invalid file key: {key!r}")
    return path


def job_of(key: str) -> str:
    """The job ref a valid key belongs to."""
    return key.split("/")[1]
