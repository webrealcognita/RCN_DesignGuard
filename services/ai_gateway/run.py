"""Start the AI gateway on http://127.0.0.1:8780 (localhost only unless AI_HOST says otherwise)."""
import sys

if sys.version_info < (3, 11):
    sys.exit("The AI gateway needs Python 3.11 or later.")

from pathlib import Path  # noqa: E402

import uvicorn  # noqa: E402
from dotenv import load_dotenv  # noqa: E402

load_dotenv(Path(__file__).with_name(".env"))

from app import db  # noqa: E402
from app.config import HOST, PORT  # noqa: E402

if __name__ == "__main__":
    db.migrate()
    print(f"\n  AI gateway running at http://{HOST}:{PORT}  (Ctrl+C to stop)\n")
    uvicorn.run("app.main:app", host=HOST, port=PORT, reload="--reload" in sys.argv)
