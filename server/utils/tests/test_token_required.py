"""Tests for the REACH bearer-token decorator.

The dev bypass is the sensitive part: it must be impossible to reach without
DEBUG, since it hands out any account for the asking.
"""

from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APIClient


class DummyResp:
    def __init__(self, status, data):
        self.status_code = status
        self._data = data

    def json(self):
        return self._data


PATH = "/api/resumes/"


def test_missing_authorization_header_is_rejected(db):
    assert APIClient().get(PATH).status_code == 401


def test_non_bearer_authorization_is_rejected(db):
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Basic abc123")
    # DRF's BasicAuthentication claims the header first and answers 403; either
    # way the request never reaches the view.
    assert client.get(PATH).status_code in (401, 403)


def test_empty_bearer_token_is_rejected(db):
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer   ")
    assert client.get(PATH).status_code == 401


def test_reach_rejection_is_passed_through(db, monkeypatch):
    monkeypatch.setattr(
        "utils.token_dec.requests.get",
        lambda url, headers=None, timeout=None: DummyResp(401, {"error": "expired"}),
    )
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer stale")
    assert client.get(PATH).status_code == 401


def test_unreachable_reach_reports_a_gateway_error(db, monkeypatch):
    def boom(url, headers=None, timeout=None):
        raise ConnectionError("no route to host")

    monkeypatch.setattr("utils.token_dec.requests.get", boom)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer anything")
    assert client.get(PATH).status_code == 502


def test_profile_fields_are_mirrored_from_reach(db, monkeypatch):
    """The header converter falls back to the user's real name and email."""
    monkeypatch.setattr(
        "utils.token_dec.requests.get",
        lambda url, headers=None, timeout=None: DummyResp(
            200,
            {
                "user": "mirrored",
                "profile": {
                    "email": "mirrored@iitb.ac.in",
                    "first_name": "Mirror",
                    "last_name": "Ed",
                },
            },
        ),
    )
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer good")
    assert client.get(PATH).status_code == 200

    user = get_user_model().objects.get(username="mirrored")
    assert user.email == "mirrored@iitb.ac.in"
    assert user.first_name == "Mirror"


# ---------------------------------------------------------------------------
# Dev bypass
# ---------------------------------------------------------------------------


@override_settings(DEBUG=True, DEV_AUTH_BYPASS=True)
def test_dev_token_signs_in_and_creates_the_user(db):
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer dev:localdev")

    assert client.get(PATH).status_code == 200
    assert get_user_model().objects.filter(username="localdev").exists()


@override_settings(DEBUG=False, DEV_AUTH_BYPASS=True)
def test_dev_token_is_ignored_when_debug_is_off(db, monkeypatch):
    """DEV_AUTH_BYPASS alone must not be enough — it would be a login bypass."""
    calls = []

    def fake_verify(url, headers=None, timeout=None):
        calls.append(headers)
        return DummyResp(401, {"error": "invalid token"})

    monkeypatch.setattr("utils.token_dec.requests.get", fake_verify)

    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer dev:intruder")

    assert client.get(PATH).status_code == 401
    # It was forwarded to REACH like any other token, not short-circuited.
    assert calls
    assert not get_user_model().objects.filter(username="intruder").exists()


@override_settings(DEBUG=True, DEV_AUTH_BYPASS=False)
def test_dev_token_is_ignored_when_the_bypass_is_off(db, monkeypatch):
    monkeypatch.setattr(
        "utils.token_dec.requests.get",
        lambda url, headers=None, timeout=None: DummyResp(401, {"error": "nope"}),
    )
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer dev:intruder")

    assert client.get(PATH).status_code == 401
    assert not get_user_model().objects.filter(username="intruder").exists()
