from types import SimpleNamespace

import pytest

from resume_renderer.services.llm_client import LLMClient, LLMClientError


def _client(monkeypatch, **env):
    for k in ("HYDE_INFERENCE_KEY", "FALLBACK_LLM_API_KEY", "FALLBACK_LLM_BASE_URL", "FALLBACK_LLM_MODEL"):
        monkeypatch.delenv(k, raising=False)
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    return LLMClient()


def _reply(text):
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=text))])


def test_missing_key_is_a_clear_error(monkeypatch):
    with pytest.raises(LLMClientError, match="HYDE_INFERENCE_KEY"):
        _client(monkeypatch)


def test_json_is_cleaned_and_parsed(monkeypatch):
    c = _client(monkeypatch, HYDE_INFERENCE_KEY="k")
    monkeypatch.setattr(LLMClient, "_call", staticmethod(lambda p, prompt, j: 'Sure!\n```json\n{"a": 1}\n```'))
    assert c.generate_json("x") == {"a": 1}


def test_falls_back_to_second_provider(monkeypatch):
    c = _client(
        monkeypatch,
        HYDE_INFERENCE_KEY="k",
        FALLBACK_LLM_API_KEY="f",
        FALLBACK_LLM_BASE_URL="http://x/v1",
        FALLBACK_LLM_MODEL="m",
    )

    def call(provider, prompt, want_json):
        if provider.name == "hyde":
            raise RuntimeError("down")
        return "ok"

    monkeypatch.setattr(LLMClient, "_call", staticmethod(call))
    assert c.generate_text("x") == "ok"


def test_all_providers_failing_raises(monkeypatch):
    c = _client(monkeypatch, HYDE_INFERENCE_KEY="k")
    monkeypatch.setattr(LLMClient, "_call", staticmethod(lambda *a: (_ for _ in ()).throw(RuntimeError("boom"))))
    with pytest.raises(LLMClientError, match="boom"):
        c.generate_text("x")


def test_json_mode_retries_without_response_format(monkeypatch):
    c = _client(monkeypatch, HYDE_INFERENCE_KEY="k")
    calls = []

    def create(**kw):
        calls.append("response_format" in kw)
        if "response_format" in kw:
            raise RuntimeError("response_format not supported")
        return _reply('{"ok": true}')

    c.providers[0].client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    assert c.generate_json("x") == {"ok": True}
    assert calls == [True, False]
