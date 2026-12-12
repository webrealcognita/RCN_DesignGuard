"""RCN AI Quality Gate engine - FastAPI routes. Business rules live in rounds.py."""
from fastapi import FastAPI
from fastapi.responses import JSONResponse

from . import service_auth
from .config import VERSION

app = FastAPI(title="RCN AI Quality Gate", version=VERSION)


@app.get("/api/health")
def health():
    return {"ok": True, "service": "quality_gate", "version": VERSION}


service_auth.configured_token()  # a too-short QG_SERVICE_TOKEN stops startup


@app.middleware("http")
async def service_token_guard(request, call_next):
    """Platform mode (QG_SERVICE_TOKEN set): /api/* needs X-Service-Token; optional X-Acting-User is parsed."""
    request.state.acting_user = None
    token = service_auth.configured_token()
    if token is not None and request.url.path.startswith("/api/"):
        if not service_auth.token_matches(token, request.headers.get("x-service-token")):
            return JSONResponse({"detail": "Service token required"}, status_code=401)
        try:
            request.state.acting_user = service_auth.parse_acting_user(request.headers.get("x-acting-user"))
        except ValueError:
            return JSONResponse({"detail": "Bad X-Acting-User header"}, status_code=400)
    return await call_next(request)
