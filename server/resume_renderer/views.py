import json
from django.contrib.auth import get_user_model
from django.core import signing
from resumes.models import GitHubAccount
from .services.github_services import get_authenticated_user
import base64
import hmac
import secrets
import traceback

from django.http import HttpResponse

from django.http import JsonResponse
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import ParseError
from rest_framework.decorators import api_view

from .services.project_extraction import ProjectExtractionService, ProjectExtractionError
from .schemas.config import RenderConfig
from .schemas.converters.convert_education import convert_education
from .schemas.converters.convert_experience import convert_experience
from .schemas.converters.convert_header import convert_header
from .schemas.converters.convert_key_project import convert_key_project
from .schemas.converters.convert_pors import convert_pors
from .schemas.converters.convert_scholastic_achievements import (
    convert_scholastic_achievements,
)
from .schemas.converters.convert_courses import convert_courses
from .schemas.converters.convert_technical_skills import convert_technical_skills
from .serializers import LatexRenderSerializer
from .services import renderer
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from utils.token_dec import token_required

from resume_renderer.JSONSchema.jsonschema import (
    get_schema,
    get_supported_section_types,
)
from resume_renderer.serializers import ResumeSectionRefineSerializer
from resume_renderer.services.llm_client import LLMClient, LLMClientError
from resume_renderer.services.llm_rate_limiter import rate_limiter
from resume_renderer.services.prompts import build_resume_prompt
from resume_renderer.services.security import (
    check_user_restriction,
    detect_prompt_injection,
    get_client_ip,
    log_security_event,
    record_user_violation,
    validate_and_classify_llm_output,
)

import requests
from django.conf import settings

from urllib.parse import urlencode


def _unpack_llm_response(llm_output):
    """Return section content and grounded improvement guidance from the LLM response."""
    if isinstance(llm_output, dict) and set(llm_output) == {
        "generated_content",
        "improvement_suggestion",
        "example",
    }:
        suggestion = llm_output.get("improvement_suggestion")
        example = llm_output.get("example")
        suggestion_start = suggestion.strip().lower() if isinstance(suggestion, str) else ""
        if (
            not isinstance(suggestion, str)
            or not suggestion.strip()
            or "?" in suggestion
            or suggestion_start.startswith(("what ", "how ", "can ", "could ", "would ", "why ", "which "))
            or not isinstance(example, str)
            or not example.strip()
        ):
            return None
        return {
            "generated_content": llm_output["generated_content"],
            "improvement_suggestion": suggestion.strip(),
            "example": example.strip(),
        }

    # Keep compatibility with callers and stored test doubles using the old schema-only response.
    return {
        "generated_content": llm_output,
        "improvement_suggestion": "",
        "example": "",
    }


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
            user = request.user if hasattr(request, "user") and request.user else None
            username = user.username if user else "Student"
            first_name = user.first_name if user else ""
            last_name = user.last_name if user else ""
            email = user.email if user else f"{username}@iitb.ac.in"

            full_name = f"{first_name} {last_name}".strip() or username
            header = {
                "name": full_name,
                "edu": "B.Tech. in Computer Science & Engineering",
                "contact": {
                    "email": email,
                    "phone": "+91 99999 99999",
                    "linkedin": username.lower(),
                    "github": username.lower(),
                },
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
            # Converters only emit body fragments; pdflatex needs a full document.
            latex = renderer.TEMPLATE.replace("__CONTENT__", latex)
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
        "data": [...],
        "improvement_suggestion": "Mention measurable impact such as time saved or users served.",
        "example": "Reduced processing time by 40% for 1,000 records."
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
    ldap_id = getattr(request.user, "username", "anonymous")
    ip_address = get_client_ip(request)

    # 1. Check account restriction
    restriction = check_user_restriction(ldap_id)
    if restriction is not None:
        blocked_str = restriction.blocked_until.isoformat() if restriction.blocked_until else ""
        return Response(
            {
                "success": False,
                "error": "account_restricted",
                "message": "AI generation is temporarily restricted for this account.",
                "blocked_until": blocked_str,
            },
            status=status.HTTP_403_FORBIDDEN,
        )

    # 2. Check prompt injection signal
    if detect_prompt_injection(user_input):
        record_user_violation(
            ldap_id=ldap_id,
            event_type="PROMPT_INJECTION_SIGNAL",
            severity="high",
            section_type=section_type,
            endpoint=request.path,
            ip_address=ip_address,
            metadata={"input_snippet": user_input[:200]},
        )

    # 3. Rate limiting check & acquire
    rate_res = rate_limiter.check_and_acquire(ldap_id)
    if not rate_res.is_allowed:
        ev_type = (
            "LLM_DAILY_LIMIT_EXCEEDED"
            if rate_res.limit_type == "daily"
            else "LLM_RATE_LIMIT_EXCEEDED"
        )
        log_security_event(
            ldap_id=ldap_id,
            event_type=ev_type,
            severity="warning",
            section_type=section_type,
            endpoint=request.path,
            ip_address=ip_address,
            metadata={
                "limit_type": rate_res.limit_type,
                "retry_after": rate_res.retry_after,
                "current_count": rate_res.current_count,
            },
        )
        return Response(
            {
                "success": False,
                "error": "llm_rate_limit_exceeded",
                "limit_type": rate_res.limit_type,
                "message": rate_res.message,
                "retry_after": rate_res.retry_after,
                "reset_at": rate_res.reset_at.isoformat() if rate_res.reset_at else None,
            },
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    try:
        prompt = build_resume_prompt(section_type, user_input)

        llm_client = LLMClient()
        llm_output = llm_client.generate_json(prompt)
        response_data = _unpack_llm_response(llm_output)
        if response_data is None:
            return Response(
                {
                    "success": False,
                    "error": "invalid_llm_json",
                    "details": "LLM response must include a non-question improvement_suggestion and a concrete example.",
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )

        schema = get_schema(section_type)
        is_valid, is_empty, err_msg = validate_and_classify_llm_output(
            response_data["generated_content"], schema, section_type
        )

        if not is_valid:
            log_security_event(
                ldap_id=ldap_id,
                event_type="INVALID_LLM_JSON",
                severity="warning",
                section_type=section_type,
                endpoint=request.path,
                ip_address=ip_address,
                metadata={"error": err_msg},
            )
            return Response(
                {
                    "success": False,
                    "error": "invalid_llm_json",
                    "details": err_msg,
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )

        if is_empty:
            record_user_violation(
                ldap_id=ldap_id,
                event_type="OFF_TOPIC_INPUT",
                severity="info",
                section_type=section_type,
                endpoint=request.path,
                ip_address=ip_address,
                metadata={"input_snippet": user_input[:200]},
            )
            return Response(
                {
                    "success": False,
                    "error": "invalid_resume_content",
                    "message": "The input does not appear to contain content relevant to this resume section.",
                },
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        return Response(
            {
                "success": True,
                "section_type": section_type,
                "data": response_data["generated_content"],
                "improvement_suggestion": response_data["improvement_suggestion"],
                "example": response_data["example"],
            },
            status=status.HTTP_200_OK,
        )

    except LLMClientError as error:
        log_security_event(
            ldap_id=ldap_id,
            event_type="LLM_PROVIDER_ERROR",
            severity="warning",
            section_type=section_type,
            endpoint=request.path,
            ip_address=ip_address,
            metadata={"error": str(error)},
        )
        return Response(
            {
                "success": False,
                "error": "llm_provider_error",
                "message": "The AI service could not complete this request. Please try again later.",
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


GITHUB_STATE_SESSION_KEY = "github_oauth_state"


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
    payload = json.dumps(message).replace("<", r"\u003c")
    detail = json.dumps(message.get("detail", "You may close this tab.")).replace("<", r"\u003c")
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
        document.body.innerText = {detail};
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
                "scope": settings.GITHUB_OAUTH_SCOPE,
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
        except Exception:
            traceback.print_exc()
            return Response(
                {"success": False, "error": "GitHub request failed."},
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
        except LLMClientError:
            return Response(
                {"success": False, "error": "Project generation failed."},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        except Exception:
            traceback.print_exc()
            return Response(
                {"success": False, "error": "GitHub request failed."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response({"success": True, "data": projects})
