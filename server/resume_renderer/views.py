import base64
import json
import traceback
from urllib.parse import urlencode

import jsonschema
import requests
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from django.http import HttpResponse, JsonResponse
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.exceptions import ParseError
from rest_framework.response import Response
from rest_framework.views import APIView

from resume_renderer.JSONSchema.jsonschema import (
    get_schema,
    get_supported_section_types,
)
from resumes.models import GitHubAccount
from utils.token_dec import token_required

from .schemas.config import RenderConfig
from .schemas.converters.convert_courses import convert_courses
from .schemas.converters.convert_education import convert_education
from .schemas.converters.convert_experience import convert_experience
from .schemas.converters.convert_header import convert_header
from .schemas.converters.convert_key_project import convert_key_project
from .schemas.converters.convert_pors import convert_pors
from .schemas.converters.convert_scholastic_achievements import (
    convert_scholastic_achievements,
)
from .schemas.converters.convert_technical_skills import convert_technical_skills
from .serializers import LatexRenderSerializer, ResumeSectionRefineSerializer
from .services import renderer
from .services.github_services import get_authenticated_user
from .services.llm_client import LLMClient, LLMClientError
from .services.project_extraction import (
    ProjectExtractionError,
    ProjectExtractionService,
)
from .services.prompts import build_resume_prompt


@method_decorator(csrf_exempt, name="dispatch")
class LatexRenderView(APIView):
    """Render resume data into a PDF."""

    @token_required
    def post(self, request):
        try:
            data = request.data
        except ParseError:
            return Response(
                {"error": "Invalid JSON payload."}, status=status.HTTP_400_BAD_REQUEST
            )

        if not isinstance(data, dict):
            return Response(
                {"error": "JSON payload must be an object."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        header = data.get("header", {})
        if not header or "name" not in header:
            # Fall back to the signed-in user's identity. Field names must
            # match the header JSON schema, or convert_header renders blanks.
            user = request.user if hasattr(request, "user") and request.user else None
            username = user.username if user else "Student"
            first_name = user.first_name if user else ""
            last_name = user.last_name if user else ""
            email = user.email if user else f"{username}@iitb.ac.in"

            full_name = f"{first_name} {last_name}".strip() or username
            header = {
                "name": full_name,
                "roll_no": "",
                "department": "",
                "degree": "",
                "institution": "Indian Institute of Technology Bombay",
                "gender": "",
                "email": email,
                "phone": "",
            }

        education = data.get("education", [])
        experience = data.get("experience", [])
        key_projects = data.get("key_projects", [])
        pors = data.get("pors", [])
        scholastic_achievements = data.get("scholastic_achievements", [])
        courses = data.get("courses", [])
        technical_skills = data.get("technical_skills", [])
        config_data = data.get("config", {})

        serializer = LatexRenderSerializer(
            data={
                "header": header,
                "education": education,
                "experience": experience,
                "key_projects": key_projects,
                "pors": pors,
                "scholastic_achievements": scholastic_achievements,
                "courses": courses,
                "technical_skills": technical_skills,
                "config": config_data,
            }
        )
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        if not isinstance(config_data, dict):
            return Response(
                {"error": "config must be an object."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        config = RenderConfig(**config_data)

        try:
            header_latex = convert_header(header) if config.use_header else ""
            education_latex = convert_education(education)
            experience_latex = convert_experience(experience)
            key_projects_latex = convert_key_project(key_projects)
            pors_latex = convert_pors(pors)
            scholastic_latex = convert_scholastic_achievements(scholastic_achievements)
            courses_latex = convert_courses(courses)
            technical_latex = convert_technical_skills(technical_skills)
            latex = "\n".join(
                [
                    header_latex,
                    education_latex,
                    experience_latex,
                    key_projects_latex,
                    pors_latex,
                    scholastic_latex,
                    courses_latex,
                    technical_latex,
                ]
            )
            pdf_bytes = renderer.compile_latex(latex)
        except RuntimeError as e:
            return Response(
                {"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

        return JsonResponse(
            {
                "latex": latex,
                "pdf": base64.b64encode(pdf_bytes).decode("utf-8"),
            }
        )


@api_view(["POST"])
@token_required
def refine_resume_section(request, section_type):
    """
    Refine rough user input into resume-ready JSON using the LLM.

    URL:
        POST /api/resume-renderer/<section_type>/

    Example:
        POST /api/resume-renderer/professional_experience/

    Expected request body:
    {
        "user_input": "worked as frontend intern at Awaasdhan..."
    }

    Response:
    {
        "success": true,
        "section_type": "professional_experience",
        "data": [...]
    }
    """

    supported_sections = get_supported_section_types()

    if section_type not in supported_sections:
        return Response(
            {
                "success": False,
                "error": "Unsupported section type.",
                "section_type": section_type,
                "supported_section_types": supported_sections,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    serializer = ResumeSectionRefineSerializer(data=request.data)

    if not serializer.is_valid():
        return Response(
            {
                "success": False,
                "errors": serializer.errors,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    user_input = serializer.validated_data["user_input"]

    try:
        prompt = build_resume_prompt(section_type, user_input)

        llm_client = LLMClient()
        llm_output = llm_client.generate_json(prompt)

        schema = get_schema(section_type)
        jsonschema.validate(instance=llm_output, schema=schema)

        return Response(
            {
                "success": True,
                "section_type": section_type,
                "data": llm_output,
            },
            status=status.HTTP_200_OK,
        )

    except jsonschema.ValidationError as error:
        return Response(
            {
                "success": False,
                "error": "LLM output did not match the expected JSON schema.",
                "details": error.message,
            },
            status=status.HTTP_502_BAD_GATEWAY,
        )

    except LLMClientError as error:
        return Response(
            {
                "success": False,
                "error": "LLM generation failed.",
                "details": str(error),
            },
            status=status.HTTP_502_BAD_GATEWAY,
        )

    except Exception as error:
        return Response(
            {
                "success": False,
                "error": "Unexpected server error.",
                "details": str(error),
            },
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


# ---------------------------------------------------------------------------
# GitHub project import
# ---------------------------------------------------------------------------

GITHUB_STATE_SALT = "resume-builder.github.oauth.state"
GITHUB_STATE_MAX_AGE = 600  # seconds


def _github_configured() -> bool:
    return bool(settings.GITHUB_CLIENT_ID and settings.GITHUB_CLIENT_SECRET)


def _github_not_configured_response():
    return Response(
        {
            "success": False,
            "error": (
                "GitHub import is not configured on this server. "
                "Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET."
            ),
        },
        status=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


def _get_github_token(user) -> str | None:
    account = GitHubAccount.objects.filter(user=user).first()
    return account.access_token if account else None


def _github_popup_response(message: dict) -> HttpResponse:
    """Close the OAuth popup, handing the result back to the opener."""
    payload = json.dumps(message)
    return HttpResponse(
        f"""<!doctype html>
<html>
  <body>
    <script>
      try {{
        var payload = {payload};
        if (window.opener && !window.opener.closed) {{
          window.opener.postMessage(payload, '*');
        }}
        if (window.parent && window.parent !== window) {{
          window.parent.postMessage(payload, '*');
        }}
      }} finally {{
        document.body.innerText = {json.dumps(message.get("detail", "You may close this tab."))};
        setTimeout(function () {{ window.close(); }}, 400);
      }}
    </script>
  </body>
</html>""",
        content_type="text/html",
    )


@method_decorator(csrf_exempt, name="dispatch")
class GitHubConnectAPIView(APIView):
    """Return the GitHub OAuth authorization URL for the signed-in user.

    The `state` parameter carries a signed, expiring token that names the
    Django user. The callback arrives without any session cookie (it is a
    top-level navigation from github.com), so the signature is what lets the
    callback attach the access token to the right account.
    """

    @token_required
    def get(self, request):
        if not _github_configured():
            return _github_not_configured_response()

        redirect_to = request.query_params.get("redirect_to", "/")
        state = signing.dumps(
            {"user_id": request.user.id, "redirect_to": redirect_to},
            salt=GITHUB_STATE_SALT,
        )

        query = urlencode(
            {
                "client_id": settings.GITHUB_CLIENT_ID,
                "redirect_uri": settings.GITHUB_REDIRECT_URI,
                "scope": "repo read:user",
                "state": state,
            }
        )

        return Response(
            {"authorization_url": f"https://github.com/login/oauth/authorize?{query}"}
        )


@method_decorator(csrf_exempt, name="dispatch")
class GitHubCallbackAPIView(APIView):
    """Exchange the OAuth code for an access token and store it on the user."""

    authentication_classes = []
    permission_classes = []

    def get(self, request):
        if not _github_configured():
            return _github_popup_response(
                {"type": "GITHUB_AUTH_ERROR", "detail": "GitHub is not configured."}
            )

        code = request.query_params.get("code")
        state = request.query_params.get("state")

        if not code or not state:
            return _github_popup_response(
                {
                    "type": "GITHUB_AUTH_ERROR",
                    "detail": "Missing authorization code or state.",
                }
            )

        try:
            state_data = signing.loads(
                state, salt=GITHUB_STATE_SALT, max_age=GITHUB_STATE_MAX_AGE
            )
        except signing.BadSignature:
            return _github_popup_response(
                {
                    "type": "GITHUB_AUTH_ERROR",
                    "detail": "The authorization link expired. Please try again.",
                }
            )

        user = get_user_model().objects.filter(id=state_data.get("user_id")).first()
        if user is None:
            return _github_popup_response(
                {"type": "GITHUB_AUTH_ERROR", "detail": "Unknown user."}
            )

        try:
            response = requests.post(
                "https://github.com/login/oauth/access_token",
                headers={"Accept": "application/json"},
                data={
                    "client_id": settings.GITHUB_CLIENT_ID,
                    "client_secret": settings.GITHUB_CLIENT_SECRET,
                    "code": code,
                    "redirect_uri": settings.GITHUB_REDIRECT_URI,
                },
                timeout=15,
            )
            response.raise_for_status()
            token_payload = response.json()
        except requests.RequestException as error:
            return _github_popup_response(
                {
                    "type": "GITHUB_AUTH_ERROR",
                    "detail": f"Could not reach GitHub: {error}",
                }
            )

        token = token_payload.get("access_token")
        if not token:
            return _github_popup_response(
                {
                    "type": "GITHUB_AUTH_ERROR",
                    "detail": token_payload.get(
                        "error_description", "Failed to obtain an access token."
                    ),
                }
            )

        login_name = ""
        try:
            login_name = get_authenticated_user(token).get("login", "")
        except Exception:
            # A missing login is cosmetic — the token itself already works.
            pass

        GitHubAccount.objects.update_or_create(
            user=user,
            defaults={
                "access_token": token,
                "github_login": login_name,
                "scope": token_payload.get("scope", ""),
            },
        )

        return _github_popup_response(
            {
                "type": "GITHUB_AUTH_SUCCESS",
                "login": login_name,
                "detail": "GitHub connected. You may close this tab.",
            }
        )


@method_decorator(csrf_exempt, name="dispatch")
class GitHubStatusAPIView(APIView):
    """Whether the signed-in user has a GitHub account connected."""

    @token_required
    def get(self, request):
        account = GitHubAccount.objects.filter(user=request.user).first()
        return Response(
            {
                "connected": account is not None,
                "login": account.github_login if account else "",
                "configured": _github_configured(),
            }
        )

    @token_required
    def delete(self, request):
        GitHubAccount.objects.filter(user=request.user).delete()
        return Response({"connected": False, "login": ""})


@method_decorator(csrf_exempt, name="dispatch")
class GitHubRepositoriesAPIView(APIView):
    """List the connected account's repositories."""

    @token_required
    def get(self, request):
        token = _get_github_token(request.user)
        if token is None:
            return Response(
                {"success": False, "error": "GitHub account not connected."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        try:
            max_repos = int(request.query_params.get("max_repos", 30))
        except (TypeError, ValueError):
            max_repos = 30

        try:
            repositories = ProjectExtractionService().get_repositories(
                access_token=token, max_repos=max_repos
            )
        except ProjectExtractionError as error:
            return Response(
                {"success": False, "error": str(error)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception as error:
            traceback.print_exc()
            return Response(
                {"success": False, "error": str(error)},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response({"success": True, "data": repositories})


@method_decorator(csrf_exempt, name="dispatch")
class GitHubImportProjectsAPIView(APIView):
    """Extract resume-ready key projects from the selected repositories."""

    @token_required
    def post(self, request):
        token = _get_github_token(request.user)
        if token is None:
            return Response(
                {"success": False, "error": "GitHub account not connected."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        repositories = request.data.get("repositories") or []
        if not isinstance(repositories, list):
            return Response(
                {"success": False, "error": "repositories must be a list."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            projects = ProjectExtractionService().import_projects(
                access_token=token, repositories=repositories
            )
        except ProjectExtractionError as error:
            return Response(
                {"success": False, "error": str(error)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except LLMClientError as error:
            return Response(
                {"success": False, "error": f"LLM generation failed: {error}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        except Exception as error:
            traceback.print_exc()
            return Response(
                {"success": False, "error": str(error)},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response({"success": True, "data": projects})
