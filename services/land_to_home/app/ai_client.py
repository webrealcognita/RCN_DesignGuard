"""Client for the AI gateway (services/ai_gateway). No module calls an LLM directly; everything goes through it."""
import base64
import json
import time

import httpx

from . import config, service_auth

NOT_CONNECTED = "AI is not connected to this engine."
NOT_REACHABLE = "The AI gateway is not reachable."
STATUS_TTL = 30.0
EXPLAIN_TIMEOUT = 600.0   # the local model can take minutes


class GatewayError(Exception):
    """The gateway refused or could not be reached; the message is a plain sentence for the user."""


def _headers(actor: dict | None) -> dict:
    headers = {}
    token = service_auth.configured_token()
    if token:
        headers["X-Service-Token"] = token
    if actor:
        raw = json.dumps({"id": actor.get("id") or "", "name": actor.get("name") or "", "permissions": []})
        headers["X-Acting-User"] = base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii").rstrip("=")
    return headers


def _call(method: str, path: str, timeout: float, actor: dict | None = None, payload: dict | None = None) -> dict:
    url = config.ai_gateway_url()
    if url is None:
        raise GatewayError(NOT_CONNECTED)
    try:
        r = httpx.request(method, url + path, json=payload, headers=_headers(actor), timeout=timeout)
    except httpx.HTTPError:
        raise GatewayError(NOT_REACHABLE) from None
    try:
        body = r.json()
    except ValueError:
        body = None
    if r.status_code >= 300:
        detail = body.get("detail") if isinstance(body, dict) else None
        raise GatewayError(detail if isinstance(detail, str) and detail else "The AI gateway refused the request.")
    if not isinstance(body, dict):
        raise GatewayError("The AI gateway sent an unreadable answer.")
    return body


def explain_feasibility(payload: dict, actor: dict | None) -> dict:
    return _call("POST", "/api/jobs/explain-feasibility", EXPLAIN_TIMEOUT, actor, payload)


_cache: tuple[float, dict] | None = None


def clear_cache() -> None:
    global _cache
    _cache = None


def status() -> dict:
    """Gateway status for the screens, cached for 30 s. Never raises."""
    global _cache
    now = time.monotonic()
    if _cache and _cache[0] > now:
        return _cache[1]
    if config.ai_gateway_url() is None:
        value = {"configured": False, "ready": False, "reason": NOT_CONNECTED}
    else:
        try:
            value = {"configured": True} | _call("GET", "/api/status", 10.0)
        except GatewayError as e:
            value = {"configured": True, "ready": False, "reason": str(e)}
    _cache = (now + STATUS_TTL, value)
    return value
