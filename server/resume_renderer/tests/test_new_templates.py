"""The ATS, research and two-column templates: assembly, sidebar split, real compile."""

import pytest
from django.core.management import call_command

from resumes.models import Resume, Section, SectionEntry, SectionTypeDefinition, ResumeTemplate, VisualTheme
from resume_renderer.services.renderer import _get_docker_client, assemble_resume_latex, compile_latex

KEYS = ["ats-plain-general", "research-cv-general", "modern-two-column-general"]

CONTENT = {
    "header": {"name": "Aarav Sharma", "roll_no": "24B0000", "department": "CSE", "degree": "B.Tech.", "institution": "IIT Bombay", "gender": "", "email": "a@b.in", "phone": "+91 90000 00000"},
    "education": [{"examination": "B.Tech.", "university": "IIT Bombay", "institute": "IIT Bombay", "year": "2028", "cpi": "8.9/10"}],
    "key_projects": [{"title": "Orbit", "organization": "DevCom", "summary": "", "timeline": "2026", "bullets": ["Built it"]}],
    "other_projects": [{"title": "Side Thing", "organization": "Self", "summary": "", "timeline": "2025", "bullets": ["Made it"]}],
    "technical_skills": [{"category": "Languages", "skills": ["Python"]}],
    "courses": [{"category": "CS", "courses": ["Data Structures"]}],
    "scholastic_achievements": [{"text": "Won a thing", "year": "2024"}],
}


@pytest.fixture
def make(db, django_user_model):
    call_command("seed_templates", verbosity=0)
    user = django_user_model.objects.create_user(username="tpl", password="x")

    def build(key):
        tmpl = ResumeTemplate.objects.get(key=key)
        theme = tmpl.available_themes.first()
        resume = Resume.objects.create(owner=user, title=key, template=tmpl, visual_theme=theme)
        for i, (skey, content) in enumerate(CONTENT.items()):
            sec = Section.objects.create(resume=resume, section_type=SectionTypeDefinition.objects.get(key=skey), order=i)
            SectionEntry.objects.create(
                section=sec, content=content if isinstance(content, list) else content, generation_status="done"
            )
        return resume

    return build


@pytest.mark.parametrize("key", KEYS)
def test_assembles_without_unfilled_placeholders(make, key):
    latex = assemble_resume_latex(make(key))
    assert "__" not in latex.replace("\\__", "")  # no leftover __PLACEHOLDER__
    assert "Aarav Sharma" in latex and "Orbit" in latex


def test_two_column_puts_skills_in_the_sidebar(make):
    latex = assemble_resume_latex(make("modern-two-column-general"))
    main, sidebar = latex.split(r"\end{minipage}\hfill", 1)
    assert "Orbit" in main and "Technical Skills" not in main
    assert "Technical Skills" in sidebar and "Won a thing" in sidebar


def test_research_template_renames_headings(make):
    latex = assemble_resume_latex(make("research-cv-general"))
    assert "Research and Projects" in latex and "Relevant Coursework" in latex


def test_modern_template_is_one_page(db):
    call_command("seed_templates", verbosity=0)
    assert ResumeTemplate.objects.get(key="modern-two-column-general").max_pages == 1


@pytest.mark.docker
@pytest.mark.parametrize("key", KEYS)
def test_compiles_to_a_pdf(make, key):
    if _get_docker_client() is None:
        pytest.skip("Docker is not available")
    assert compile_latex(assemble_resume_latex(make(key))).startswith(b"%PDF")
