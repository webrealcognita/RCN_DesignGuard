"""Acting-user permission checks and reviewer identity. Platform mode only; standalone keeps typed names."""
from fastapi import Depends, HTTPException, Request

from . import service_auth


def check(user: dict | None, perm: str) -> None:
    """Raise 403 in platform mode when the acting user lacks `perm` (permissions only, never role names)."""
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


def reviewer_name(user: dict | None, typed: str) -> str:
    return user["name"] if user is not None else typed.strip()


def actor(user: dict | None) -> dict | None:
    return {"id": user["id"], "name": user["name"]} if user is not None else None
