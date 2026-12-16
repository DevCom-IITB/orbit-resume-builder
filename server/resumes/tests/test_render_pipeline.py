"""Tests for resume assembly and the PDF compilation fallbacks."""

import base64
import json
import os
import stat

import pytest
from django.core.management import call_command
from rest_framework.test import APIClient

from resume_renderer.services import renderer
from resumes.models import Resume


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
    def fake_get(url, headers=None, timeout=None):
        return DummyResp(200, {"user": "renderuser", "id": 7, "role": "student"})

    monkeypatch.setattr("utils.token_dec.requests.get", fake_get)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION="Bearer fake-token")
    return client


def build_resume(api):
    """A resume with one generated key-project entry, ready to render."""
    resume = api.post(
        "/api/resumes/",
        data=json.dumps(
            {
                "title": "Render Test",
                "template_key": "iitb-general",
                "visual_theme_key": "iitb-classic",
                "pages": 1,
                "config_override": {},
            }
        ),
        content_type="application/json",
    ).json()

    projects = next(
        s for s in resume["sections"] if s["section_type"]["key"] == "key_projects"
    )
    api.post(
        f"/api/resumes/{resume['id']}/sections/{projects['id']}/entries/",
        data=json.dumps(
            {
                "raw_input": "orbit",
                "content": {
                    "title": "Orbit",
                    "organization": "DevCom",
                    "summary": "Resume builder",
                    "timeline": "2026",
                    "bullets": ["Built the LaTeX pipeline"],
                },
            }
        ),
        content_type="application/json",
    )
    return resume["id"]


# ---------------------------------------------------------------------------
# Assembly
# ---------------------------------------------------------------------------


def test_assemble_only_includes_generated_entries(seeded_db, api):
    """Entries still pending have no content, so they must not reach the PDF."""
    resume_id = build_resume(api)
    from resumes.models import Section, SectionTypeDefinition

    experience = Section.objects.create(
        resume_id=resume_id,
        section_type=SectionTypeDefinition.objects.get(key="professional_experience"),
        order=99,
    )
    api.post(
        f"/api/resumes/{resume_id}/sections/{experience.id}/entries/",
        data=json.dumps({"raw_input": "not generated yet"}),
        content_type="application/json",
    )

    latex = renderer.assemble_resume_latex(Resume.objects.get(id=resume_id))

    assert "KEY PROJECTS" in latex
    assert "Built the LaTeX pipeline" in latex
    assert "PROFESSIONAL EXPERIENCE" not in latex


def test_assemble_caches_and_reuses_the_document(seeded_db, api):
    resume_id = build_resume(api)
    resume = Resume.objects.get(id=resume_id)

    renderer.assemble_resume_latex(resume)
    assert resume.latex_cache_valid is True

    resume.cached_latex += "\n% sentinel"
    resume.save(update_fields=["cached_latex"])

    assert renderer.assemble_resume_latex(resume).endswith("% sentinel")


def test_assemble_reports_a_theme_with_no_preamble(seeded_db, api):
    """The data migration leaves the preamble empty for seed_templates."""
    resume_id = build_resume(api)
    resume = Resume.objects.get(id=resume_id)
    resume.visual_theme.latex_preamble = ""
    resume.visual_theme.save(update_fields=["latex_preamble"])
    resume.latex_cache_valid = False

    with pytest.raises(RuntimeError, match="__SPACING_SETUP__"):
        renderer.assemble_resume_latex(resume)


# ---------------------------------------------------------------------------
# Compilation fallbacks
# ---------------------------------------------------------------------------


def fake_pdflatex(tmp_path, body=b"%PDF-1.4 fake"):
    """A stub pdflatex that writes main.pdf, so no TeX install is needed."""
    script = tmp_path / "pdflatex"
    script.write_text(
        "#!/bin/sh\n"
        f"printf '%s' '{body.decode()}' > main.pdf\n"
        "exit 0\n"
    )
    script.chmod(script.stat().st_mode | stat.S_IEXEC)
    return str(script)


def test_compile_falls_back_to_local_pdflatex_without_docker(monkeypatch, tmp_path):
    monkeypatch.setattr(renderer, "_get_docker_client", lambda: None)
    monkeypatch.setattr(renderer, "_local_pdflatex", lambda: fake_pdflatex(tmp_path))

    assert renderer.compile_latex("\\documentclass{article}") == b"%PDF-1.4 fake"


def test_compile_falls_back_when_the_container_is_missing(monkeypatch, tmp_path):
    """Docker running but no render container is the common half-set-up case."""
    monkeypatch.setattr(renderer, "_get_docker_client", lambda: object())
    monkeypatch.setattr(
        renderer,
        "_get_latex_container",
        lambda: (_ for _ in ()).throw(RuntimeError("not found")),
    )
    monkeypatch.setattr(renderer, "_local_pdflatex", lambda: fake_pdflatex(tmp_path))

    assert renderer.compile_latex("\\documentclass{article}") == b"%PDF-1.4 fake"


def test_compile_explains_itself_when_no_toolchain_exists(monkeypatch):
    renderer.cache.clear()
    monkeypatch.setattr(renderer, "_get_docker_client", lambda: None)
    monkeypatch.setattr(renderer, "_local_pdflatex", lambda: None)

    with pytest.raises(RuntimeError, match="Docker client is not available"):
        renderer.compile_latex("\\documentclass{article}")


def test_local_compile_surfaces_the_tex_log_on_failure(monkeypatch, tmp_path):
    failing = tmp_path / "pdflatex"
    failing.write_text("#!/bin/sh\necho '! Undefined control sequence.'\nexit 1\n")
    failing.chmod(failing.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setattr(renderer, "_local_pdflatex", lambda: str(failing))

    with pytest.raises(RuntimeError, match="Undefined control sequence"):
        renderer.compile_latex_locally("\\documentclass{article}")


def test_local_compile_copies_the_logo_alongside_the_source(monkeypatch, tmp_path):
    """The IITB header \\includegraphics the logo; it must sit in the workdir."""
    probe = tmp_path / "pdflatex"
    probe.write_text(
        "#!/bin/sh\n"
        "test -f iitb-logo.png || exit 3\n"
        "printf '%s' '%PDF-1.4' > main.pdf\n"
    )
    probe.chmod(probe.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setattr(renderer, "_local_pdflatex", lambda: str(probe))

    assert os.path.exists(os.path.join(renderer._logo_dir(), "iitb-logo.png"))
    assert renderer.compile_latex_locally("x") == b"%PDF-1.4"


# ---------------------------------------------------------------------------
# HTTP surface
# ---------------------------------------------------------------------------


def test_render_endpoint_returns_base64_pdf_and_latex(seeded_db, api, monkeypatch):
    resume_id = build_resume(api)
    monkeypatch.setattr(
        "resumes.views.compile_latex", lambda latex: b"%PDF-1.4 rendered"
    )

    resp = api.post(f"/api/resumes/{resume_id}/render/")
    assert resp.status_code == 200

    body = resp.json()
    assert base64.b64decode(body["pdf"]) == b"%PDF-1.4 rendered"
    assert "KEY PROJECTS" in body["latex"]


def test_render_endpoint_reports_compilation_failure(seeded_db, api, monkeypatch):
    resume_id = build_resume(api)

    def boom(latex):
        raise RuntimeError("Container 'latex-renderer' not found.")

    monkeypatch.setattr("resumes.views.compile_latex", boom)

    resp = api.post(f"/api/resumes/{resume_id}/render/")
    assert resp.status_code == 500
    assert resp.json()["error"] == "Resume compilation failed."


def test_render_rejects_another_users_resume(seeded_db, api, monkeypatch):
    resume_id = build_resume(api)

    def other_user(url, headers=None, timeout=None):
        return DummyResp(200, {"user": "intruder", "id": 8, "role": "student"})

    monkeypatch.setattr("utils.token_dec.requests.get", other_user)
    other = APIClient()
    other.credentials(HTTP_AUTHORIZATION="Bearer other-token")

    assert other.post(f"/api/resumes/{resume_id}/render/").status_code == 404
