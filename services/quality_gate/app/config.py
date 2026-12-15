"""Central configuration. The server binds to localhost only unless QG_HOST says otherwise (containers)."""
import logging
import os
from pathlib import Path
from urllib.parse import urlsplit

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


AI_MAX_PAGES = {"LOCAL": 12, "EXTERNAL": 300}   # the local model takes minutes a page; Claude reads a full set


def ai_max_pages(location: str | None) -> int:
    """QG_AI_MAX_PAGES: most pages one AI read run takes. Unset: 12 on the local model, 300 on Claude."""
    default = AI_MAX_PAGES.get(location or "", AI_MAX_PAGES["LOCAL"])
    try:
        return max(1, int(os.environ.get("QG_AI_MAX_PAGES") or default))
    except ValueError:
        return default


_warned: set[str] = set()   # bad QG_RDMS_WEBHOOK_URL values already warned about (one warning each)
_LOCAL_HOSTS = ("localhost", "127.0.0.1")


def rdms_webhook_url() -> str | None:
    """QG_RDMS_WEBHOOK_URL (read on each call). Blank = CSV export only. Only https://, or http:// to localhost or
    127.0.0.1, is used; anything else is ignored with one warning (the value itself is never logged)."""
    url = (os.environ.get("QG_RDMS_WEBHOOK_URL") or "").strip()
    if not url:
        return None
    try:
        parts = urlsplit(url)
        host = parts.hostname
    except ValueError:
        parts, host = None, None
    if host and (parts.scheme == "https" or (parts.scheme == "http" and host in _LOCAL_HOSTS)):
        return url
    if url not in _warned:
        _warned.add(url)
        logging.getLogger(__name__).warning(
            "QG_RDMS_WEBHOOK_URL is ignored: use https://, or http:// to localhost or 127.0.0.1. "
            "RDMS entries stay in the CSV export.")
    return None


def rdms_api_token() -> str | None:
    """QG_RDMS_API_TOKEN: sent as a Bearer token to the RDMS webhook. Never logged, stored or returned."""
    return (os.environ.get("QG_RDMS_API_TOKEN") or "").strip() or None
