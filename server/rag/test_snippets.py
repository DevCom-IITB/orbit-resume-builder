import pytest

from rag.models import ReferenceSnippet
from rag.snippets import anonymise, find_examples, snippets_from_resume_text


def test_anonymise_strips_contacts_and_links():
    text = "Built an app. Reach me at jane.doe@iitb.ac.in or +91 98765 43210, github.com/janedoe/app"
    out = anonymise(text)
    assert "@" not in out and "98765" not in out and "github" not in out
    assert out.startswith("Built an app.")


@pytest.mark.django_db
def test_most_similar_snippet_ranks_first_and_department_breaks_ties():
    ReferenceSnippet.objects.create(section_key="key_projects", title="Robot", text="PID controlled line follower robot on Arduino", department="ELECTRICAL")
    ReferenceSnippet.objects.create(section_key="key_projects", title="Web", text="React and Django web application for students", department="COMPUTER SCIENCE")
    ReferenceSnippet.objects.create(section_key="professional_experience", title="Intern", text="React dashboard for the sales team")
    out = find_examples("key_projects", "I built a react website with django")
    assert out[0]["title"] == "Web"
    assert all(o["title"] != "Intern" for o in out)  # other sections are never mixed in
    assert find_examples("courses", "anything") == []


@pytest.mark.django_db
def test_endpoint_returns_examples(client):
    from django.contrib.auth import get_user_model
    from django.core.management import call_command
    from rest_framework.test import APIClient

    call_command("seed_templates", verbosity=0)
    ReferenceSnippet.objects.create(section_key="key_projects", title="Chat app", text="Built a real time chat app in React", is_sample=True)
    api = APIClient()
    api.force_authenticate(user=get_user_model().objects.create_user(username="gina", password="x"))
    resume = api.post("/api/resumes/", {"title": "R", "template_key": "iitb-general", "visual_theme_key": "iitb-classic"}, format="json").json()
    section = next(s for s in resume["sections"] if s["section_type"]["key"] == "key_projects")
    base = f"/api/resumes/{resume['id']}/sections/{section['id']}/entries/"
    entry = api.post(base, {"raw_input": "chat app in react"}, format="json").json()
    out = api.get(f"{base}{entry['id']}/examples/").json()["results"]
    assert out[0]["title"] == "Chat app" and out[0]["is_sample"] is True
