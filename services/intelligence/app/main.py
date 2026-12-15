"""RCN AI Intelligence Engine: one searchable, reviewed view of the knowledge the modules hold.

Platform mode (INTEL_SERVICE_TOKEN set): /api/* needs X-Service-Token, and X-Acting-User carries the person.
Permissions: intel.view (search, overview, AI context), intel.sync (collect from the modules now)."""
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Query
from fastapi.responses import JSONResponse

from . import collect, identity, service_auth, store
from .config import VERSION

_thread: threading.Thread | None = None


@asynccontextmanager
async def lifespan(_app):
    service_auth.configured_token()   # a too-short token fails at start, not on the first request
    store.start_background()
    yield


app = FastAPI(title="RCN AI Intelligence Engine", version=VERSION, lifespan=lifespan)


@app.middleware("http")
async def service_token_guard(request, call_next):
    request.state.acting_user = None
    token = service_auth.configured_token()
    if token is not None and request.url.path.startswith("/api/") and request.url.path != "/api/health":
        if not service_auth.token_matches(token, request.headers.get("x-service-token")):
            return JSONResponse({"detail": "Service token required"}, status_code=401)
        try:
            request.state.acting_user = service_auth.parse_acting_user(request.headers.get("x-acting-user"))
        except ValueError:
            return JSONResponse({"detail": "Bad X-Acting-User header"}, status_code=400)
    return await call_next(request)


def _one_of(value: str | None, allowed: tuple[str, ...], label: str) -> str | None:
    if value and value not in allowed:
        raise _Bad(f"{label} must be one of {', '.join(allowed)}.")
    return value or None


class _Bad(Exception):
    def __init__(self, msg: str):
        self.msg = msg


@app.exception_handler(_Bad)
async def _bad(request, exc: _Bad):
    return JSONResponse({"detail": exc.msg}, status_code=422)


def _seen(user: dict | None):
    return store.visible(user["permissions"]) if user is not None else None


@app.get("/api/health")
def health():
    return {"ok": True, "service": "intelligence", "version": VERSION}


@app.get("/api/overview")
def overview(user=identity.require("intel.view")):
    return store.overview(_seen(user))


@app.get("/api/search")
def search(q: str | None = Query(None, max_length=200), client: str | None = Query(None, max_length=150),
           region: str | None = Query(None, max_length=60), category: str | None = Query(None, max_length=20),
           kind: str | None = Query(None, max_length=20), status: str | None = Query(None, max_length=20),
           module: str | None = Query(None, max_length=20), limit: int = Query(50, ge=1, le=store.MAX_LIMIT),
           offset: int = Query(0, ge=0, le=100_000), user=identity.require("intel.view")):
    """Entries matching the words. With `client`, only general entries and that client's own."""
    return store.search(q, client, region, _one_of(category, collect.CATEGORIES, "Category"),
                        _one_of(kind, collect.KINDS, "Kind"), _one_of(status, collect.STATUSES, "Status"),
                        _one_of(module, collect.MODULES, "Module"), limit, offset, _seen(user))


@app.get("/api/entries/{eid:path}")
def entry(eid: str, user=identity.require("intel.view")):
    e = store.get(eid, _seen(user))
    if e is None:
        return JSONResponse({"detail": "Entry not found."}, status_code=404)
    return e


@app.get("/api/context")
def context(client: str | None = Query(None, max_length=150), region: str | None = Query(None, max_length=60),
            q: str | None = Query(None, max_length=200), limit: int = Query(store.CONTEXT_MAX, ge=1, le=store.CONTEXT_MAX),
            user=identity.require("intel.view")):
    """Reference for the AI on one job: reviewed entries only, general or this client's, each with its source."""
    return store.context(client, region, q, limit, _seen(user))


@app.post("/api/sync", status_code=202)
def sync(user=identity.require("intel.sync")):
    """Collect from every module now, in the background. Changes nothing in the modules."""
    global _thread
    if store.running():
        return {"started": False, "syncing": True}
    name = user["name"] if user else "Standalone user"
    _thread = threading.Thread(target=store.sync, args=(name,), name="intel-sync-now", daemon=True)
    _thread.start()
    return {"started": True, "syncing": True}
