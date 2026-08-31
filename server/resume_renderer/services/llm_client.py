import json
import os

from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()


class LLMClientError(Exception):
    pass


class LLMClient:
    """OpenAI-compatible client.

    The provider is chosen at runtime via the ``LLM_PROVIDER`` env flag so the
    team can switch between TrueFoundry and BharatCode without touching code.
    Both providers speak the OpenAI chat-completions API, so only the
    credentials, base URL, model and provider-specific headers differ.
    """

    def __init__(self):
        provider = os.getenv("LLM_PROVIDER", "truefoundry").strip().lower()

        if provider == "bharatcode":
            self.api_key = os.getenv("BHARATCODE_API_KEY")
            # BHARATCODE_ENDPOINT points at the full .../chat/completions route;
            # the OpenAI SDK appends that itself, so strip it to get the base URL.
            endpoint = os.getenv(
                "BHARATCODE_ENDPOINT",
                "https://bharatcode.ai/api/model/v1/chat/completions",
            )
            self.base_url = endpoint.rstrip("/").removesuffix("/chat/completions")
            self.model = os.getenv("BHARATCODE_MODEL", "bharatcode:qwen36-35b-awq-200k")
            self.extra_headers = {}
            self._missing_key_var = "BHARATCODE_API_KEY"
        elif provider == "truefoundry":
            self.api_key = os.getenv("LLM_API_KEY")
            self.base_url = os.getenv(
                "LLM_BASE_URL", "https://truefoundry.prodigaltech.com/api/llm"
            )
            self.model = os.getenv("LLM_MODEL", "prodigal-groq/gpt-oss-120b")
            self.extra_headers = {
                "X-TFY-METADATA": "{}",
                "X-TFY-LOGGING-CONFIG": '{"enabled": true}',
            }
            self._missing_key_var = "LLM_API_KEY"
        elif provider == "google":
            self.api_key = os.getenv("GOOGLE_API_KEY")
            # Google AI Studio exposes an OpenAI-compatible endpoint — no extra SDK needed.
            self.base_url = "https://generativelanguage.googleapis.com/v1beta/openai/"
            self.model = os.getenv("GOOGLE_MODEL", "gemini-2.0-flash")
            self.extra_headers = {}
            self._missing_key_var = "GOOGLE_API_KEY"
        else:
            raise LLMClientError(
                f"Unknown LLM_PROVIDER '{provider}'. "
                "Set it to 'truefoundry', 'bharatcode', or 'google' in server/.env."
            )

        if not self.api_key:
            raise LLMClientError(
                f"{self._missing_key_var} is missing. "
                "Add it to server/.env (see .env.example)."
            )

        self.client = OpenAI(api_key=self.api_key, base_url=self.base_url)

    def generate_text(self, prompt: str) -> str:
        try:
            response = self.client.chat.completions.create(
                messages=[
                    {
                        "role": "system",
                        "content": (
                            "You are a resume formatting assistant for IIT Bombay resumes. "
                            "Follow the user prompt exactly. When JSON is requested, return "
                            "valid JSON only with no markdown fences or extra commentary."
                        ),
                    },
                    {"role": "user", "content": prompt},
                ],
                model=self.model,
                temperature=0.2,
                extra_headers=self.extra_headers,
            )

            if not response.choices or not response.choices[0].message.content:
                raise LLMClientError("LLM returned an empty response.")

            return response.choices[0].message.content.strip()

        except LLMClientError:
            raise
        except Exception as error:
            raise LLMClientError(f"LLM API call failed: {error}") from error

    def generate_json(self, prompt: str):
        raw_text = self.generate_text(prompt)
        cleaned_text = self._clean_json_text(raw_text)

        try:
            return json.loads(cleaned_text)
        except json.JSONDecodeError as error:
            raise LLMClientError(
                f"LLM returned invalid JSON.\n\nRaw response:\n{raw_text}\n\nError:\n{error}"
            ) from error

    @staticmethod
    def _clean_json_text(text: str) -> str:
        """Pull the JSON payload out of a model response.

        Models routinely wrap JSON in fences and sometimes add a sentence
        before or after it ("Here's the JSON: ```json ... ``` Let me know…"),
        so strip fences first and fall back to slicing the outermost
        object/array.
        """
        text = text.strip()

        if "```" in text:
            for part in text.split("```"):
                part = part.strip()
                if part.startswith("json"):
                    part = part[len("json"):].strip()
                if part.startswith("{") or part.startswith("["):
                    return part

        starts = [i for i in (text.find("{"), text.find("[")) if i != -1]
        if starts:
            start = min(starts)
            end_char = "}" if text[start] == "{" else "]"
            end = text.rfind(end_char)
            if end != -1 and end > start:
                return text[start : end + 1].strip()

        return text


GeminiLLMClient = LLMClient
