"""Start RCN DesignGuard on http://127.0.0.1:8765 (localhost only)."""
import sys

if sys.version_info < (3, 11):
    sys.exit("RCN DesignGuard needs Python 3.11 or later.")

import uvicorn  # noqa: E402

from app.config import HOST, PORT  # noqa: E402

if __name__ == "__main__":
    print(f"\n  RCN DesignGuard running at http://{HOST}:{PORT}  (Ctrl+C to stop)\n")
    uvicorn.run("app.main:app", host=HOST, port=PORT, reload="--reload" in sys.argv)
