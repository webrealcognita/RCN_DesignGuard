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
    raise NotImplementedError(f"Provider {s.provider!r} is added in a later task")
