"""Central configuration. The server binds to localhost only (controlled test build)."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
RULES_DIR = BASE_DIR / "rules"
DATA_DIR = Path(os.environ.get("DG_DATA") or BASE_DIR / "data" / "projects")
STATIC_DIR = BASE_DIR / "static"
SAMPLES_DIR = BASE_DIR / "samples"
REFERENCE_FILE = Path(os.environ.get("DG_REFERENCE_FILE") or RULES_DIR / "reference" / "wa_rcodes_vol1.json")
GUIDES_DIR = Path(os.environ.get("DG_GUIDES") or BASE_DIR / "data" / "guides")
PUBLISHED_RULES_DIR = Path(os.environ.get("DG_PUBLISHED_RULES") or BASE_DIR / "data" / "rules")
SOURCES_FILE = RULES_DIR / "sources.json"   # seed for the source register; not a rule library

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
