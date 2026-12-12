"""One background thread runs AI runs one at a time (a local model cannot do two at once)."""
import logging
import queue
import threading

from . import ai

SYNC = False  # tests: run inline in submit()

_queue: "queue.Queue[str]" = queue.Queue()
_thread: threading.Thread | None = None
_lock = threading.Lock()
log = logging.getLogger(__name__)


def submit(run_id: str) -> None:
    """Hand a committed RUNNING run to the worker."""
    if SYNC:
        ai.execute(run_id)
        return
    start()
    _queue.put(run_id)


def start() -> None:
    """Start the worker thread if it is not running yet (safe to call more than once)."""
    global _thread
    with _lock:
        if _thread is None or not _thread.is_alive():
            _thread = threading.Thread(target=_serve, name="qg-ai-worker", daemon=True)
            _thread.start()


def _serve() -> None:
    while True:
        run_id = _queue.get()
        try:
            ai.execute(run_id)
        except Exception:  # execute never raises; this only keeps the thread alive if that ever breaks
            log.exception("AI worker: run %s ended with an error", run_id)
