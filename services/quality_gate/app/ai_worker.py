"""One background thread runs AI work one item at a time (a local model cannot do two at once): round AI runs, and
accuracy runs on the synthetic test set, which give way between their steps to round runs waiting in the queue."""
import logging
import queue
import threading

from . import accuracy, ai

SYNC = False  # tests: run inline in submit()
ROUND, ACCURACY = "round", "accuracy"

_queue: "queue.Queue[tuple[str, str]]" = queue.Queue()
_thread: threading.Thread | None = None
_lock = threading.Lock()
log = logging.getLogger(__name__)


def submit(run_id: str, kind: str = ROUND) -> None:
    """Hand a committed RUNNING run (a round AI run, or an accuracy run) to the worker."""
    if SYNC:
        _run(kind, run_id, give_way=False)
        return
    start()
    _queue.put((kind, run_id))


def start() -> None:
    """Start the worker thread if it is not running yet (safe to call more than once)."""
    global _thread
    with _lock:
        if _thread is None or not _thread.is_alive():
            _thread = threading.Thread(target=_serve, name="qg-ai-worker", daemon=True)
            _thread.start()


def _run(kind: str, run_id: str, give_way: bool) -> bool:
    """Run one queued item; True when an accuracy run stopped early to let waiting work go first."""
    if kind == ACCURACY:
        return accuracy.execute(run_id, should_yield=(lambda: not _queue.empty()) if give_way else None)
    ai.execute(run_id)
    return False


def _serve() -> None:
    while True:
        kind, run_id = _queue.get()
        try:
            if _run(kind, run_id, give_way=True):
                _queue.put((kind, run_id))   # back of the queue: it carries on after the waiting work
        except Exception:  # execute never raises; this only keeps the thread alive if that ever breaks
            log.exception("AI worker: %s run %s ended with an error", kind, run_id)
