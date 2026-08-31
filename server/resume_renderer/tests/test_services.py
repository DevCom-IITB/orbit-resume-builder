import pytest
from django.core.management import call_command

from resume_renderer.services.markdown_parser import MARKDOWN_PARSER
from resume_renderer.services import renderer
from resumes.models import VisualTheme


def test_markdown_parser():
    """Test the markdown parser with various inputs"""
    text = "This is **bold** and this is *italic*."
    excepted = "This is \\textbf{bold} and this is \\textit{italic}."

    text2 = "This is a _underline_ text."
    expected2 = "This is a \\underline{underline} text."

    assert MARKDOWN_PARSER.parse(text) == excepted
    assert MARKDOWN_PARSER.parse(text2) == expected2


@pytest.mark.django_db
def test_seeded_themes_carry_a_usable_preamble():
    """The LaTeX preamble lives on VisualTheme, not in a module constant.

    assemble_resume_latex substitutes the section bodies into __CONTENT__, so
    a theme whose preamble lacks that marker silently renders an empty resume.
    """
    # The data migration creates theme rows with an empty preamble and leaves
    # seed_templates to fill them in — so run it, the way setup does.
    call_command("seed_templates")

    themes = VisualTheme.objects.all()
    assert themes.exists(), "seed_templates should have created visual themes"

    for theme in themes:
        assert "__CONTENT__" in theme.latex_preamble, (
            f"theme '{theme.key}' preamble has no __CONTENT__ placeholder"
        )
        assert "\\begin{document}" in theme.latex_preamble
        assert "\\end{document}" in theme.latex_preamble


def test_ensure_image_exists_force_rebuild_removes_image(monkeypatch):
    class FakeImages:
        def __init__(self):
            self.remove_called = False
            self.get_called = False

        def remove(self, _name, force=False):
            self.remove_called = force

        def get(self, _name):
            self.get_called = True

    class FakeClient:
        def __init__(self):
            self.images = FakeImages()

    fake_client = FakeClient()
    monkeypatch.setattr(renderer, "client", fake_client)

    renderer.ensure_image_exists(force_rebuild=True)

    assert fake_client.images.remove_called is True
    assert fake_client.images.get_called is True
