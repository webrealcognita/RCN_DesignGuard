"""AI providers. The gateway talks to one provider at a time, chosen by AI_PROVIDER."""
from dataclasses import dataclass
from typing import Protocol

from ..config import Settings


class ProviderError(Exception):
    """A provider failure with a plain-language message safe to show a user."""


@dataclass
class RunResult:
    data: dict
    tokens_in: int
    tokens_out: int


class Provider(Protocol):
    name: str
    model: str
    location: str   # LOCAL | EXTERNAL
    paid: bool

    def status(self) -> tuple[bool, str | None]: ...

    def run(self, system: str, prompt: str, images: list[bytes], schema: dict) -> RunResult: ...


def get_provider(s: Settings) -> Provider | None:
    if s.provider == "off":
        return None
    if s.provider == "local":
        from .ollama import OllamaProvider
        return OllamaProvider(s.local_url, s.local_model, s.local_timeout_s)
    from .claude import ClaudeProvider
    return ClaudeProvider(s.claude_model, s.claude_via, s.aws_region)


def cost_usd(s: Settings, p: Provider, tokens_in: int, tokens_out: int) -> float:
    if not p.paid:
        return 0.0
    return (tokens_in * s.price_in + tokens_out * s.price_out) / 1e6
