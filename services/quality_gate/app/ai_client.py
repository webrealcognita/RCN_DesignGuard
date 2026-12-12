"""Client for the AI gateway (services/ai_gateway). No module calls an LLM directly; everything goes through it."""
import base64
import json
import time

import httpx

from . import config, service_auth

NOT_CONNECTED = "AI is not connected to this engine."
NOT_REACHABLE = "The AI gateway is not reachable."
STATUS_TTL = 30.0
TIMEOUTS = {"status": 10.0, "read": 700.0, "check": 1300.0, "plan": 600.0, "handover": 600.0}


class GatewayError(Exception):
    """The gateway refused or could not be reached. The message is a plain sentence for the user; `status` is the
    gateway's HTTP status (None when it was not reached). 502 = the provider failed or its answer was not valid."""

    def __init__(self, msg: str = "", status: int | None = None):
        super().__init__(msg)
        self.status = status


class Gateway:
    def __init__(self, url: str, token: str | None):
        self.url = url.rstrip("/")
        self.token = token

    def _headers(self, actor: dict | None) -> dict:
        headers = {}
        if self.token:
            headers["X-Service-Token"] = self.token
        if actor:
            raw = json.dumps({"id": actor.get("id", ""), "name": actor.get("name", ""), "permissions": []})
            headers["X-Acting-User"] = base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii").rstrip("=")
        return headers

    def _call(self, method: str, path: str, timeout: float, actor: dict | None = None, payload: dict | None = None):
        try:
            r = httpx.request(method, self.url + path, json=payload, headers=self._headers(actor), timeout=timeout)
        except httpx.HTTPError:
            raise GatewayError(NOT_REACHABLE) from None
        if r.status_code >= 300:
            detail = None
            try:
                detail = r.json().get("detail")
            except (ValueError, AttributeError):
                pass
            raise GatewayError(detail if isinstance(detail, str) and detail else "The AI gateway refused the request.",
                               status=r.status_code)
        try:
            return r.json()
        except ValueError:
            raise GatewayError("The AI gateway sent an unreadable answer.", status=r.status_code) from None

    def status(self) -> dict:
        return self._call("GET", "/api/status", TIMEOUTS["status"])

    def read_redlines(self, payload: dict, actor: dict | None) -> dict:
        return self._call("POST", "/api/jobs/read-redlines", TIMEOUTS["read"], actor, payload)

    def check_change(self, payload: dict, actor: dict | None) -> dict:
        return self._call("POST", "/api/jobs/check-change", TIMEOUTS["check"], actor, payload)

    def plan_tasks(self, payload: dict, actor: dict | None) -> dict:
        return self._call("POST", "/api/jobs/plan-tasks", TIMEOUTS["plan"], actor, payload)

    def handover(self, payload: dict, actor: dict | None) -> dict:
        return self._call("POST", "/api/jobs/handover", TIMEOUTS["handover"], actor, payload)


def gateway() -> Gateway | None:
    url = config.ai_gateway_url()
    return Gateway(url, service_auth.configured_token()) if url else None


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
    gw = gateway()
    if gw is None:
        return {"configured": False, "ready": False, "reason": NOT_CONNECTED}
    try:
        value = {"configured": True} | gw.status()
    except GatewayError as e:
        value = {"configured": True, "ready": False, "reason": str(e)}
    _cache = (now + STATUS_TTL, value)
    return value
