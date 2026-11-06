"""Anonymised example snippets from senior resumes, ranked by word overlap.

Lightweight on purpose: no embedding model needed, so it works on any machine.
The heavy Chroma pipeline still feeds the generation prompt.
"""

import re

from .models import ReferenceSnippet

_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"(?:\+?\d[\d\s().-]{8,}\d)")
_URL = re.compile(r"(?:https?://|www\.)\S+|(?:github|linkedin)\.com/\S+", re.I)
_TOKEN = re.compile(r"[a-z0-9+#.]+")


def anonymise(text: str) -> str:
    """Remove contact details and links. Names are dropped by only keeping entry bodies."""
    text = _EMAIL.sub("", text)
    text = _URL.sub("", text)
    text = _PHONE.sub("", text)
    return re.sub(r"[ \t]+", " ", text).strip()


def tokens(text: str) -> list:
    return _TOKEN.findall(text.lower())


def snippets_from_resume_text(resume_text: str, section_keys=("key_projects", "professional_experience", "positions_of_responsibility")):
    """[(section_key, title, text)] ready to store, from one senior's resume text."""
    from .utils import chunk_section_content, split_resume_into_sections

    sections = split_resume_into_sections(resume_text)
    out = []
    for key in section_keys:
        for chunk in chunk_section_content(key, sections.get(key, "")):
            body = anonymise(chunk["content"])
            if len(body) >= 60:
                out.append((key, anonymise(chunk.get("entry_title", ""))[:200], body))
    return out


def find_examples(section_key: str, query: str, department: str = "", limit: int = 3, link=None) -> list:
    """The `limit` snippets most similar to what the student wrote, same section only."""
    pool = list(ReferenceSnippet.objects.filter(section_key=section_key))
    if not pool:
        return []
    # ponytail: shared-word count, damped by snippet length. Swap for embeddings if this ranks poorly.
    q = set(tokens(query))
    scores = []
    for s in pool:
        words = set(tokens(s.title + " " + s.text))
        scores.append(len(q & words) / (len(words) ** 0.5) if words else 0.0)
    ranked = sorted(
        zip(pool, scores),
        key=lambda p: (p[1] + (0.5 if department and p[0].department.lower() == department.lower() else 0)),
        reverse=True,
    )
    return [
        {
            "id": str(s.id),
            "title": s.title,
            "text": s.text,
            "department": s.department,
            "domain": s.domain,
            "season_year": s.season_year,
            "is_sample": s.is_sample,
            "source_url": link(s) if link and s.source_id else "",
        }
        for s, _ in ranked[:limit]
    ]
