"""Input checks and rounding shared by the calculators (JavaScript Math.round semantics, as in the V4 prototype)."""
import math


class InputError(ValueError):
    """A missing or out-of-range input; the message is a plain sentence for the user."""


def num(v, what: str, lo: float = -1e5, hi: float = 1e7) -> float:
    """A finite number within [lo, hi]; blank, text, booleans and out-of-range values are refused."""
    if v is None or isinstance(v, bool):
        raise InputError(f"Enter a valid {what}.")
    if isinstance(v, str):
        if not v.strip():
            raise InputError(f"Enter a valid {what}.")
        try:
            v = float(v)
        except ValueError:
            raise InputError(f"Enter a valid {what}.") from None
    try:
        x = float(v)
    except (TypeError, ValueError):
        raise InputError(f"Enter a valid {what}.") from None
    if not math.isfinite(x) or x < lo or x > hi:
        raise InputError(f"Enter a valid {what}.")
    return x


def opt_num(v, what: str, lo: float = -1e5, hi: float = 1e7) -> float | None:
    """`num`, but blank means "not supplied" (None)."""
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    return num(v, what, lo, hi)


def jround(x: float) -> int:
    """JavaScript Math.round: halves go up."""
    return int(math.floor(x + 0.5))


def r2(x: float) -> float:
    """Two decimals, Math.round(x * 100) / 100."""
    return math.floor(x * 100 + 0.5) / 100


def clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))
