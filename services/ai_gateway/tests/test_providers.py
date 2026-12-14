import json
from types import SimpleNamespace as NS

import httpx
import pytest

from app.config import settings
from app.providers import ProviderError, RunResult, cost_usd
from app.providers.claude import ClaudeProvider
from app.providers.ollama import OllamaProvider

SCHEMA = {"type": "object", "properties": {"items": {"type": "array"}}}


def _ollama(handler):
    return OllamaProvider("http://x", "qwen3-vl:4b-instruct", 5, transport=httpx.MockTransport(handler))


def test_ollama_request_shape():
    seen = {}

    def handler(req):
        seen["url"] = str(req.url)
        seen["body"] = json.loads(req.content)
        return httpx.Response(200, json={"message": {"content": "{\"items\":[]}"},
                                         "prompt_eval_count": 11, "eval_count": 3})

    r = _ollama(handler).run("sys", "go", [b"\x89PNG"], SCHEMA)
    assert r == RunResult({"items": []}, 11, 3)
    b = seen["body"]
    assert seen["url"] == "http://x/api/chat"
    assert b["format"] == SCHEMA and b["options"]["temperature"] == 0 and b["stream"] is False
    assert b["messages"][0] == {"role": "system", "content": "sys"}
    assert len(b["messages"][1]["images"]) == 1


def test_ollama_status_model_missing():
    p = _ollama(lambda req: httpx.Response(200, json={"models": [{"name": "llama3:latest"}]}))
    ok, reason = p.status()
    assert ok is False and "ollama pull qwen3-vl:4b-instruct" in reason


def test_ollama_status_ready_with_latest_suffix():
    p = OllamaProvider("http://x", "llama3", 5, transport=httpx.MockTransport(
        lambda req: httpx.Response(200, json={"models": [{"name": "llama3:latest"}]})))
    assert p.status() == (True, None)


def test_ollama_status_down():
    def handler(req):
        raise httpx.ConnectError("no")
    assert _ollama(handler).status() == (False, "The local model server is not running.")


def test_ollama_non_json():
    p = _ollama(lambda req: httpx.Response(200, json={"message": {"content": "sure!"}}))
    with pytest.raises(ProviderError, match="not valid JSON"):
        p.run("s", "p", [], SCHEMA)


def test_ollama_timeout():
    def handler(req):
        raise httpx.ReadTimeout("slow")
    with pytest.raises(ProviderError, match="longer than 10 minutes"):
        _ollama(handler).run("s", "p", [], SCHEMA)


class FakeClient:
    def __init__(self, stop_reason="end_turn", text='{"items":[]}'):
        self.calls = []
        self.messages = self
        self._resp = NS(stop_reason=stop_reason, content=[NS(type="text", text=text)],
                        usage=NS(input_tokens=7, output_tokens=2))

    def create(self, **kw):
        self.calls.append(kw)
        return self._resp


def test_claude_request_shape():
    c = FakeClient()
    r = ClaudeProvider("claude-haiku-5-5", "api", None, client=c).run("sys", "go", [b"img"], SCHEMA)
    assert r == RunResult({"items": []}, 7, 2)
    kw = c.calls[0]
    assert kw["model"] == "claude-haiku-5-5" and "thinking" not in kw
    assert kw["output_config"]["format"]["type"] == "json_schema"
    content = kw["messages"][0]["content"]
    assert content[0]["type"] == "image" and content[-1] == {"type": "text", "text": "go"}


def test_claude_refusal():
    p = ClaudeProvider("claude-haiku-5-5", "api", None, client=FakeClient("refusal"))
    with pytest.raises(ProviderError, match="declined this request") as e:
        p.run("s", "p", [], SCHEMA)
    assert (e.value.tokens_in, e.value.tokens_out) == (7, 2)  # a refusal is still billed


def test_claude_max_tokens():
    p = ClaudeProvider("claude-haiku-5-5", "api", None, client=FakeClient("max_tokens"))
    with pytest.raises(ProviderError, match="cut off"):
        p.run("s", "p", [], SCHEMA)


def test_claude_bedrock_model_id():
    c = FakeClient()
    ClaudeProvider("claude-haiku-5-5", "bedrock", "us-east-1", client=c).run("s", "p", [], SCHEMA)
    assert c.calls[0]["model"] == "anthropic.claude-haiku-5-5"


def test_claude_status_no_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    assert ClaudeProvider("m", "api", None).status() == (False, "No Claude API key is set on the gateway.")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "k")
    assert ClaudeProvider("m", "api", None).status() == (True, None)
    assert ClaudeProvider("m", "bedrock", None).status() == (False, "No AWS region is set for Claude on Bedrock.")


def test_cost():
    s = settings()
    assert cost_usd(s, ClaudeProvider("m", "api", None), 1_000_000, 200_000) == pytest.approx(0.20)
    assert cost_usd(s, _ollama(lambda r: None), 1_000_000, 200_000) == 0
