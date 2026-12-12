"""Client AI consent scopes: NONE < LOCAL < EXTERNAL. A scope covers a provider location at or below it."""
_RANK = {"NONE": 0, "LOCAL": 1, "EXTERNAL": 2}


def covers(scope: str | None, location: str) -> bool:
    """True when the round's consent scope allows processing at `location` (LOCAL or EXTERNAL)."""
    need = _RANK.get(location)
    have = _RANK.get(scope or "NONE", 0)
    return need is not None and need >= 1 and have >= need
