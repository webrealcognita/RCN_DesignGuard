"""Central configuration. The server binds to localhost only unless QG_HOST says otherwise (containers)."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
RULE_PACKS_DIR = BASE_DIR / "rule_packs"

HOST = os.environ.get("QG_HOST", "127.0.0.1")   # 0.0.0.0 only inside a container whose port is not published
PORT = int(os.environ.get("QG_PORT", "8770"))
VERSION = "1.0.0"


def public_base_url() -> str:
    """QG_PUBLIC_BASE_URL (read on each call): the web app's address used in client approval links."""
    return (os.environ.get("QG_PUBLIC_BASE_URL") or "http://127.0.0.1:3000").rstrip("/")


def ai_gateway_url() -> str | None:
    """QG_AI_GATEWAY_URL (read on each call). Blank = AI not connected."""
    return (os.environ.get("QG_AI_GATEWAY_URL") or "").strip().rstrip("/") or None


def ai_max_pages() -> int:
    """QG_AI_MAX_PAGES: most pages one AI run will read (default 12)."""
    try:
        return max(1, int(os.environ.get("QG_AI_MAX_PAGES") or 12))
    except ValueError:
        return 12
