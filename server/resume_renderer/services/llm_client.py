"""OpenAI-compatible LLM client.

The primary provider is the Hyde inference gateway (model ``hyde/glm-5.3-flash``).
An optional second OpenAI-compatible provider (``FALLBACK_LLM_*``) is tried when
Hyde fails. Both speak ``/chat/completions``, so one code path serves both.
"""

import json
import logging
import os

from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()

logger = logging.getLogger(__name__)

HYDE_BASE_URL = "https://inference.hyde.tech/v1"
HYDE_MODEL = "hyde/glm-5.3-flash"

SYSTEM_PROMPT = (
    "You are a resume writing assistant for college students. Follow the user "
    "prompt exactly. When JSON is requested, return valid JSON only, with no "
    "markdown fences and no commentary."
)


class LLMClientError(Exception):
    """Raised when every configured provider fails."""


class _Provider:
    def __init__(self, name, api_key, base_url, model):
        self.name = name
        self.model = model
        self.client = OpenAI(
            api_key=api_key,
            base_url=base_url,
            timeout=float(os.getenv("LLM_TIMEOUT_SECONDS", "45")),
            max_retries=1,
        )


class LLMClient:
    def __init__(self):
        self.providers = []

        hyde_key = os.getenv("HYDE_INFERENCE_KEY")
        if hyde_key:
            self.providers.append(
                _Provider(
                    "hyde",
                    hyde_key,
                    os.getenv("HYDE_BASE_URL", HYDE_BASE_URL),
                    os.getenv("HYDE_MODEL", HYDE_MODEL),
                )
            )

        fb_key = os.getenv("FALLBACK_LLM_API_KEY")
        fb_url = os.getenv("FALLBACK_LLM_BASE_URL")
        fb_model = os.getenv("FALLBACK_LLM_MODEL")
        if fb_key and fb_url and fb_model:
            self.providers.append(_Provider("fallback", fb_key, fb_url, fb_model))

        if not self.providers:
            raise LLMClientError(
                "HYDE_INFERENCE_KEY is missing. Add it to server/.env (see .env.example)."
            )

    # -- public API ---------------------------------------------------------

    def generate_text(self, prompt):
        return self._complete(prompt, want_json=False).strip()

    def generate_json(self, prompt, response_schema=None):
        if response_schema:
            prompt = (
                f"{prompt}\n\nReturn JSON that matches this schema:\n"
                f"{json.dumps(response_schema, default=str)}"
            )
        raw = self._complete(prompt, want_json=True)
        try:
            return json.loads(self._clean_json_text(raw))
        except json.JSONDecodeError as error:
            raise LLMClientError(f"Model returned invalid JSON: {error}\n\nRaw response:\n{raw}")

    # -- internals ----------------------------------------------------------

    def _complete(self, prompt, want_json):
        last_error = None
        for provider in self.providers:
            try:
                return self._call(provider, prompt, want_json)
            except Exception as error:  # noqa: BLE001 - any provider failure falls through
                last_error = error
                logger.warning("LLM provider %s failed: %s", provider.name, error)
        raise LLMClientError(f"LLM call failed on all providers. Last error: {last_error}")

    @staticmethod
    def _call(provider, prompt, want_json):
        kwargs = dict(
            model=provider.model,
            temperature=0.2,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ],
        )
        if want_json:
            try:
                response = provider.client.chat.completions.create(
                    response_format={"type": "json_object"}, **kwargs
                )
            except Exception as error:  # noqa: BLE001
                # Not every gateway supports JSON mode; retry as plain text.
                if "response_format" not in str(error) and "json" not in str(error).lower():
                    raise
                response = provider.client.chat.completions.create(**kwargs)
        else:
            response = provider.client.chat.completions.create(**kwargs)

        text = response.choices[0].message.content if response.choices else None
        if not text or not text.strip():
            raise LLMClientError(f"{provider.name} returned an empty response.")
        return text

    @staticmethod
    def _clean_json_text(text):
        text = text.strip()

        # Fenced block, possibly with chatter around it.
        if "```" in text:
            for part in text.split("```"):
                part = part.strip()
                if part.startswith("json"):
                    part = part[len("json"):].strip()
                if part.startswith("{") or part.startswith("["):
                    return part

        # No fences: take the outermost JSON object/array.
        starts = [i for i in (text.find("{"), text.find("[")) if i != -1]
        if starts:
            start = min(starts)
            end = text.rfind("}" if text[start] == "{" else "]")
            if end > start:
                return text[start : end + 1].strip()

        return text


# Older code and tests still import this name.
GeminiLLMClient = LLMClient
