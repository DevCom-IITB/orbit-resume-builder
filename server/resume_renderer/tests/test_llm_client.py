from unittest.mock import Mock

import pytest
import requests

from resume_renderer.services.llm_client import LLMClient, LLMClientError


def test_sarvam_is_default_and_missing_key_is_reported(monkeypatch):
    monkeypatch.delenv("RESUME_LLM_PROVIDER", raising=False)
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    with pytest.raises(LLMClientError, match="SARVAM_API_KEY"):
        LLMClient()
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    assert LLMClient().provider == "sarvam"


def test_hyde_uses_configured_gateway_and_json_object_mode(monkeypatch):
    monkeypatch.setenv("RESUME_LLM_PROVIDER", "hyde")
    monkeypatch.setenv("HYDE_INFERENCE_KEY", "test-key")
    monkeypatch.setenv("HYDE_BASE_URL", "https://hyde.example/v1/")
    response = Mock()
    response.json.return_value = {
        "choices": [{"message": {"content": '```json\n{"example":"ok"}\n```'}}],
    }
    post = Mock(return_value=response)
    monkeypatch.setattr(requests, "post", post)
    schema = {"type": "object", "properties": {"example": {"type": "string"}}}

    assert LLMClient().generate_json("Write an example", schema) == {"example": "ok"}
    assert post.call_args.args[0] == "https://hyde.example/v1/chat/completions"
    payload = post.call_args.kwargs["json"]
    assert payload["model"] == "hyde/glm-5.3-flash"
    assert payload["response_format"] == {"type": "json_object"}
    assert '"example"' in payload["messages"][0]["content"]


def test_hyde_wraps_provider_failure(monkeypatch):
    monkeypatch.setenv("RESUME_LLM_PROVIDER", "hyde")
    monkeypatch.setenv("HYDE_INFERENCE_KEY", "test-key")
    monkeypatch.setattr(requests, "post", Mock(side_effect=requests.Timeout))
    with pytest.raises(LLMClientError, match="hyde request failed"):
        LLMClient().generate_text("Write an example")
