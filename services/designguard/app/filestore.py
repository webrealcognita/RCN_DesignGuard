"""File store for drawing bytes, addressed by key. Local directory now; the key scheme maps 1:1 to S3 object keys."""
import os
import re
from pathlib import Path

from .config import BASE_DIR

_KEY = re.compile(r"^(jobs/[A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?/[0-9a-f-]{8,36}|standalone/[A-Za-z0-9_-]{6,64}/[0-9a-f]{8})$")


def root() -> Path:
    return Path(os.environ.get("DG_FILE_STORE") or BASE_DIR.parent.parent / "data" / "files")


def job_key(job_ref: str, file_id: str) -> str:
    return f"jobs/{job_ref}/{file_id}"


def standalone_key(pid: str, fid: str) -> str:
    return f"standalone/{pid}/{fid}"


def path_for(key: str) -> Path:
    if not _KEY.fullmatch(key or ""):
        raise ValueError(f"Invalid file key: {key!r}")
    base = root().resolve()
    path = (base / key).resolve()
    if not path.is_relative_to(base):
        raise ValueError(f"Invalid file key: {key!r}")
    return path


def write(key: str, data: bytes) -> None:
    path = path_for(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def delete(key: str) -> None:
    path_for(key).unlink(missing_ok=True)
