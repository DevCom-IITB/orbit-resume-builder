import json
import os

import requests
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()


class LLMClientError(Exception):
    """Custom error for LLM client failures."""

    def __init__(self, message="", *, code=None):
        super().__init__(message)
        self.code = code


class GeminiLLMClient:
    """Resume LLM adapter for Google Gemini."""

    def __init__(self, *, purpose="generation"):
        if purpose not in {"generation", "preprocessing"}:
            raise ValueError("Unknown resume LLM purpose")
        lite_model = os.getenv("ASSIST_MODEL", "").strip()
        if purpose == "preprocessing" and not lite_model:
            raise LLMClientError("Set ASSIST_MODEL for Lite preprocessing.")
        self.provider = "gemini"
        self.api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
        self.model = os.getenv("GOOGLE_MODEL") or os.getenv(
            "GEMINI_MODEL", "gemini-4-hydrogen"
        )
        if purpose == "preprocessing":
            self.model = lite_model

        if not self.api_key:
            raise LLMClientError(
                "GEMINI_API_KEY or GOOGLE_API_KEY is missing. "
                "Add a Google AI Studio API key to your .env file."
            )

        self.client = genai.Client(api_key=self.api_key)

    def generate_text(self, prompt):
        try:
            response = self.client.models.generate_content(
                model=self.model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    temperature=0.2,
                ),
            )

            if not response.text:
                raise LLMClientError("Gemini returned an empty response.")

            return response.text.strip()

        except LLMClientError:
            raise
        except Exception as error:
            raise LLMClientError(
                self._provider_error_message(error),
                code=self._error_code(error),
            ) from error

    def generate_json(self, prompt, response_schema=None):
        try:
            gemini_schema = self._gemini_schema_format(response_schema)
            config = types.GenerateContentConfig(
                temperature=0.2,
                response_mime_type="application/json",
                response_schema=gemini_schema,
            )
            response = self.client.models.generate_content(
                model=self.model,
                contents=prompt,
                config=config,
            )
            response_text = response.text

            if not response_text:
                raise LLMClientError("The LLM returned an empty response.")

            cleaned_text = self._clean_json_text(response_text)

            try:
                return json.loads(cleaned_text)
            except json.JSONDecodeError as error:
                raise LLMClientError(f"The LLM returned invalid JSON: {str(error)}")

        except LLMClientError:
            raise

        except Exception as error:
            raise LLMClientError(
                self._provider_error_message(error),
                code=self._error_code(error),
            ) from error

    @staticmethod
    def _error_code(error):
        return getattr(error, "status_code", None) or getattr(error, "code", None)

    def _provider_error_message(self, error):
        return f"Gemini API call failed: {str(error)}"

    @staticmethod
    def _gemini_schema_format(response_schema):
        if response_schema is None:
            return None
        return GeminiLLMClient._drop_additional_properties(response_schema)

    @staticmethod
    def _drop_additional_properties(schema):
        if isinstance(schema, dict):
            result = {}
            for key, value in schema.items():
                if key == "additionalProperties":
                    continue
                result[key] = GeminiLLMClient._drop_additional_properties(value)
            return result
        if isinstance(schema, list):
            return [
                GeminiLLMClient._drop_additional_properties(item) for item in schema
            ]
        return schema

    @staticmethod
    def _clean_json_text(text):
        text = text.strip()

        # Handle fenced blocks even if Gemini adds a sentence before/after them
        # e.g. "Here's the JSON:\n```json\n{...}\n```\nLet me know if you need changes."
        if "```" in text:
            parts = text.split("```")
            for part in parts:
                part = part.strip()
                if part.startswith("json"):
                    part = part[len("json") :].strip()
                if part.startswith("{") or part.startswith("["):
                    return part

        # No fences: fall back to grabbing the outermost JSON object/array,
        # in case the model added any stray preamble/trailing text.
        start_candidates = [i for i in (text.find("{"), text.find("[")) if i != -1]
        if start_candidates:
            start = min(start_candidates)
            end_char = "}" if text[start] == "{" else "]"
            end = text.rfind(end_char)
            if end != -1 and end > start:
                return text[start : end + 1].strip()

        return text


CHAT_PROVIDERS = {
    "hyde": ("https://inference.hyde.tech/v1/chat/completions", "HYDE", "hyde/glm-5.3-flash"),
    "groq": ("https://api.groq.com/openai/v1/chat/completions", "GROQ", "openai/gpt-oss-20b"),
    "openrouter": ("https://openrouter.ai/api/v1/chat/completions", "OPENROUTER", "openrouter/free"),
    "sarvam": ("https://api.sarvam.ai/v2/chat/completions", "SARVAM", "sarvam-105b"),
}


class ChatCompletionLLMClient:
    """Adapter for providers using OpenAI-compatible Chat Completions."""

    def __init__(self, provider, *, purpose):
        self.provider = provider
        self.endpoint, prefix, default_model = CHAT_PROVIDERS[provider]
        if provider == "hyde":
            base = os.getenv("HYDE_BASE_URL", "https://inference.hyde.tech/v1")
            self.endpoint = base.rstrip("/") + "/chat/completions"
        self.model = (
            os.getenv("ASSIST_MODEL", "").strip()
            if purpose == "preprocessing"
            else os.getenv(f"{prefix}_MODEL", "").strip() or default_model
        )
        if not self.model:
            raise LLMClientError("Set ASSIST_MODEL for Lite preprocessing.")
        key = os.getenv(f"{prefix}_API_KEY", "").strip()
        if provider == "hyde" and not key:
            key = os.getenv("HYDE_INFERENCE_KEY", "").strip()
        if not key:
            raise LLMClientError(f"Set {prefix}_API_KEY in the Orbit server environment.")
        self.headers = {"Authorization": f"Bearer {key}"}
        self.timeout = (5, float(os.getenv("LLM_TIMEOUT_SECONDS", "45" if provider == "hyde" else "60")))

    def _complete(self, prompt, response_format=None):
        payload = {
            "model": self.model,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": 0.2,
        }
        if self.provider == "sarvam" and response_format:
            properties = response_format.get("json_schema", {}).get("schema", {}).get("properties", {})
            if "alternative_bullets" in properties or "repairs" in properties or "options" in properties:
                if "alternative_bullets" in properties:
                    response_format = {"type": "json_object"}
                payload["messages"].insert(0, {
                    "role": "system",
                    "content": "You are a resume copy editor. Return JSON only. Keep the meaning of each "
                    "line intact, using complete natural phrases and precise verbs. Never invent facts.",
                })
        if self.provider == "openrouter":
            payload["max_tokens"] = 4096
            if response_format:
                payload["reasoning"] = {"effort": "low"}
        if response_format and self.provider == "hyde" and response_format["type"] == "json_schema":
            payload["messages"][0]["content"] += (
                "\nReturn a JSON object matching this schema: "
                + json.dumps(response_format["json_schema"]["schema"])
            )
            response_format = {"type": "json_object"}
        if response_format:
            payload["response_format"] = response_format
            if self.provider == "openrouter":
                payload["provider"] = {"require_parameters": True}

        try:
            response = requests.post(
                self.endpoint, headers=self.headers, json=payload, timeout=self.timeout
            )
            response.raise_for_status()
            choice = response.json()["choices"][0]
            if (
                self.provider == "openrouter"
                and response_format
                and choice.get("finish_reason") == "length"
            ):
                # A routed model can spend the first budget before yielding JSON.
                payload["max_tokens"] = 8192
                response = requests.post(
                    self.endpoint, headers=self.headers, json=payload, timeout=self.timeout
                )
                response.raise_for_status()
                choice = response.json()["choices"][0]
            content = choice["message"]["content"]
        except requests.HTTPError as exc:
            code = exc.response.status_code
            raise LLMClientError(
                f"{self.provider} model {self.model} returned HTTP {code}.", code=code
            ) from exc
        except requests.RequestException as exc:
            raise LLMClientError(f"{self.provider} request failed.") from exc
        except (KeyError, IndexError, ValueError, TypeError) as exc:
            raise LLMClientError(f"{self.provider} returned an invalid response.") from exc

        if choice.get("finish_reason") == "length":
            raise LLMClientError(f"{self.provider} truncated the response.", code="truncated_output")
        if not isinstance(content, str) or not content.strip():
            raise LLMClientError(f"{self.provider} returned an empty response.")
        return content.strip()

    def generate_text(self, prompt):
        return self._complete(prompt)

    def generate_json(self, prompt, response_schema=None):
        if response_schema is None:
            text = self._complete(
                prompt + '\nReturn a JSON object with the requested value under "result".',
                {"type": "json_object"},
            )
            wrapped = True
        else:
            # Providers may require an object at the root. Unwrap before Orbit
            # validates the result against its original section schema.
            wrapped = response_schema.get("type") != "object"
            schema = response_schema
            if wrapped:
                schema = {
                    "type": "object",
                    "properties": {"result": response_schema},
                    "required": ["result"],
                    "additionalProperties": False,
                }
                prompt += "\nPlace the requested JSON value in the result field."
            text = self._complete(
                prompt,
                {
                    "type": "json_schema",
                    "json_schema": {
                        "name": "orbit_response",
                        "schema": schema,
                        # Orbit schemas allow optional fields.
                        "strict": False,
                    },
                },
            )

        try:
            result = json.loads(GeminiLLMClient._clean_json_text(text))
            return result["result"] if wrapped else result
        except (ValueError, KeyError, TypeError) as exc:
            raise LLMClientError(
                f"{self.provider} returned invalid structured JSON.", code="invalid_json"
            ) from exc


def LLMClient(*, purpose="generation"):
    """Choose the backend for resume generation and optional preprocessing."""
    if purpose not in {"generation", "preprocessing"}:
        raise ValueError("Unknown resume LLM purpose")
    provider = os.getenv("RESUME_LLM_PROVIDER", "sarvam").strip().lower()
    if provider == "gemini":
        return GeminiLLMClient(purpose=purpose)
    if provider in CHAT_PROVIDERS:
        return ChatCompletionLLMClient(provider, purpose=purpose)
    raise LLMClientError("RESUME_LLM_PROVIDER must be gemini, groq, openrouter, sarvam, or hyde.")
