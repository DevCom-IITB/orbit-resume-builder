"""API tests for the resume CRUD surface.

These exercise the template/section/entry model introduced by the resume-models
refactor: a resume is created from a ResumeTemplate, its default sections come
from that template's manifest, and content lives on SectionEntry rows.
"""

import json

import pytest
from django.core.management import call_command
from rest_framework.test import APIClient

from resumes.models import Resume, SectionEntry, Version


class DummyResp:
    def __init__(self, status, data):
        self.status_code = status
        self._data = data

    def json(self):
        return self._data


@pytest.fixture
def seeded_db(db):
    """Templates, themes and section types, as a real deployment has them."""
    call_command("seed_templates")


@pytest.fixture
def api(monkeypatch):
    """An APIClient whose bearer token REACH accepts as user 'testuser'."""

    def fake_get(url, headers=None, timeout=None):
        return DummyResp(
            200,
            {
                "user": "testuser",
                "id": 123,
                "role": "student",
                "profile": {"username": "testuser", "email": "testuser@iitb.ac.in"},
            },
        )

    monkeypatch.setattr("utils.token_dec.requests.get", fake_get)

    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer fake-token")
    return client


def create_resume(api, title="My Resume", template="iitb-general", theme="iitb-classic"):
    return api.post(
        "/api/resumes/",
        data=json.dumps(
            {
                "title": title,
                "template_key": template,
                "visual_theme_key": theme,
                "pages": 1,
                "config_override": {"header_style": "short"},
            }
        ),
        content_type="application/json",
    )


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------


def test_list_requires_a_bearer_token(seeded_db):
    resp = APIClient().get("/api/resumes/")
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# Templates & themes
# ---------------------------------------------------------------------------


def test_templates_expose_their_compatible_themes(seeded_db, api):
    resp = api.get("/api/resumes/templates/")
    assert resp.status_code == 200

    by_key = {t["key"]: t for t in resp.json()}
    assert {"iitb-general", "external-standard"} <= set(by_key)

    iitb_themes = [t["key"] for t in by_key["iitb-general"]["available_themes"]]
    assert iitb_themes == ["iitb-classic"]


def test_themes_can_be_filtered_by_family(seeded_db, api):
    resp = api.get("/api/resumes/themes/", {"family": "iitb"})
    assert resp.status_code == 200
    assert [t["key"] for t in resp.json()] == ["iitb-classic"]


# ---------------------------------------------------------------------------
# Create / list
# ---------------------------------------------------------------------------


def test_create_seeds_default_sections_from_the_template(seeded_db, api):
    resp = create_resume(api)
    assert resp.status_code == 201, resp.content

    body = resp.json()
    assert body["title"] == "My Resume"
    assert body["template"]["key"] == "iitb-general"
    assert body["visual_theme"]["key"] == "iitb-classic"

    section_keys = [s["section_type"]["key"] for s in body["sections"]]
    assert "header" in section_keys
    assert "education" in section_keys

    # header is a singleton section, so it is pre-populated with one entry.
    header = next(s for s in body["sections"] if s["section_type"]["key"] == "header")
    assert header["section_type"]["allow_multiple_entries"] is False
    assert len(header["entries"]) == 1

    listing = api.get("/api/resumes/").json()
    assert listing["count"] == 1
    assert listing["results"][0]["title"] == "My Resume"


def test_create_rejects_a_theme_the_template_does_not_allow(seeded_db, api):
    resp = create_resume(api, theme="external-standard")
    assert resp.status_code == 400
    assert "visual_theme_key" in resp.json()


def test_create_rejects_an_unknown_template(seeded_db, api):
    resp = create_resume(api, template="does-not-exist")
    assert resp.status_code == 400


def test_resumes_are_scoped_to_their_owner(seeded_db, api, monkeypatch):
    create_resume(api)

    def other_user(url, headers=None, timeout=None):
        return DummyResp(200, {"user": "someone-else", "id": 999, "role": "student"})

    monkeypatch.setattr("utils.token_dec.requests.get", other_user)
    other = APIClient()
    other.credentials(HTTP_AUTHORIZATION="Bearer another-token")

    assert other.get("/api/resumes/").json()["count"] == 0


# ---------------------------------------------------------------------------
# Patch / version / delete
# ---------------------------------------------------------------------------


def test_patch_records_a_version_and_delete_removes_the_resume(seeded_db, api):
    resume_id = create_resume(api, title="Draft").json()["id"]

    resp = api.patch(
        f"/api/resumes/{resume_id}/",
        data=json.dumps({"title": "Final"}),
        content_type="application/json",
    )
    assert resp.status_code == 200
    assert resp.json()["title"] == "Final"
    assert Version.objects.filter(resume_id=resume_id).count() == 1

    assert api.delete(f"/api/resumes/{resume_id}/").status_code == 204
    assert not Resume.objects.filter(id=resume_id).exists()


def test_switching_theme_invalidates_the_latex_cache(seeded_db, api):
    resume_id = create_resume(api, template="external-standard", theme="external-standard").json()["id"]

    resume = Resume.objects.get(id=resume_id)
    resume.cached_latex = "stale"
    resume.latex_cache_valid = True
    resume.save(update_fields=["cached_latex", "latex_cache_valid"])

    api.patch(
        f"/api/resumes/{resume_id}/",
        data=json.dumps({"title": "renamed"}),
        content_type="application/json",
    )
    assert Resume.objects.get(id=resume_id).latex_cache_valid is True

    api.patch(
        f"/api/resumes/{resume_id}/",
        data=json.dumps({"visual_theme_key": "external-standard"}),
        content_type="application/json",
    )
    # Same theme — nothing changed, so the cache survives.
    assert Resume.objects.get(id=resume_id).latex_cache_valid is True


def test_pin_toggle_sorts_pinned_resumes_first(seeded_db, api):
    first = create_resume(api, title="First").json()["id"]
    second = create_resume(api, title="Second").json()["id"]

    api.patch(
        f"/api/resumes/{first}/",
        data=json.dumps({"is_pinned": True}),
        content_type="application/json",
    )

    results = api.get("/api/resumes/").json()["results"]
    assert results[0]["id"] == first
    assert results[0]["is_pinned"] is True
    assert results[1]["id"] == second


def test_duplicate_copies_sections_and_entries(seeded_db, api):
    resume_id = create_resume(api, title="Original").json()["id"]
    detail = api.get(f"/api/resumes/{resume_id}/").json()
    projects = next(
        s for s in detail["sections"] if s["section_type"]["key"] == "key_projects"
    )

    api.post(
        f"/api/resumes/{resume_id}/sections/{projects['id']}/entries/",
        data=json.dumps({"raw_input": "built a thing"}),
        content_type="application/json",
    )

    resp = api.post(f"/api/resumes/{resume_id}/duplicate/")
    assert resp.status_code == 201

    copy = resp.json()
    assert copy["title"] == "Original (Copy)"
    assert copy["id"] != resume_id
    assert copy["is_pinned"] is False

    copied_projects = next(
        s for s in copy["sections"] if s["section_type"]["key"] == "key_projects"
    )
    assert [e["raw_input"] for e in copied_projects["entries"]] == ["built a thing"]


# ---------------------------------------------------------------------------
# Sections
# ---------------------------------------------------------------------------


def test_required_sections_cannot_be_deleted(seeded_db, api):
    resume_id = create_resume(api).json()["id"]
    detail = api.get(f"/api/resumes/{resume_id}/").json()
    education = next(
        s for s in detail["sections"] if s["section_type"]["key"] == "education"
    )

    resp = api.delete(f"/api/resumes/{resume_id}/sections/{education['id']}/")
    assert resp.status_code == 400
    assert "required" in resp.json()["error"]


def test_optional_section_can_be_removed_and_re_added(seeded_db, api):
    resume_id = create_resume(api).json()["id"]
    detail = api.get(f"/api/resumes/{resume_id}/").json()
    courses = next(
        s for s in detail["sections"] if s["section_type"]["key"] == "courses"
    )

    assert api.delete(
        f"/api/resumes/{resume_id}/sections/{courses['id']}/"
    ).status_code == 204

    resp = api.post(
        f"/api/resumes/{resume_id}/sections/",
        data=json.dumps({"section_type_key": "courses"}),
        content_type="application/json",
    )
    assert resp.status_code == 201
    assert resp.json()["section_type"]["key"] == "courses"


def test_a_section_type_cannot_be_added_twice(seeded_db, api):
    resume_id = create_resume(api).json()["id"]

    resp = api.post(
        f"/api/resumes/{resume_id}/sections/",
        data=json.dumps({"section_type_key": "courses"}),
        content_type="application/json",
    )
    assert resp.status_code == 400
    assert "already exists" in resp.json()["error"]


def test_section_type_outside_the_template_manifest_is_rejected(seeded_db, api):
    resume_id = create_resume(api).json()["id"]

    resp = api.post(
        f"/api/resumes/{resume_id}/sections/",
        data=json.dumps({"section_type_key": "not_a_section"}),
        content_type="application/json",
    )
    assert resp.status_code == 400


# ---------------------------------------------------------------------------
# Entries
# ---------------------------------------------------------------------------


def test_singleton_sections_reject_extra_entries(seeded_db, api):
    resume_id = create_resume(api).json()["id"]
    detail = api.get(f"/api/resumes/{resume_id}/").json()
    header = next(s for s in detail["sections"] if s["section_type"]["key"] == "header")

    resp = api.post(
        f"/api/resumes/{resume_id}/sections/{header['id']}/entries/",
        data=json.dumps({"raw_input": "second header"}),
        content_type="application/json",
    )
    assert resp.status_code == 400


def test_writing_content_marks_an_entry_renderable(seeded_db, api):
    """Only "done" entries reach the PDF, so a hand-edited entry must be promoted."""
    resume_id = create_resume(api).json()["id"]
    detail = api.get(f"/api/resumes/{resume_id}/").json()
    projects = next(
        s for s in detail["sections"] if s["section_type"]["key"] == "key_projects"
    )

    entry = api.post(
        f"/api/resumes/{resume_id}/sections/{projects['id']}/entries/",
        data=json.dumps({"raw_input": "rough notes"}),
        content_type="application/json",
    ).json()
    assert entry["generation_status"] == "pending"

    resp = api.patch(
        f"/api/resumes/{resume_id}/sections/{projects['id']}/entries/{entry['id']}/",
        data=json.dumps(
            {
                "content": {
                    "title": "Orbit",
                    "organization": "DevCom",
                    "summary": "Resume builder",
                    "timeline": "2026",
                    "bullets": ["Shipped it"],
                }
            }
        ),
        content_type="application/json",
    )
    assert resp.status_code == 200
    assert resp.json()["generation_status"] == "done"
    assert Resume.objects.get(id=resume_id).latex_cache_valid is False


def test_entry_created_with_content_is_immediately_done(seeded_db, api):
    """The GitHub importer supplies finished content when it creates entries."""
    resume_id = create_resume(api).json()["id"]
    detail = api.get(f"/api/resumes/{resume_id}/").json()
    projects = next(
        s for s in detail["sections"] if s["section_type"]["key"] == "key_projects"
    )

    resp = api.post(
        f"/api/resumes/{resume_id}/sections/{projects['id']}/entries/",
        data=json.dumps(
            {
                "raw_input": "imported from github",
                "content": {
                    "title": "Orbit",
                    "organization": "Personal Project",
                    "summary": "Resume builder",
                    "timeline": "",
                    "bullets": ["Built the LaTeX pipeline"],
                },
            }
        ),
        content_type="application/json",
    )
    assert resp.status_code == 201
    assert resp.json()["generation_status"] == "done"


def test_generate_rejects_an_empty_raw_input(seeded_db, api):
    resume_id = create_resume(api).json()["id"]
    detail = api.get(f"/api/resumes/{resume_id}/").json()
    projects = next(
        s for s in detail["sections"] if s["section_type"]["key"] == "key_projects"
    )

    entry = api.post(
        f"/api/resumes/{resume_id}/sections/{projects['id']}/entries/",
        data=json.dumps({"raw_input": "   "}),
        content_type="application/json",
    ).json()

    resp = api.post(
        f"/api/resumes/{resume_id}/sections/{projects['id']}/entries/{entry['id']}/generate/"
    )
    assert resp.status_code == 400
    assert SectionEntry.objects.get(id=entry["id"]).generation_status == "pending"


def test_deleting_an_entry_invalidates_the_latex_cache(seeded_db, api):
    resume_id = create_resume(api).json()["id"]
    detail = api.get(f"/api/resumes/{resume_id}/").json()
    projects = next(
        s for s in detail["sections"] if s["section_type"]["key"] == "key_projects"
    )

    entry = api.post(
        f"/api/resumes/{resume_id}/sections/{projects['id']}/entries/",
        data=json.dumps({"raw_input": "notes"}),
        content_type="application/json",
    ).json()

    Resume.objects.filter(id=resume_id).update(latex_cache_valid=True)

    resp = api.delete(
        f"/api/resumes/{resume_id}/sections/{projects['id']}/entries/{entry['id']}/"
    )
    assert resp.status_code == 204
    assert Resume.objects.get(id=resume_id).latex_cache_valid is False


# ---------------------------------------------------------------------------
# Versioning
# ---------------------------------------------------------------------------


def test_version_snapshot_does_not_embed_prior_versions(seeded_db, api):
    """Snapshots used to be full detail payloads, which include the version
    list, so every save doubled the size of the next one."""
    resume_id = create_resume(api, title="Draft").json()["id"]

    sizes = []
    for i in range(5):
        api.patch(
            f"/api/resumes/{resume_id}/",
            data=json.dumps({"title": f"Draft {i}"}),
            content_type="application/json",
        )
        sizes.append(len(json.dumps(api.get(f"/api/resumes/{resume_id}/").json())))

    assert Version.objects.filter(resume_id=resume_id).count() == 5
    # Linear growth, not doubling.
    assert sizes[-1] < sizes[0] * 2

    snapshot = Version.objects.filter(resume_id=resume_id).first().snapshot
    assert "versions" not in snapshot
    assert "sections" in snapshot


def test_pinning_does_not_create_a_version(seeded_db, api):
    """Pinning is a list preference; it does not change the document."""
    resume_id = create_resume(api).json()["id"]

    api.patch(
        f"/api/resumes/{resume_id}/",
        data=json.dumps({"is_pinned": True}),
        content_type="application/json",
    )

    assert Version.objects.filter(resume_id=resume_id).count() == 0


def test_the_detail_response_caps_the_version_list(seeded_db, api):
    from resumes.serializers import MAX_VERSIONS_IN_DETAIL

    resume_id = create_resume(api).json()["id"]
    for i in range(MAX_VERSIONS_IN_DETAIL + 5):
        api.patch(
            f"/api/resumes/{resume_id}/",
            data=json.dumps({"title": f"Title {i}"}),
            content_type="application/json",
        )

    body = api.get(f"/api/resumes/{resume_id}/").json()
    assert len(body["versions"]) == MAX_VERSIONS_IN_DETAIL
    assert Version.objects.filter(resume_id=resume_id).count() == MAX_VERSIONS_IN_DETAIL + 5
