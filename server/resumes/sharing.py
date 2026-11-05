"""Share links and reviewer comments.

The link token is the credential: anyone holding it can read the PDF and, if
the owner allowed it, leave comments. Owners can revoke or let it expire.
"""

import base64
import secrets
from datetime import timedelta

from django.core.cache import cache
from django.http import Http404
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from resume_renderer.services.renderer import assemble_resume_latex, compile_latex
from utils.token_dec import token_required

from .models import Resume, ReviewComment, ShareLink

MAX_COMMENTS_PER_RESUME = 200
PDF_CACHE_SECONDS = 120


def _link_json(link):
    return {
        "token": link.token,
        "allow_comments": link.allow_comments,
        "expires_at": link.expires_at.isoformat() if link.expires_at else None,
        "live": link.is_live(),
    }


def _comment_json(c):
    return {
        "id": str(c.id),
        "author_name": c.author_name,
        "section_key": c.section_key,
        "text": c.text,
        "resolved": c.resolved,
        "created_at": c.created_at.isoformat(),
    }


def _owned(request, resume_id):
    return Resume.objects.filter(id=resume_id, owner=request.user).first()


@method_decorator(csrf_exempt, name="dispatch")
class ShareManage(APIView):
    @token_required
    def get(self, request, resume_id):
        resume = _owned(request, resume_id)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        link = getattr(resume, "share_link", None)
        return Response(
            {
                "link": _link_json(link) if link else None,
                "comments": [_comment_json(c) for c in resume.comments.all()],
            }
        )

    @token_required
    def post(self, request, resume_id):
        """Create the link, or change its expiry / comment setting."""
        resume = _owned(request, resume_id)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        days = request.data.get("expires_in_days")
        if days is not None and (not isinstance(days, int) or not 1 <= days <= 365):
            return Response({"error": "expires_in_days must be 1-365 or null."}, status=status.HTTP_400_BAD_REQUEST)
        link = getattr(resume, "share_link", None)
        if link is None:
            link = ShareLink(resume=resume, token=secrets.token_urlsafe(24))
        link.allow_comments = bool(request.data.get("allow_comments", link.allow_comments))
        link.expires_at = timezone.now() + timedelta(days=days) if days else None
        link.save()
        return Response(_link_json(link), status=status.HTTP_200_OK)

    @token_required
    def delete(self, request, resume_id):
        resume = _owned(request, resume_id)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        ShareLink.objects.filter(resume=resume).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


@method_decorator(csrf_exempt, name="dispatch")
class CommentResolve(APIView):
    @token_required
    def patch(self, request, resume_id, comment_id):
        resume = _owned(request, resume_id)
        comment = resume.comments.filter(id=comment_id).first() if resume else None
        if not comment:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        comment.resolved = bool(request.data.get("resolved", True))
        comment.save(update_fields=["resolved"])
        return Response(_comment_json(comment))


def _live_link(token):
    link = ShareLink.objects.select_related("resume").filter(token=token).first()
    if link is None or not link.is_live():
        raise Http404
    return link


@method_decorator(csrf_exempt, name="dispatch")
class SharedView(APIView):
    """Public: the resume PDF and its comments, by link token."""

    authentication_classes: list = []
    permission_classes: list = []

    def get(self, request, token):
        link = _live_link(token)
        resume = link.resume
        key = f"shared-pdf:{resume.id}:{resume.updated_at.timestamp()}:{resume.latex_cache_valid}"
        pdf = cache.get(key)
        if pdf is None:
            try:
                pdf = compile_latex(assemble_resume_latex(resume))
            except Exception as exc:  # noqa: BLE001 - toolchain problems shouldn't 500 a viewer
                return Response({"error": f"Could not render this resume: {exc}"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
            cache.set(key, pdf, PDF_CACHE_SECONDS)
        return Response(
            {
                "title": resume.title,
                "pdf": base64.b64encode(pdf).decode("ascii"),
                "allow_comments": link.allow_comments,
                "comments": [_comment_json(c) for c in resume.comments.all()],
            }
        )


@method_decorator(csrf_exempt, name="dispatch")
class SharedComment(APIView):
    authentication_classes: list = []
    permission_classes: list = []

    def post(self, request, token):
        link = _live_link(token)
        if not link.allow_comments:
            return Response({"error": "Comments are turned off for this link."}, status=status.HTTP_403_FORBIDDEN)
        name = (request.data.get("name") or "").strip()[:80]
        text = (request.data.get("text") or "").strip()
        if not name or not text:
            return Response({"error": "Add your name and a comment."}, status=status.HTTP_400_BAD_REQUEST)
        if len(text) > 1000:
            return Response({"error": "Comments can be up to 1000 characters."}, status=status.HTTP_400_BAD_REQUEST)
        if link.resume.comments.count() >= MAX_COMMENTS_PER_RESUME:
            return Response({"error": "This resume has reached its comment limit."}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        comment = ReviewComment.objects.create(
            resume=link.resume,
            author_name=name,
            section_key=(request.data.get("section_key") or "")[:64],
            text=text,
        )
        return Response(_comment_json(comment), status=status.HTTP_201_CREATED)
