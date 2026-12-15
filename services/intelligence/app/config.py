"""Central configuration. The server binds to localhost only unless INTEL_HOST says otherwise (containers)."""
import os

HOST = os.environ.get("INTEL_HOST", "127.0.0.1")   # 0.0.0.0 only inside a container whose port is not published
PORT = int(os.environ.get("INTEL_PORT", "8795"))
VERSION = "1.0.0"

# Where each module engine is (read on each call). Blank = that module is not connected.
MODULE_URL_KEYS = {
    "designguard": "INTEL_DESIGNGUARD_URL",
    "quality_gate": "INTEL_QUALITY_GATE_URL",
    "estimating": "INTEL_ESTIMATING_URL",
    "land_to_home": "INTEL_LAND_TO_HOME_URL",
}


def module_url(module: str) -> str | None:
    return (os.environ.get(MODULE_URL_KEYS[module]) or "").strip().rstrip("/") or None


def sync_minutes() -> int:
    """INTEL_SYNC_MINUTES: how often to collect from the modules in the background (0 = only on request)."""
    try:
        return max(0, int(os.environ.get("INTEL_SYNC_MINUTES", "30")))
    except ValueError:
        return 30


def review_days() -> int:
    """An entry not checked or reviewed for this many days counts as stale (as DesignGuard's rules do)."""
    try:
        return max(1, int(os.environ.get("INTEL_REVIEW_DAYS", "365")))
    except ValueError:
        return 365
