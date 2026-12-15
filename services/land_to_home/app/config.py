"""Central configuration. The server binds to localhost only unless L2H_HOST says otherwise (containers)."""
import os

HOST = os.environ.get("L2H_HOST", "127.0.0.1")   # 0.0.0.0 only inside a container whose port is not published
PORT = int(os.environ.get("L2H_PORT", "8800"))
VERSION = "1.0.0"


def ai_gateway_url() -> str | None:
    """L2H_AI_GATEWAY_URL (read on each call). Blank = AI not connected."""
    return (os.environ.get("L2H_AI_GATEWAY_URL") or "").strip().rstrip("/") or None


def designguard_url() -> str | None:
    """L2H_DESIGNGUARD_URL: DesignGuard, for a lot's limits from its rules. Blank = not connected."""
    return (os.environ.get("L2H_DESIGNGUARD_URL") or "").strip().rstrip("/") or None


def estimating_url() -> str | None:
    """L2H_ESTIMATING_URL: AI Estimating, for reviewed rate libraries. Blank = not connected."""
    return (os.environ.get("L2H_ESTIMATING_URL") or "").strip().rstrip("/") or None
