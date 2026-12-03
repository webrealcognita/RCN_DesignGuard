import os
import shutil
import tempfile
from pathlib import Path

_TMP = tempfile.mkdtemp(prefix="dg_test_")
# Keep test runs out of the real activity log, guides, published rules and reference verification.
os.environ.setdefault("DG_ACTIVITY_LOG", os.path.join(_TMP, "activity.jsonl"))
os.environ.setdefault("DG_GUIDES", os.path.join(_TMP, "guides"))
os.environ.setdefault("DG_PUBLISHED_RULES", os.path.join(_TMP, "published_rules"))
_REF = Path(__file__).resolve().parent.parent / "rules" / "reference" / "wa_rcodes_vol1.json"
os.environ.setdefault("DG_REFERENCE_FILE", shutil.copy(_REF, os.path.join(_TMP, "wa_rcodes_vol1.json")))
