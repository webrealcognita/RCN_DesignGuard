"""Central configuration. The server binds to localhost only unless EST_HOST says otherwise (containers)."""
import os

HOST = os.environ.get("EST_HOST", "127.0.0.1")   # 0.0.0.0 only inside a container whose port is not published
PORT = int(os.environ.get("EST_PORT", "8790"))
VERSION = "1.0.0"


def ai_gateway_url() -> str | None:
    """EST_AI_GATEWAY_URL (read on each call). Blank = AI not connected."""
    return (os.environ.get("EST_AI_GATEWAY_URL") or "").strip().rstrip("/") or None
