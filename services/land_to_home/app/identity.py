"""Acting-user permission checks (permissions only, never role names). Standalone mode allows everything."""
from fastapi import Depends, HTTPException, Request

from . import service_auth


def has_any(user: dict | None, perms: list[str] | tuple[str, ...]) -> bool:
    """True when the acting user holds at least one of `perms`; always True in standalone mode."""
    if service_auth.configured_token() is None:
        return True
    return user is not None and any(p in user["permissions"] for p in perms)


def check(user: dict | None, perm: str) -> None:
    """Raise 403 in platform mode when the acting user lacks `perm`."""
    if service_auth.configured_token() is None:
        return
    if user is None:
        raise HTTPException(403, "Signed-in user required")
    if perm not in user["permissions"]:
        raise HTTPException(403, f"Missing permission: {perm}")


def require(perm: str):
    """FastAPI dependency: the acting user dict, or None in standalone mode."""
    def dep(request: Request) -> dict | None:
        user = getattr(request.state, "acting_user", None)
        check(user, perm)
        return user
    return Depends(dep)


def require_any(*perms: str):
    """FastAPI dependency: like `require`, but any one of `perms` is enough."""
    def dep(request: Request) -> dict | None:
        user = getattr(request.state, "acting_user", None)
        if service_auth.configured_token() is not None and user is None:
            raise HTTPException(403, "Signed-in user required")
        if not has_any(user, perms):
            raise HTTPException(403, f"Missing permission: one of {', '.join(perms)}")
        return user
    return Depends(dep)


def actor(user: dict | None) -> dict | None:
    return {"id": user["id"], "name": user["name"]} if user is not None else None
