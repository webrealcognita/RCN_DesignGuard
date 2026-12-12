"""Central configuration. Settings are read from the environment on every call (tests and .env changes apply at once).
The server binds to localhost only unless AI_HOST says otherwise (containers)."""
import os
from dataclasses import dataclass
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

HOST = os.environ.get("AI_HOST", "127.0.0.1")   # 0.0.0.0 only inside a container whose port is not published
PORT = int(os.environ.get("AI_PORT", "8780"))
VERSION = "1.0.0"


@dataclass(frozen=True)
class Settings:
    provider: str            # off | local | claude
    local_url: str
    local_model: str
    claude_model: str
    claude_via: str          # api | bedrock
    aws_region: str | None
    cap_usd: float
    price_in: float          # USD per million input tokens
    price_out: float         # USD per million output tokens
    local_timeout_s: float = 600


def _float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name) or default)
    except ValueError:
        return default


def settings() -> Settings:
    provider = (os.environ.get("AI_PROVIDER") or "off").strip().lower()
    via = (os.environ.get("AI_CLAUDE_VIA") or "api").strip().lower()
    return Settings(
        provider=provider if provider in ("off", "local", "claude") else "off",
        local_url=(os.environ.get("AI_LOCAL_URL") or "http://127.0.0.1:11434").rstrip("/"),
        local_model=os.environ.get("AI_LOCAL_MODEL") or "qwen3-vl:4b-instruct",
        claude_model=os.environ.get("AI_CLAUDE_MODEL") or "claude-haiku-5-5",
        claude_via=via if via in ("api", "bedrock") else "api",
        aws_region=os.environ.get("AWS_REGION") or None,
        cap_usd=_float("AI_MONTHLY_CAP_USD", 20.0),
        price_in=_float("AI_PRICE_IN_PER_MTOK", 0.10),
        price_out=_float("AI_PRICE_OUT_PER_MTOK", 0.50),
    )
