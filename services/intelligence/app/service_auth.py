"""Service-to-service auth for platform calls: shared token guard and X-Acting-User parsing."""
import base64
import binascii
import hmac
import json
import os

MIN_TOKEN_LEN = 32


def configured_token() -> str | None:
    """INTEL_SERVICE_TOKEN (read on each call). None = standalone mode; too-short token is a startup error."""
    token = os.environ.get("INTEL_SERVICE_TOKEN") or None
    if token is not None and len(token) < MIN_TOKEN_LEN:
        raise RuntimeError(f"INTEL_SERVICE_TOKEN must be at least {MIN_TOKEN_LEN} characters")
    return token


def token_matches(expected: str, supplied: str | None) -> bool:
    return hmac.compare_digest((supplied or "").encode("utf-8"), expected.encode("utf-8"))


def parse_acting_user(value: str | None) -> dict | None:
    """Decode base64url (no padding) UTF-8 JSON {"id", "name", "permissions"}. Raises ValueError if malformed."""
    if value is None:
        return None
    try:
        raw = base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)
        data = json.loads(raw.decode("utf-8"))
    except (binascii.Error, UnicodeError, json.JSONDecodeError) as e:
        raise ValueError("Bad acting user") from e
    if (not isinstance(data, dict) or not isinstance(data.get("id"), str) or not isinstance(data.get("name"), str)
            or not isinstance(data.get("permissions"), list)
            or not all(isinstance(p, str) for p in data["permissions"])):
        raise ValueError("Bad acting user fields")
    return {"id": data["id"], "name": data["name"], "permissions": data["permissions"]}
