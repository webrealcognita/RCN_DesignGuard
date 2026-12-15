"""Calls to the other module engines, server to server, as the signed-in person (their permissions decide)."""
import base64
import json

import httpx

from . import config, service_auth
from .common import Problem


def _headers(user: dict | None) -> dict:
    h = {}
    token = service_auth.configured_token()
    if token:
        h["X-Service-Token"] = token
    if user:
        raw = json.dumps({"id": user["id"], "name": user["name"], "permissions": user.get("permissions") or []})
        h["X-Acting-User"] = base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii").rstrip("=")
    return h


def _call(base: str | None, name: str, method: str, path: str, user: dict | None, payload: dict | None = None) -> dict:
    if base is None:
        raise Problem(503, f"{name} is not connected to Land-to-Home.")
    try:
        r = httpx.request(method, base + path, json=payload, headers=_headers(user), timeout=30.0)
    except httpx.HTTPError:
        raise Problem(503, f"{name} is not reachable.") from None
    try:
        body = r.json()
    except ValueError:
        body = None
    if r.status_code == 403:
        raise Problem(403, f"You need access to {name} for this.")
    if r.status_code == 404:
        raise Problem(404, f"Not found in {name}.")
    if r.status_code >= 300 or not isinstance(body, dict):
        detail = body.get("detail") if isinstance(body, dict) else None
        raise Problem(502, f"{name}: {detail}" if isinstance(detail, str) else f"{name} refused the request.")
    return body


def designguard_limits(lot: dict, client: str, user: dict | None) -> dict:
    if not lot.get("state"):
        raise Problem(422, "Choose the lot's state first.")
    w, d = lot.get("width"), lot.get("depth")
    body = {"state": lot["state"], "council": lot.get("council") or "", "estate": lot.get("estate") or "",
            "zone": lot.get("zone") or "", "density_code": lot.get("density_code") or "",
            "building_type": lot.get("building_type") or "", "site_area_m2": (w * d) if w and d else None,
            "frontage_m": w or None}
    return _call(config.designguard_url(), "DesignGuard", "POST", "/api/limits", user, body)


def rate_library(lid: str, user: dict | None) -> dict:
    return _call(config.estimating_url(), "AI Estimating", "GET", f"/api/rate-libraries/{lid}", user)
