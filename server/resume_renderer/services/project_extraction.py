"""Turn a user's GitHub repositories into resume-ready key-project entries.

Two stages, exposed separately so the UI can show a repository picker before
paying for any LLM calls:

    get_repositories()  -> lightweight repo list for the picker
    import_projects()   -> README -> LLM -> validated key_projects JSON
"""

import logging
from typing import Any, Dict, List, Optional

from jsonschema import ValidationError, validate

from .github_services import (
    GitHubAPIError,
    get_authenticated_repos,
    get_authenticated_user,
    get_readme,
    get_repo_languages,
)
from .llm_client import LLMClient, LLMClientError

logger = logging.getLogger(__name__)

# Matches the "key_projects" shape the converters and the section schema expect.
KEY_PROJECT_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "required": ["title", "organization", "summary", "timeline", "bullets"],
    "additionalProperties": False,
    "properties": {
        "title": {"type": "string"},
        "organization": {"type": "string"},
        "summary": {"type": "string"},
        "timeline": {"type": "string"},
        "bullets": {"type": "array", "items": {"type": "string"}},
    },
}

ALLOWED_KEYS = set(KEY_PROJECT_SCHEMA["properties"])

# READMEs can be enormous; the tail is almost never the useful part.
README_CHAR_BUDGET = 6000


class ProjectExtractionError(Exception):
    """Raised when repositories cannot be fetched or nothing could be extracted."""


class ProjectExtractionService:
    def __init__(self, llm_client: Optional[LLMClient] = None):
        # The LLM client is constructed lazily: listing repositories must work
        # even when no LLM provider is configured.
        self._llm = llm_client

    @property
    def llm(self) -> LLMClient:
        if self._llm is None:
            self._llm = LLMClient()
        return self._llm

    # ---------- Stage 1: repository listing ----------

    def get_repositories(self, access_token: str, max_repos: int = 30) -> List[dict]:
        """Return a compact repo list for the picker UI."""
        try:
            repos = get_authenticated_repos(access_token, max_repos=max_repos)
        except GitHubAPIError as error:
            raise ProjectExtractionError(str(error)) from error
        except Exception as error:
            raise ProjectExtractionError(
                f"Failed to fetch repositories from GitHub: {error}"
            ) from error

        return [
            {
                "id": repo.get("id"),
                "name": repo.get("name", ""),
                "full_name": repo.get("full_name", ""),
                "owner": (repo.get("owner") or {}).get("login", ""),
                "description": repo.get("description") or "",
                "language": repo.get("language") or "",
                "stargazers_count": repo.get("stargazers_count", 0),
                "html_url": repo.get("html_url", ""),
                "updated_at": repo.get("updated_at", ""),
                "private": repo.get("private", False),
                "selected": False,
            }
            for repo in repos
        ]

    # ---------- Stage 2: extraction ----------

    def import_projects(
        self, access_token: str, repositories: List[dict]
    ) -> List[dict]:
        """Extract one key-project entry per selected repository.

        A repository that has no README, or whose LLM call fails, is skipped
        with a warning rather than failing the whole batch — a partial import
        is far more useful to the user than an error page.
        """
        if not repositories:
            raise ProjectExtractionError("No repositories were selected.")

        try:
            owner_login = get_authenticated_user(access_token).get("login", "")
        except GitHubAPIError as error:
            raise ProjectExtractionError(str(error)) from error

        projects: List[dict] = []
        skipped: List[str] = []

        for repo in repositories:
            name = (repo or {}).get("name")
            if not name:
                continue
            owner = repo.get("owner") or owner_login

            readme = get_readme(owner, name, access_token)
            if not readme:
                logger.warning("No README for %s/%s, skipping", owner, name)
                skipped.append(name)
                continue

            languages = repo.get("languages") or get_repo_languages(
                owner, name, access_token
            )

            try:
                project = self._extract_single_project(repo, readme, languages)
            except LLMClientError as error:
                logger.warning("LLM extraction failed for %s/%s: %s", owner, name, error)
                skipped.append(name)
                continue

            if project is None or not self._normalise(project):
                logger.warning("No usable project extracted from %s/%s", owner, name)
                skipped.append(name)
                continue

            project["source_repo"] = f"{owner}/{name}"
            projects.append(project)

        if not projects:
            raise ProjectExtractionError(
                "Could not extract a project from any of the selected repositories. "
                "Repositories need a README for the importer to work."
            )

        return projects

    # ---------- LLM extraction ----------

    def _extract_single_project(
        self, repo: dict, readme: str, languages: List[str]
    ) -> Optional[dict]:
        prompt = self._build_prompt(repo, readme, languages)
        result = self.llm.generate_json(prompt)

        # Models occasionally return a one-item list despite the instructions.
        if isinstance(result, list):
            result = result[0] if result else None
        if not isinstance(result, dict):
            return None
        return result

    @staticmethod
    def _build_prompt(repo: dict, readme: str, languages: List[str]) -> str:
        return f"""You are extracting resume-ready project details from a GitHub README.

Given the repository metadata and README content below, return a single JSON object
(not wrapped in an array) matching exactly this schema:

{{
  "title": "short project name",
  "organization": "company or club name if the README names one, else 'Personal Project'",
  "summary": "one sentence describing what the project does",
  "timeline": "date range if stated in the README, else an empty string",
  "bullets": ["resume-style bullet highlighting impact or tech", "..."]
}}

Rules:
- Return ONLY the JSON object. No markdown fences, no preamble, no explanation.
- bullets: 2-4 concise, achievement-oriented strings naming the tech stack, scale, or impact.
- Do not invent metrics, dates, or affiliations that the README does not support.
  Use an empty string or an empty array when the information is genuinely absent.

Repository: {repo.get("name", "")}
Description: {repo.get("description") or ""}
Primary language: {repo.get("language") or ""}
Languages: {", ".join(languages) if languages else ""}
Stars: {repo.get("stargazers_count", 0)}

README:
{readme[:README_CHAR_BUDGET]}
"""

    # ---------- Validation ----------

    @staticmethod
    def _normalise(project: dict) -> bool:
        """Coerce the LLM object into schema shape in place. False if unusable."""
        # Models add stray keys ("confidence", "tech_stack") even when told not
        # to; dropping them beats discarding an otherwise good project.
        for key in list(project.keys()):
            if key not in ALLOWED_KEYS:
                project.pop(key)

        for key in ALLOWED_KEYS:
            project.setdefault(key, [] if key == "bullets" else "")

        if isinstance(project.get("bullets"), str):
            project["bullets"] = [project["bullets"]]
        project["bullets"] = [str(b) for b in project.get("bullets") or [] if str(b).strip()]

        for key in ("title", "organization", "summary", "timeline"):
            project[key] = str(project.get(key) or "").strip()

        if not project["title"] or not project["bullets"]:
            return False

        try:
            validate(instance=project, schema=KEY_PROJECT_SCHEMA)
        except ValidationError as error:
            logger.warning("Validation error: %s", error.message)
            return False
        return True
