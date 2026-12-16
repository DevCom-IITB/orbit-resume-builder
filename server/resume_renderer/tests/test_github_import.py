"""Tests for the GitHub project importer.

Covers the two things that were wrong in the original implementation: the
access token must be tied to the Django user (not a session cookie the SPA
never sends), and every endpoint must require authentication.
"""

import json
from urllib.parse import parse_qs, urlparse

import pytest
from django.core import signing
from django.test import override_settings
from rest_framework.test import APIClient

from resume_renderer.services.project_extraction import (
    ProjectExtractionError,
    ProjectExtractionService,
)
from resume_renderer.views import GITHUB_STATE_SALT
from resumes.models import GitHubAccount

CONFIGURED = dict(
    GITHUB_CLIENT_ID="test-client-id",
    GITHUB_CLIENT_SECRET="test-client-secret",
    GITHUB_REDIRECT_URI="http://localhost:8000/api/resume-renderer/github/callback/",
)


class DummyResp:
    def __init__(self, status, data):
        self.status_code = status
        self._data = data

    def json(self):
        return self._data


@pytest.fixture
def api(monkeypatch, db):
    def fake_verify(url, headers=None, timeout=None):
        return DummyResp(200, {"user": "ghuser", "id": 42, "role": "student"})

    monkeypatch.setattr("utils.token_dec.requests.get", fake_verify)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer fake-token")
    return client


# ---------------------------------------------------------------------------
# Auth and configuration
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "method,path",
    [
        ("get", "/api/resume-renderer/github/connect/"),
        ("get", "/api/resume-renderer/github/status/"),
        ("get", "/api/resume-renderer/github/repositories/"),
        ("post", "/api/resume-renderer/github/import-projects/"),
    ],
)
def test_endpoints_require_authentication(db, method, path):
    resp = getattr(APIClient(), method)(path)
    assert resp.status_code == 401


@override_settings(GITHUB_CLIENT_ID="", GITHUB_CLIENT_SECRET="")
def test_connect_reports_that_github_is_not_configured(api):
    resp = api.get("/api/resume-renderer/github/connect/")
    assert resp.status_code == 503
    assert "not configured" in resp.json()["error"]


@override_settings(**CONFIGURED)
def test_status_reports_configured_but_unconnected(api):
    body = api.get("/api/resume-renderer/github/status/").json()
    assert body == {"connected": False, "login": "", "configured": True}


# ---------------------------------------------------------------------------
# OAuth
# ---------------------------------------------------------------------------


@override_settings(**CONFIGURED)
def test_connect_returns_an_authorization_url_carrying_signed_state(api):
    resp = api.get("/api/resume-renderer/github/connect/", {"redirect_to": "/editor/1"})
    assert resp.status_code == 200

    url = resp.json()["authorization_url"]
    assert url.startswith("https://github.com/login/oauth/authorize?")
    assert "client_id=test-client-id" in url

    state = parse_qs(urlparse(url).query)["state"][0]
    payload = signing.loads(state, salt=GITHUB_STATE_SALT, max_age=600)
    assert payload["redirect_to"] == "/editor/1"


@override_settings(**CONFIGURED)
def test_callback_stores_the_token_against_the_user(api, monkeypatch):
    # Establish the user, then read back the state the connect step issued.
    url = api.get("/api/resume-renderer/github/connect/").json()["authorization_url"]
    state = parse_qs(urlparse(url).query)["state"][0]

    monkeypatch.setattr(
        "resume_renderer.views.requests.post",
        lambda *a, **k: type(
            "R",
            (),
            {
                "raise_for_status": lambda self: None,
                "json": lambda self: {"access_token": "gho_token", "scope": "repo"},
            },
        )(),
    )
    monkeypatch.setattr(
        "resume_renderer.views.get_authenticated_user", lambda token: {"login": "octocat"}
    )

    # The callback is a top-level redirect from github.com: no bearer token.
    resp = APIClient().get(
        "/api/resume-renderer/github/callback/", {"code": "abc", "state": state}
    )
    assert resp.status_code == 200
    assert b"GITHUB_AUTH_SUCCESS" in resp.content

    account = GitHubAccount.objects.get(user__username="ghuser")
    assert account.access_token == "gho_token"
    assert account.github_login == "octocat"

    assert api.get("/api/resume-renderer/github/status/").json()["connected"] is True


@override_settings(**CONFIGURED)
def test_callback_rejects_a_forged_state(db):
    resp = APIClient().get(
        "/api/resume-renderer/github/callback/", {"code": "abc", "state": "forged"}
    )
    assert resp.status_code == 200  # the popup always renders
    assert b"GITHUB_AUTH_ERROR" in resp.content
    assert not GitHubAccount.objects.exists()


@override_settings(**CONFIGURED)
def test_disconnect_forgets_the_account(api, django_user_model):
    user = django_user_model.objects.create(username="ghuser")
    GitHubAccount.objects.create(user=user, access_token="gho_token", github_login="octocat")

    assert api.delete("/api/resume-renderer/github/status/").status_code == 200
    assert not GitHubAccount.objects.exists()


# ---------------------------------------------------------------------------
# Repositories and import
# ---------------------------------------------------------------------------


@override_settings(**CONFIGURED)
def test_repositories_requires_a_connected_account(api):
    resp = api.get("/api/resume-renderer/github/repositories/")
    assert resp.status_code == 401
    assert resp.json()["error"] == "GitHub account not connected."


@override_settings(**CONFIGURED)
def test_repositories_are_returned_in_picker_shape(api, monkeypatch, django_user_model):
    user = django_user_model.objects.create(username="ghuser")
    GitHubAccount.objects.create(user=user, access_token="gho_token")

    monkeypatch.setattr(
        "resume_renderer.services.project_extraction.get_authenticated_repos",
        lambda access_token, max_repos: [
            {
                "id": 1,
                "name": "orbit",
                "full_name": "octocat/orbit",
                "owner": {"login": "octocat"},
                "description": "resume builder",
                "language": "Python",
                "stargazers_count": 12,
                "html_url": "https://github.com/octocat/orbit",
                "updated_at": "2026-01-01T00:00:00Z",
                "private": False,
            }
        ],
    )

    body = api.get("/api/resume-renderer/github/repositories/").json()
    assert body["success"] is True
    assert body["data"][0]["name"] == "orbit"
    assert body["data"][0]["owner"] == "octocat"
    assert body["data"][0]["selected"] is False


@override_settings(**CONFIGURED)
def test_import_returns_schema_shaped_projects(api, monkeypatch, django_user_model):
    user = django_user_model.objects.create(username="ghuser")
    GitHubAccount.objects.create(user=user, access_token="gho_token")

    monkeypatch.setattr(
        "resume_renderer.views.ProjectExtractionService.import_projects",
        lambda self, access_token, repositories: [
            {
                "title": "Orbit",
                "organization": "Personal Project",
                "summary": "Resume builder",
                "timeline": "",
                "bullets": ["Built the LaTeX pipeline"],
                "source_repo": "octocat/orbit",
            }
        ],
    )

    resp = api.post(
        "/api/resume-renderer/github/import-projects/",
        data=json.dumps({"repositories": [{"name": "orbit", "owner": "octocat"}]}),
        content_type="application/json",
    )
    assert resp.status_code == 200
    assert resp.json()["data"][0]["title"] == "Orbit"


# ---------------------------------------------------------------------------
# Extraction service
# ---------------------------------------------------------------------------


class FakeLLM:
    def __init__(self, result):
        self.result = result

    def generate_json(self, prompt):
        return self.result


def test_import_skips_repositories_without_a_readme(monkeypatch):
    monkeypatch.setattr(
        "resume_renderer.services.project_extraction.get_authenticated_user",
        lambda token: {"login": "octocat"},
    )
    monkeypatch.setattr(
        "resume_renderer.services.project_extraction.get_readme",
        lambda owner, name, token: None,
    )

    service = ProjectExtractionService(llm_client=FakeLLM({}))
    with pytest.raises(ProjectExtractionError, match="README"):
        service.import_projects("token", [{"name": "empty", "owner": "octocat"}])


def test_import_strips_stray_keys_the_model_adds(monkeypatch):
    monkeypatch.setattr(
        "resume_renderer.services.project_extraction.get_authenticated_user",
        lambda token: {"login": "octocat"},
    )
    monkeypatch.setattr(
        "resume_renderer.services.project_extraction.get_readme",
        lambda owner, name, token: "# Orbit\nA resume builder.",
    )
    monkeypatch.setattr(
        "resume_renderer.services.project_extraction.get_repo_languages",
        lambda owner, name, token: ["Python"],
    )

    service = ProjectExtractionService(
        llm_client=FakeLLM(
            {
                "title": "Orbit",
                "organization": "Personal Project",
                "summary": "Resume builder",
                "timeline": "",
                "bullets": ["Built the LaTeX pipeline"],
                "confidence": 0.9,  # models add these despite instructions
            }
        )
    )

    projects = service.import_projects("token", [{"name": "orbit", "owner": "octocat"}])
    assert "confidence" not in projects[0]
    assert projects[0]["source_repo"] == "octocat/orbit"


def test_import_accepts_a_single_item_list_from_the_model(monkeypatch):
    monkeypatch.setattr(
        "resume_renderer.services.project_extraction.get_authenticated_user",
        lambda token: {"login": "octocat"},
    )
    monkeypatch.setattr(
        "resume_renderer.services.project_extraction.get_readme",
        lambda owner, name, token: "# Orbit",
    )
    monkeypatch.setattr(
        "resume_renderer.services.project_extraction.get_repo_languages",
        lambda owner, name, token: [],
    )

    service = ProjectExtractionService(
        llm_client=FakeLLM(
            [
                {
                    "title": "Orbit",
                    "organization": "",
                    "summary": "",
                    "timeline": "",
                    "bullets": ["Did the thing"],
                }
            ]
        )
    )

    projects = service.import_projects("token", [{"name": "orbit", "owner": "octocat"}])
    assert projects[0]["title"] == "Orbit"
