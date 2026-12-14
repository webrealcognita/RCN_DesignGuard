"""Claude through the Anthropic API or Bedrock. Pages leave the machine, so this provider is EXTERNAL and paid."""
import base64
import json
import os

from . import ProviderError, RunResult


class ClaudeProvider:
    name = "claude"
    location = "EXTERNAL"
    paid = True

    def __init__(self, model: str, via: str, region: str | None, client=None):
        self.via = via
        self.region = region
        self.model = model if via == "api" or model.startswith("anthropic.") else f"anthropic.{model}"
        self._client = client

    def status(self) -> tuple[bool, str | None]:
        if self.via == "bedrock":
            return (True, None) if self.region else (False, "No AWS region is set for Claude on Bedrock.")
        if os.environ.get("ANTHROPIC_API_KEY"):
            return True, None
        return False, "No Claude API key is set on the gateway."

    def _get_client(self):
        if self._client is None:
            import anthropic
            self._client = (anthropic.AnthropicBedrockMantle(aws_region=self.region)
                            if self.via == "bedrock" else anthropic.Anthropic())
        return self._client

    def run(self, system: str, prompt: str, images: list[bytes], schema: dict) -> RunResult:
        content = [{"type": "image", "source": {"type": "base64", "media_type": "image/png",
                                                "data": base64.b64encode(i).decode()}} for i in images]
        content.append({"type": "text", "text": prompt})
        try:
            resp = self._get_client().messages.create(
                model=self.model, max_tokens=8000, system=system,
                messages=[{"role": "user", "content": content}],
                output_config={"format": {"type": "json_schema", "schema": schema}},
            )
        except Exception as e:  # SDK errors: keep the type only, never the request
            raise ProviderError(f"The AI provider returned an error ({type(e).__name__}).") from None
        used = (resp.usage.input_tokens, resp.usage.output_tokens)  # billed even when the answer is unusable
        if resp.stop_reason == "refusal":
            raise ProviderError("The AI provider declined this request.", *used)
        if resp.stop_reason == "max_tokens":
            raise ProviderError("The AI answer was cut off.", *used)
        text = next((b.text for b in resp.content if getattr(b, "type", None) == "text"), None)
        try:
            data = json.loads(text)
        except (TypeError, ValueError):
            raise ProviderError("The model's answer was not valid JSON.", *used) from None
        if not isinstance(data, dict):
            raise ProviderError("The model's answer was not valid JSON.", *used)
        return RunResult(data, *used)
