import pytest
from rest_framework.test import APIClient


class FakeResp:
    def __init__(self, code, body):
        self.status_code, self._body = code, body

    def json(self):
        return self._body


def _get(monkeypatch, settings, resp):
    settings.DEV_AUTH_BYPASS = False
    monkeypatch.setattr("utils.token_dec.requests.get", lambda *a, **k: resp)
    return APIClient().get("/api/resumes/", HTTP_AUTHORIZATION="Bearer sometoken")


@pytest.mark.django_db
def test_reach_403_for_a_bad_token_becomes_401_so_the_client_refreshes(monkeypatch, settings):
    r = _get(monkeypatch, settings, FakeResp(403, {"detail": "Invalid or expired token"}))
    assert r.status_code == 401


@pytest.mark.django_db
def test_wrong_service_key_stays_403(monkeypatch, settings):
    r = _get(monkeypatch, settings, FakeResp(403, {"error": "Invalid service key"}))
    assert r.status_code == 403


@pytest.mark.django_db
def test_valid_reach_token_signs_in_that_user(monkeypatch, settings):
    r = _get(monkeypatch, settings, FakeResp(200, {"user": "aarav", "id": 7}))
    assert r.status_code == 200
