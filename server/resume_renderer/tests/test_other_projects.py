import pytest

from resume_renderer.schemas.converter_registry import CONVERTER_SETS, get_converter

PROJECT = [{"title": "Orbit", "organization": "DevCom", "summary": "", "timeline": "2026", "bullets": ["Built it"]}]


@pytest.mark.parametrize("set_key", list(CONVERTER_SETS))
def test_other_projects_has_its_own_heading(set_key):
    out = get_converter(set_key, "other_projects")(PROJECT)
    assert "ther Projects" in out or "OTHER PROJECTS" in out
    key_out = get_converter(set_key, "key_projects")(PROJECT)
    assert "Other Projects" not in key_out and "OTHER PROJECTS" not in key_out
