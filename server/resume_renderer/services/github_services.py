"""Thin wrapper over the GitHub REST API.

Only the calls the project-import feature needs: list the signed-in user's
repositories and fetch a repository README. Every call is scoped by the
user's own OAuth access token, so no server-wide credentials are involved.
"""

import base64

import requests

GITHUB_API = "https://api.github.com"
TIMEOUT = 15


class GitHubAPIError(Exception):
    """Raised when GitHub returns an error we cannot recover from."""


def _headers(access_token: str) -> dict:
    return {
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {access_token}",
        "X-GitHub-Api-Version": "2022-11-28",
    }


def get_authenticated_user(access_token: str) -> dict:
    """Return the profile of the user the access token belongs to."""
    resp = requests.get(
        f"{GITHUB_API}/user", headers=_headers(access_token), timeout=TIMEOUT
    )
    if resp.status_code != 200:
        raise GitHubAPIError(
            f"GitHub rejected the access token (HTTP {resp.status_code})."
        )
    return resp.json()


def get_authenticated_repos(access_token: str, max_repos: int = 30) -> list[dict]:
    """List the token owner's non-fork repositories, most recently updated first."""
    resp = requests.get(
        f"{GITHUB_API}/user/repos",
        params={
            "sort": "updated",
            "per_page": min(max(max_repos, 1), 100),
            "affiliation": "owner,collaborator",
        },
        headers=_headers(access_token),
        timeout=TIMEOUT,
    )
    if resp.status_code == 401:
        raise GitHubAPIError("GitHub access token is invalid or has been revoked.")
    if resp.status_code != 200:
        raise GitHubAPIError(f"Could not list repositories (HTTP {resp.status_code}).")

    return [repo for repo in resp.json() if not repo.get("fork")]


def get_readme(owner: str, repo_name: str, access_token: str) -> str | None:
    """Fetch and decode a repository README, or None when there isn't one."""
    resp = requests.get(
        f"{GITHUB_API}/repos/{owner}/{repo_name}/readme",
        headers=_headers(access_token),
        timeout=TIMEOUT,
    )
    
    if resp.status_code != 200:
        return None

    content = resp.json().get("content", "")
    try:
        return base64.b64decode(content).decode("utf-8", errors="ignore")
    except Exception:
        return None


def get_repo_languages(owner: str, repo_name: str, access_token: str) -> list[str]:
    """Languages used in a repository, most bytes first. Empty list on failure."""
    resp = requests.get(
        f"{GITHUB_API}/repos/{owner}/{repo_name}/languages",
        headers=_headers(access_token),
        timeout=TIMEOUT,
    )
    if resp.status_code != 200:
        return []
    data = resp.json()
    return sorted(data, key=data.get, reverse=True)
