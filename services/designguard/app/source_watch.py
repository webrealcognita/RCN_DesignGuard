"""Source watch: a regular look at each source's official web page for a new edition.

It only flags. When the page differs from the version a person last reviewed, the source gets watch_status
"changed" with a note of what changed, for a person to review: add the new edition as a new source, mark the
old one superseded, re-verify the rules. It never edits a source, an edition or a rule (CLAUDE.md invariant 4).

Only https pages on allowed official hosts are read (DG_SOURCE_WATCH_HOSTS, default ".gov.au"), redirects
included. A page's fingerprint is its document links (PDF, Word...) when it has any, else its visible text;
a direct document link is fingerprinted by its bytes.
"""
import hashlib
import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Callable

from . import activity, sources
from .db import get_engine, sources as t

MAX_BYTES = 30 * 1024 * 1024
TIMEOUT = 30
USER_AGENT = "RDMS-Modules-source-check/1.0"
DOC_EXT = (".pdf", ".doc", ".docx", ".xls", ".xlsx", ".zip")
NOTE_ITEMS = 5
WATCHER = {"id": None, "name": "Source watch"}

Fetcher = Callable[[str], tuple[bytes, str]]
_run_lock = threading.Lock()
_state = {"running": False, "last_run_at": None, "last_summary": None}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def enabled() -> bool:
    return os.environ.get("DG_SOURCE_WATCH", "off").strip().lower() in ("on", "1", "true", "yes")


def interval_hours() -> float:
    try:
        return max(1.0, float(os.environ.get("DG_SOURCE_WATCH_HOURS", "24")))
    except ValueError:
        return 24.0


def allowed_hosts() -> tuple[str, ...]:
    raw = os.environ.get("DG_SOURCE_WATCH_HOSTS", ".gov.au")
    return tuple(h.strip().lower() for h in raw.split(",") if h.strip())


def not_watchable(url: str | None) -> str | None:
    """Why this address is not read, or None when it may be read."""
    if not url:
        return "No web address: add the official page to watch it."
    p = urllib.parse.urlparse(url)
    if p.scheme != "https":
        return "Only https addresses are read."
    host = (p.hostname or "").lower()
    for h in allowed_hosts():
        suffix = h if h.startswith(".") else "." + h
        if host == suffix.lstrip(".") or host.endswith(suffix):
            return None
    return f"{host} is not an allowed official host."


class _SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not_watchable(newurl):
            raise urllib.error.URLError("it redirected to an address that is not an official host")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_opener = urllib.request.build_opener(_SafeRedirect)


def fetch(url: str) -> tuple[bytes, str]:
    """GET an allowed official page: (body, content type)."""
    reason = not_watchable(url)
    if reason:
        raise ValueError(reason)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with _opener.open(req, timeout=TIMEOUT) as r:
        body = r.read(MAX_BYTES + 1)
        if len(body) > MAX_BYTES:
            raise ValueError("the file is larger than 30 MB")
        return body, r.headers.get("Content-Type", "")


class _Page(HTMLParser):
    def __init__(self, base: str):
        super().__init__(convert_charrefs=True)
        self.base, self.docs, self.text = base, {}, []
        self._href, self._label, self._skip = None, [], 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript"):
            self._skip += 1
        elif tag == "a":
            self._href, self._label = dict(attrs).get("href"), []

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript") and self._skip:
            self._skip -= 1
        elif tag == "a" and self._href is not None:
            url = urllib.parse.urldefrag(urllib.parse.urljoin(self.base, self._href.strip()))[0]
            if urllib.parse.urlparse(url).path.lower().endswith(DOC_EXT):
                self.docs[url] = " ".join(" ".join(self._label).split())[:200]
            self._href = None

    def handle_data(self, data):
        if self._skip:
            return
        self.text.append(data)
        if self._href is not None:
            self._label.append(data)


def fingerprint(body: bytes, content_type: str, url: str) -> dict:
    is_doc = "html" not in content_type.lower() and (
        body[:5] == b"%PDF-" or urllib.parse.urlparse(url).path.lower().endswith(DOC_EXT))
    if is_doc:
        return {"kind": "file", "sha256": hashlib.sha256(body).hexdigest()}
    page = _Page(url)
    page.feed(body.decode("utf-8", errors="replace"))
    if page.docs:
        return {"kind": "page", "documents": sorted([u, label] for u, label in page.docs.items())}
    text = " ".join(" ".join(page.text).split())
    return {"kind": "text", "sha256": hashlib.sha256(text.encode()).hexdigest()}


def _names(items: list) -> str:
    shown = [label or urllib.parse.unquote(u.rsplit("/", 1)[-1]) for u, label in items[:NOTE_ITEMS]]
    more = f" and {len(items) - NOTE_ITEMS} more" if len(items) > NOTE_ITEMS else ""
    return "; ".join(shown) + more


def compare(old: dict, new: dict) -> str | None:
    """What changed between the reviewed page and the page now, or None when nothing did."""
    if old.get("kind") != new.get("kind"):
        return "The page changed shape since it was last reviewed. Open it and check for a new edition."
    if new["kind"] == "file":
        return None if old["sha256"] == new["sha256"] else "The document file changed since it was last reviewed."
    if new["kind"] == "text":
        return None if old["sha256"] == new["sha256"] else "The page text changed since it was last reviewed."
    before, after = {u: lb for u, lb in old["documents"]}, {u: lb for u, lb in new["documents"]}
    added = sorted([u, after[u]] for u in after.keys() - before.keys())
    removed = sorted([u, before[u]] for u in before.keys() - after.keys())
    if not added and not removed:
        return None
    parts = ([f"New documents: {_names(added)}."] if added else []) + (
        [f"Removed: {_names(removed)}."] if removed else [])
    return " ".join(parts)


def _set(sid: str, **values) -> dict:
    with get_engine().begin() as conn:
        sources._row(conn, sid, lock=True)
        row = conn.execute(t.update().where(t.c.id == sid).values(**values).returning(*t.c)).one()
    return sources._public(row)


def check_source(sid: str, fetcher: Fetcher = fetch) -> dict:
    """Read one source's page and record the result. Never changes the source's own fields."""
    s = sources.get(sid)
    now = _now()
    if s["status"] != "current":
        return s
    reason = not_watchable(s["url"])
    if reason:
        return _set(sid, watch_status="skipped", watch_note=reason, watch_checked_at=now)
    try:
        fp = fingerprint(*fetcher(s["url"]), s["url"])
    except Exception as e:  # network, HTTP or parse failure: report it, keep any open "changed" flag
        note = f"Could not read the page: {e}"[:300]
        if s["watch_status"] == "changed":
            return _set(sid, watch_checked_at=now)
        return _set(sid, watch_status="error", watch_note=note, watch_checked_at=now)
    if not s["watch_fingerprint"]:
        return _set(sid, watch_status="ok", watch_note="First check: the page is recorded as the reviewed version.",
                    watch_fingerprint=json.dumps(fp), watch_pending=None, watch_checked_at=now)
    change = compare(json.loads(s["watch_fingerprint"]), fp)
    if change is None:
        return _set(sid, watch_status="ok", watch_note=None, watch_pending=None, watch_checked_at=now,
                    watch_changed_at=None)
    first = s["watch_status"] != "changed"
    out = _set(sid, watch_status="changed", watch_note=change, watch_pending=json.dumps(fp), watch_checked_at=now,
               **({"watch_changed_at": now} if first else {}))
    if first:
        activity.record("source_change", f"Source watch found a possible update to {sid} ({s['title']}): {change} "
                        "A person must review it before any rule changes.", actor=WATCHER)
    return out


def mark_reviewed(sid: str, by: dict) -> dict:
    """A person has looked at the change: the page as last seen becomes the reviewed version."""
    name = sources._name(by)
    with get_engine().begin() as conn:
        row = sources._row(conn, sid, lock=True)
        if row.watch_status != "changed" or not row.watch_pending:
            raise sources.StateError(f"Source {sid} has no update waiting for review.")
        res = conn.execute(t.update().where(t.c.id == sid).values(
            watch_status="ok", watch_fingerprint=row.watch_pending, watch_pending=None, watch_changed_at=None,
            watch_note=f"Update reviewed by {name} on {_now().date().isoformat()}.").returning(*t.c)).one()
    sources._record(f"{name} reviewed the possible update to source {sid} found by the source watch", by)
    return sources._public(res)


def run_all(fetcher: Fetcher = fetch, pause: float = 1.0) -> dict:
    """Check every current source once. Returns counts by result."""
    counts = {"ok": 0, "changed": 0, "error": 0, "skipped": 0}
    for s in sources.list_sources():
        if s["status"] != "current":
            continue
        try:
            res = check_source(s["id"], fetcher)
        except LookupError:
            continue  # deleted meanwhile
        counts[res["watch_status"]] = counts.get(res["watch_status"], 0) + 1
        if pause and res["watch_status"] != "skipped":
            time.sleep(pause)
    return counts


def status() -> dict:
    return {"enabled": enabled(), "interval_hours": interval_hours(), "hosts": list(allowed_hosts()), **_state}


def run_in_background(fetcher: Fetcher = fetch) -> bool:
    """Start one run on a thread; False when a run is already going."""
    if not _run_lock.acquire(blocking=False):
        return False

    def work():
        _state["running"] = True
        try:
            _state["last_summary"] = run_all(fetcher)
        except Exception as e:  # keep the engine up; the next run tries again
            _state["last_summary"] = {"error": str(e)[:300]}
        finally:
            _state["running"], _state["last_run_at"] = False, _now().isoformat()
            _run_lock.release()

    threading.Thread(target=work, name="source-watch-run", daemon=True).start()
    return True


def start_schedule(first_delay: float = 60.0) -> threading.Thread:
    """Run every interval_hours() for the life of the process (started by run.py when DG_SOURCE_WATCH is on)."""
    def loop():
        time.sleep(first_delay)
        while True:
            run_in_background()
            time.sleep(interval_hours() * 3600)

    th = threading.Thread(target=loop, name="source-watch", daemon=True)
    th.start()
    return th
