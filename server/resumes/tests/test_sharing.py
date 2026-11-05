import base64

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from resumes.models import ShareLink


@pytest.fixture
def ctx(db, monkeypatch):
    call_command("seed_templates", verbosity=0)
    monkeypatch.setattr("resumes.sharing.compile_latex", lambda latex: b"%PDF-fake")
    monkeypatch.setattr("resumes.sharing.assemble_resume_latex", lambda r: "latex")
    user = get_user_model().objects.create_user(username="erin", password="x")
    owner = APIClient()
    owner.force_authenticate(user=user)
    resume = owner.post(
        "/api/resumes/",
        {"title": "Erin CV", "template_key": "iitb-general", "visual_theme_key": "iitb-classic"},
        format="json",
    ).json()
    return owner, resume["id"], APIClient()  # APIClient() is anonymous


def test_create_link_and_view_it_anonymously(ctx):
    owner, rid, anon = ctx
    link = owner.post(f"/api/resumes/{rid}/share/", {"expires_in_days": 7}, format="json").json()
    assert link["live"] and link["expires_at"]
    out = anon.get(f"/api/shared/{link['token']}/").json()
    assert out["title"] == "Erin CV"
    assert base64.b64decode(out["pdf"]) == b"%PDF-fake"


def test_unknown_expired_and_revoked_links_are_404(ctx):
    owner, rid, anon = ctx
    assert anon.get("/api/shared/nope/").status_code == 404
    link = owner.post(f"/api/resumes/{rid}/share/", {}, format="json").json()
    ShareLink.objects.filter(token=link["token"]).update(expires_at=timezone.now() - timezone.timedelta(days=1))
    assert anon.get(f"/api/shared/{link['token']}/").status_code == 404
    owner.post(f"/api/resumes/{rid}/share/", {"expires_in_days": 3}, format="json")
    assert anon.get(f"/api/shared/{link['token']}/").status_code == 200
    assert owner.delete(f"/api/resumes/{rid}/share/").status_code == 204
    assert anon.get(f"/api/shared/{link['token']}/").status_code == 404


def test_reviewers_comment_and_owner_resolves(ctx):
    owner, rid, anon = ctx
    token = owner.post(f"/api/resumes/{rid}/share/", {}, format="json").json()["token"]
    ok = anon.post(f"/api/shared/{token}/comments/", {"name": "Senior", "text": "Add a number here", "section_key": "key_projects"}, format="json")
    assert ok.status_code == 201
    assert anon.post(f"/api/shared/{token}/comments/", {"name": "", "text": "x"}, format="json").status_code == 400
    comments = owner.get(f"/api/resumes/{rid}/share/").json()["comments"]
    assert [c["text"] for c in comments] == ["Add a number here"]
    done = owner.patch(f"/api/resumes/{rid}/comments/{comments[0]['id']}/", {"resolved": True}, format="json").json()
    assert done["resolved"] is True


def test_comments_can_be_turned_off(ctx):
    owner, rid, anon = ctx
    token = owner.post(f"/api/resumes/{rid}/share/", {"allow_comments": False}, format="json").json()["token"]
    assert anon.post(f"/api/shared/{token}/comments/", {"name": "A", "text": "b"}, format="json").status_code == 403


def test_only_the_owner_manages_the_link(ctx):
    owner, rid, anon = ctx
    stranger = APIClient()
    stranger.force_authenticate(user=get_user_model().objects.create_user(username="frank", password="x"))
    assert stranger.post(f"/api/resumes/{rid}/share/", {}, format="json").status_code == 404
    assert anon.post(f"/api/resumes/{rid}/share/", {}, format="json").status_code == 401
