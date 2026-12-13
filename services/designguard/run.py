"""Start RCN DesignGuard on http://127.0.0.1:8765 (localhost only)."""
import sys

if sys.version_info < (3, 11):
    sys.exit("RCN DesignGuard needs Python 3.11 or later.")

from pathlib import Path  # noqa: E402

import uvicorn  # noqa: E402
from dotenv import load_dotenv  # noqa: E402

load_dotenv(Path(__file__).with_name(".env"))

from app import db  # noqa: E402
from app.config import HOST, PORT  # noqa: E402

if __name__ == "__main__":
    db.migrate()
    from app import sources  # noqa: E402
    sources.seed()  # adds missing source ids from rules/sources.json; never overwrites edits made in the app
    from app import source_watch  # noqa: E402
    if source_watch.enabled():  # DG_SOURCE_WATCH=on: check the official pages every DG_SOURCE_WATCH_HOURS (flag only)
        source_watch.start_schedule()
    print(f"\n  RCN DesignGuard running at http://{HOST}:{PORT}  (Ctrl+C to stop)\n")
    uvicorn.run("app.main:app", host=HOST, port=PORT, reload="--reload" in sys.argv)
