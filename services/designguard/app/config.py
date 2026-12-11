"""Central configuration. The server binds to localhost only (controlled test build)."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
RULES_DIR = BASE_DIR / "rules"
DATA_DIR = Path(os.environ.get("DG_DATA") or BASE_DIR / "data" / "projects")
STATIC_DIR = BASE_DIR / "static"
SAMPLES_DIR = BASE_DIR / "samples"
REFERENCE_FILE = Path(os.environ.get("DG_REFERENCE_FILE") or RULES_DIR / "reference" / "wa_rcodes_vol1.json")
# Reviewer sign-off of the reference lives in the writable data dir (the engine-data volume in Docker), not the image.
REFERENCE_VERIFY_FILE = Path(os.environ.get("DG_REFERENCE_VERIFY_FILE")
                             or BASE_DIR / "data" / "reference" / "wa_rcodes_vol1.verify.json")
GUIDES_DIR = Path(os.environ.get("DG_GUIDES") or BASE_DIR / "data" / "guides")
PUBLISHED_RULES_DIR = Path(os.environ.get("DG_PUBLISHED_RULES") or BASE_DIR / "data" / "rules")
SOURCES_FILE = RULES_DIR / "sources.json"   # seed for the source register; not a rule library
SOURCE_CITATIONS_FILE = RULES_DIR / "source_citations.json"   # guide citation -> register id; not a rule library

HOST = os.environ.get("DG_HOST", "127.0.0.1")   # never 0.0.0.0 until auth + data protection exist; 0.0.0.0 only inside a container whose port is not published
PORT = int(os.environ.get("DG_PORT", "8765"))
MAX_UPLOAD_MB = 50
VERSION = "0.1.0"

STATES = {
    "VIC": "Victoria", "NSW": "New South Wales", "QLD": "Queensland",
    "WA": "Western Australia", "SA": "South Australia", "TAS": "Tasmania",
    "ACT": "Australian Capital Territory", "NT": "Northern Territory",
}
ZONES = ["GRZ1", "GRZ2", "GRZ3", "NRZ1", "NRZ2", "RGZ1", "LDRZ", "MUZ", "Other"]
OVERLAYS = {
    "BMO": "Bushfire Management Overlay", "BPA": "Bushfire Prone Area",
    "LSIO": "Land Subject to Inundation", "SBO": "Special Building Overlay (flood)",
    "HO": "Heritage Overlay", "DDO": "Design & Development Overlay",
    "NCO": "Neighbourhood Character Overlay", "VPO": "Vegetation Protection Overlay",
}
# NCC building classes and the building types a rule can be limited to (applies_when building_class / building_type).
BUILDING_CLASSES = ["1a", "1b", "2", "3", "4", "5", "6", "7a", "7b", "8", "9a", "9b", "9c", "10a", "10b", "10c"]
BUILDING_TYPES = ["single-dwelling", "small-second-dwelling", "two-or-more-dwellings", "other"]


def rule_verify_max_days() -> int:
    """DG_RULE_VERIFY_MAX_DAYS (read on each call): a validated rule not verified within this many days is stale."""
    try:
        return max(int(os.environ.get("DG_RULE_VERIFY_MAX_DAYS") or 365), 0)
    except ValueError:
        return 365
