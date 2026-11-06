import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from rest_framework.test import APIClient

from resumes import versions


@pytest.fixture
def ctx(db):
    call_command("seed_templates", verbosity=0)
    user = get_user_model().objects.create_user(username="carol", password="x")
    client = APIClient()
    client.force_authenticate(user=user)
    resume = client.post(
        "/api/resumes/",
        {"title": "R", "template_key": "iitb-general", "visual_theme_key": "iitb-classic"},
        format="json",
    ).json()
    section = next(s for s in resume["sections"] if s["section_type"]["key"] == "key_projects")
    base = f"/api/resumes/{resume['id']}"
    return client, resume, section, base


def _entry(client, base, section, title):
    content = {"title": title, "organization": "", "summary": "", "timeline": "", "bullets": ["x"]}
    return client.post(f"{base}/sections/{section['id']}/entries/", {"content": content}, format="json").json()


def _titles(client, base):
    d = client.get(f"{base}/").json()
    s = next(s for s in d["sections"] if s["section_type"]["key"] == "key_projects")
    return [e["content"]["title"] for e in s["entries"]]


def test_edits_in_quick_succession_share_a_snapshot(ctx):
    client, resume, section, base = ctx
    _entry(client, base, section, "A")
    _entry(client, base, section, "B")
    _entry(client, base, section, "C")
    assert len(client.get(f"{base}/versions/").json()["results"]) == 1


def test_restore_brings_content_back_and_is_undoable(ctx):
    client, resume, section, base = ctx
    _entry(client, base, section, "A")
    client.post(f"{base}/versions/", format="json")  # checkpoint with A only
    cp = client.get(f"{base}/versions/").json()["results"][0]["id"]
    _entry(client, base, section, "B")
    assert _titles(client, base) == ["A", "B"]

    out = client.post(f"{base}/versions/{cp}/restore/", format="json")
    assert out.status_code == 200
    assert _titles(client, base) == ["A"]

    # the restore took a snapshot of the "A, B" state first, so it can be undone
    newest_first = client.get(f"{base}/versions/").json()["results"]
    undo = next(v for v in newest_first if v["entries"] == max(x["entries"] for x in newest_first))
    client.post(f"{base}/versions/{undo['id']}/restore/", format="json")
    assert _titles(client, base) == ["A", "B"]


def test_old_snapshots_are_pruned(ctx):
    client, resume, section, base = ctx
    from resumes.models import Resume

    r = Resume.objects.get(id=resume["id"])
    for _ in range(versions.KEEP + 5):
        versions.snapshot(r, force=True)
    assert r.versions.count() == versions.KEEP


def test_cannot_restore_someone_elses_version(ctx):
    client, resume, section, base = ctx
    client.post(f"{base}/versions/", format="json")
    vid = client.get(f"{base}/versions/").json()["results"][0]["id"]
    other = APIClient()
    other.force_authenticate(user=get_user_model().objects.create_user(username="dave", password="x"))
    assert other.post(f"{base}/versions/{vid}/restore/", format="json").status_code == 404


def test_history_older_than_a_day_is_dropped(ctx):
    from datetime import timedelta

    from django.utils import timezone

    from resumes.models import Version

    client, resume, section, base = ctx
    _entry(client, base, section, "A")
    old = Version.objects.filter(resume_id=resume["id"]).first()
    Version.objects.filter(id=old.id).update(created_at=timezone.now() - timedelta(hours=25))

    listed = client.get(f"{base}/versions/").json()["results"]

    assert str(old.id) not in [v["id"] for v in listed]
    assert not Version.objects.filter(id=old.id).exists()
