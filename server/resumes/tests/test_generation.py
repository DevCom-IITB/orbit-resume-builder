"""Tests for the LLM generation endpoint.

This is the flow the whole product exists for: rough notes in, schema-valid
structured content out. The LLM itself is stubbed — what is under test is the
plumbing around it: prompt assembly, schema validation, status transitions and
failure handling.
"""

import json

import pytest
from django.core.management import call_command
from rest_framework.test import APIClient

from resume_renderer.services.llm_client import LLMClientError
from resumes.models import Resume, SectionEntry

VALID_PROJECT = {
    "title": "Orbit Resume Builder",
    "organization": "DevCom, IIT Bombay",
    "summary": "LLM-assisted resume builder.",
    "timeline": "Jan '26 - Present",
    "bullets": [
        "Designed a three-layer content model letting one resume render under any theme",
        "Containerised the pdflatex toolchain, cutting cold render time from 45s to 3s",
    ],
}


class DummyResp:
    def __init__(self, status, data):
        self.status_code = status
        self._data = data

    def json(self):
        return self._data


@pytest.fixture
def seeded_db(db):
    call_command("seed_templates")


@pytest.fixture
def api(monkeypatch):
    monkeypatch.setattr(
        "utils.token_dec.requests.get",
        lambda url, headers=None, timeout=None: DummyResp(
            200, {"user": "genuser", "id": 5, "role": "student"}
        ),
    )
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer fake-token")
    return client


@pytest.fixture
def project_entry(seeded_db, api):
    """A key-project entry with raw input, awaiting generation."""
    resume = api.post(
        "/api/resumes/",
        data=json.dumps(
            {
                "title": "Generation Test",
                "template_key": "iitb-general",
                "visual_theme_key": "iitb-classic",
                "pages": 1,
                "config_override": {},
            }
        ),
        content_type="application/json",
    ).json()

    section = next(
        s for s in resume["sections"] if s["section_type"]["key"] == "key_projects"
    )
    entry = api.post(
        f"/api/resumes/{resume['id']}/sections/{section['id']}/entries/",
        data=json.dumps(
            {"raw_input": "made a resume builder with react django and latex"}
        ),
        content_type="application/json",
    ).json()

    return {
        "url": (
            f"/api/resumes/{resume['id']}/sections/{section['id']}"
            f"/entries/{entry['id']}/generate/"
        ),
        "resume_id": resume["id"],
        "entry_id": entry["id"],
    }


def stub_llm(monkeypatch, result):
    """Replace the LLM with a canned response, capturing the prompt it saw."""
    seen = {}

    class FakeLLM:
        def generate_json(self, prompt, response_schema=None):
            seen["prompt"] = prompt
            if isinstance(result, Exception):
                raise result
            return result

    monkeypatch.setattr("resumes.views.LLMClient", FakeLLM)
    # The line fitter makes its own repair calls; not what these tests cover.
    monkeypatch.setattr("resumes.views.fit_bullets_in_content", lambda c, k, llm, **kwargs: (c, {"status": "complete", "bullets": []}))
    return seen


# ---------------------------------------------------------------------------
# Happy path
# ---------------------------------------------------------------------------


def test_generation_stores_content_and_marks_the_entry_done(
    api, project_entry, monkeypatch
):
    stub_llm(monkeypatch, [VALID_PROJECT])

    resp = api.post(project_entry["url"])
    assert resp.status_code == 200

    body = resp.json()
    assert body["generation_status"] == "done"
    assert body["content"][0]["title"] == "Orbit Resume Builder"

    # New content must invalidate the cached LaTeX or the PDF goes stale.
    assert Resume.objects.get(id=project_entry["resume_id"]).latex_cache_valid is False


def test_the_prompt_carries_the_users_input_and_the_schema(
    api, project_entry, monkeypatch
):
    seen = stub_llm(monkeypatch, [VALID_PROJECT])

    api.post(project_entry["url"])

    assert "made a resume builder" in seen["prompt"]
    assert "bullets" in seen["prompt"]


def test_the_sent_prompt_is_recorded_for_auditing(api, project_entry, monkeypatch):
    stub_llm(monkeypatch, [VALID_PROJECT])

    api.post(project_entry["url"])

    entry = SectionEntry.objects.get(id=project_entry["entry_id"])
    assert "made a resume builder" in entry.last_sent_prompt


def test_regeneration_passes_the_previous_output_back_as_context(
    api, project_entry, monkeypatch
):
    stub_llm(monkeypatch, [VALID_PROJECT])
    api.post(project_entry["url"])

    seen = stub_llm(monkeypatch, [VALID_PROJECT])
    api.post(project_entry["url"])

    assert "Current content" in seen["prompt"]
    assert "Orbit Resume Builder" in seen["prompt"]


# ---------------------------------------------------------------------------
# Failure handling
# ---------------------------------------------------------------------------


def test_schema_violating_output_is_rejected_and_not_stored(
    api, project_entry, monkeypatch
):
    """A malformed generation must not poison the entry's content."""
    stub_llm(monkeypatch, [{"title": "Missing everything else"}])

    resp = api.post(project_entry["url"])
    assert resp.status_code == 502
    assert resp.json()["error"] == "invalid_llm_json"

    entry = SectionEntry.objects.get(id=project_entry["entry_id"])
    assert entry.generation_status == "failed"
    assert entry.content is None


def test_llm_failure_marks_the_entry_failed(api, project_entry, monkeypatch):
    stub_llm(monkeypatch, LLMClientError("provider is down"))

    resp = api.post(project_entry["url"])
    assert resp.status_code == 502
    assert resp.json()["error"] == "llm_provider_error"

    entry = SectionEntry.objects.get(id=project_entry["entry_id"])
    assert entry.generation_status == "failed"


def test_generation_rejects_another_users_entry(api, project_entry, monkeypatch):
    stub_llm(monkeypatch, [VALID_PROJECT])
    monkeypatch.setattr(
        "utils.token_dec.requests.get",
        lambda url, headers=None, timeout=None: DummyResp(
            200, {"user": "intruder", "id": 6, "role": "student"}
        ),
    )
    other = APIClient()
    other.credentials(HTTP_AUTHORIZATION="Bearer other-token")

    assert other.post(project_entry["url"]).status_code == 404


# ---------------------------------------------------------------------------
# The legacy stateless refine endpoint
# ---------------------------------------------------------------------------


def test_refine_endpoint_requires_authentication(db):
    """It calls the LLM, so leaving it open is a way to burn API credits."""
    resp = APIClient().post(
        "/api/resume-renderer/key_projects/",
        data=json.dumps({"user_input": "built a thing"}),
        content_type="application/json",
    )
    assert resp.status_code == 401
