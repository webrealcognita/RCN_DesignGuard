"""Local model through Ollama. Pages never leave the machine."""
import base64
import json

import httpx

from . import ProviderError, RunResult


class OllamaProvider:
    name = "ollama"
    location = "LOCAL"
    paid = False

    def __init__(self, url: str, model: str, timeout_s: float, transport: httpx.BaseTransport | None = None):
        self.url = url.rstrip("/")
        self.model = model
        self.timeout_s = timeout_s
        self._transport = transport

    def _client(self, timeout: float) -> httpx.Client:
        return httpx.Client(timeout=timeout, transport=self._transport)

    def status(self) -> tuple[bool, str | None]:
        try:
            with self._client(5) as c:
                r = c.get(f"{self.url}/api/tags")
                r.raise_for_status()
                names = {m.get("name") for m in r.json().get("models", [])}
        except (httpx.HTTPError, ValueError):
            return False, "The local model server is not running."
        base = self.model.removesuffix(":latest")
        if self.model not in names and base not in names and f"{base}:latest" not in names:
            return False, ("The local model is not downloaded yet. Run: "
                           f"docker compose --profile ai-local exec ollama ollama pull {self.model}")
        return True, None

    def run(self, system: str, prompt: str, images: list[bytes], schema: dict) -> RunResult:
        body = {
            "model": self.model, "stream": False, "format": schema,
            "options": {"temperature": 0}, "keep_alive": "10m",
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": prompt,
                 "images": [base64.b64encode(i).decode() for i in images]},
            ],
        }
        try:
            with self._client(self.timeout_s) as c:
                r = c.post(f"{self.url}/api/chat", json=body)
                r.raise_for_status()
                out = r.json()
        except httpx.TimeoutException:
            raise ProviderError("The local model took longer than 10 minutes on this page.") from None
        except (httpx.HTTPError, ValueError):
            raise ProviderError("The local model server returned an error.") from None
        try:
            data = json.loads(out["message"]["content"])
        except (KeyError, TypeError, ValueError):
            raise ProviderError("The model's answer was not valid JSON.") from None
        if not isinstance(data, dict):
            raise ProviderError("The model's answer was not valid JSON.")
        return RunResult(data, int(out.get("prompt_eval_count") or 0), int(out.get("eval_count") or 0))
