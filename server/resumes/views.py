import base64

from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from resume_renderer.services.line_fitter import fit_bullets_in_content
from resume_renderer.services.llm_client import LLMClient, LLMClientError
from resume_renderer.services.llm_rate_limiter import rate_limiter
from resume_renderer.services.prompts import (
    build_followup_prompt,
    build_rewrite_prompt,
    clean_rewrite_variants,
    build_resume_import_prompt,
    build_resume_prompt,
    clean_followup_questions,
)
from resume_renderer.services.renderer import assemble_resume_latex, compile_latex
from resume_renderer.services.security import (
    check_user_restriction,
    detect_prompt_injection,
    get_client_ip,
    log_security_event,
    record_user_violation,
    validate_and_classify_llm_output,
)
from resume_renderer.views import _unpack_llm_response
from utils.token_dec import token_required

from . import jobs, versions as version_log
from .models import Resume, ResumeTemplate, Section, SectionEntry, TemplateSectionType, Version, VisualTheme
from .serializers import (
    ResumeCreateSerializer,
    ResumeDetailSerializer,
    ResumeListSerializer,
    ResumePatchSerializer,
    ResumeSnapshotSerializer,
    ResumeTemplateSerializer,
    ResumeTemplateSwitchSerializer,
    SectionEntrySerializer,
    SectionSerializer,
    VisualThemeSerializer,
)
from rag.retrieval.filtering import SectionKey


def _get_resume_or_404(resume_id, user):
    try:
        return Resume.objects.select_related("template", "visual_theme").get(
            id=resume_id, owner=user
        )
    except Resume.DoesNotExist:
        return None


def _get_section_or_404(resume, section_id):
    try:
        return resume.sections.select_related("section_type").get(id=section_id)
    except Section.DoesNotExist:
        return None


def _get_entry_or_404(section, entry_id):
    try:
        return section.entries.get(id=entry_id)
    except SectionEntry.DoesNotExist:
        return None


@method_decorator(csrf_exempt, name="dispatch")
class TemplateListView(APIView):
    @token_required
    def get(self, request):
        templates = ResumeTemplate.objects.filter(is_active=True).prefetch_related(
            "available_themes", "section_manifest__section_type"
        )
        return Response(ResumeTemplateSerializer(templates, many=True).data)


@method_decorator(csrf_exempt, name="dispatch")
class VisualThemeListView(APIView):
    @token_required
    def get(self, request):
        themes = list(VisualTheme.objects.all())
        family = request.GET.get("family")
        if family:
            # JSONField `__contains` isn't supported on SQLite, so filter in
            # Python (the theme table is tiny).
            themes = [t for t in themes if family in (t.compatible_families or [])]
        return Response(VisualThemeSerializer(themes, many=True).data)


@method_decorator(csrf_exempt, name="dispatch")
class ResumeListCreate(APIView):
    @token_required
    def get(self, request):
        resumes = Resume.objects.filter(owner=request.user).select_related(
            "template", "visual_theme"
        ).order_by("-is_pinned", "-updated_at")
        return Response({
            "count": resumes.count(),
            "results": ResumeListSerializer(resumes, many=True).data,
        })

    @token_required
    def post(self, request):
        serializer = ResumeCreateSerializer(data=request.data, context={"request": request})
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        import_content = serializer.validated_data.get("import_content", "").strip()

        if import_content:
            ldap_id = getattr(request.user, "username", "unknown")
            ip_address = get_client_ip(request)

            # 1. Check account restriction
            restriction = check_user_restriction(ldap_id)
            if restriction is not None:
                blocked_str = restriction.blocked_until.isoformat() if restriction.blocked_until else ""
                return Response(
                    {
                        "error": "account_restricted",
                        "message": "AI generation is temporarily restricted for this account.",
                        "blocked_until": blocked_str,
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )

            # 2. Check prompt injection
            if detect_prompt_injection(import_content):
                record_user_violation(
                    ldap_id=ldap_id,
                    event_type="PROMPT_INJECTION_SIGNAL",
                    severity="high",
                    endpoint=request.path,
                    ip_address=ip_address,
                    metadata={"input_snippet": import_content[:200]},
                )
                return Response(
                    {
                        "error": "invalid_resume_content",
                        "message": "The input was flagged by security filters. Please check your content.",
                    },
                    status=status.HTTP_422_UNPROCESSABLE_ENTITY,
                )

            # 3. Check rate limit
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
                    endpoint=request.path,
                    ip_address=ip_address,
                    metadata={
                        "limit_type": rate_res.limit_type,
                        "retry_after": rate_res.retry_after,
                        "current_count": rate_res.current_count,
                    },
                )
                print(
                    f"[LLM Rate Limit] User '{ldap_id}' rate limit exceeded ({rate_res.limit_type}): {rate_res.message}",
                    flush=True,
                )
                return Response(
                    {
                        "error": "llm_rate_limit_exceeded",
                        "limit_type": rate_res.limit_type,
                        "message": rate_res.message,
                        "retry_after": rate_res.retry_after,
                        "reset_at": rate_res.reset_at.isoformat() if rate_res.reset_at else None,
                    },
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )

            # 4. Generate structured JSON via LLM
            prompt = build_resume_import_prompt(import_content)
            try:
                llm = LLMClient()
                parsed_data = llm.generate_json(prompt)
                if not isinstance(parsed_data, dict):
                    parsed_data = {}
            except LLMClientError as exc:
                print(
                    f"[LLM Error] Resume import failed for user '{ldap_id}': {exc}",
                    flush=True,
                )
                log_security_event(
                    ldap_id=ldap_id,
                    event_type="LLM_PROVIDER_ERROR",
                    severity="warning",
                    endpoint=request.path,
                    ip_address=ip_address,
                    metadata={"error": str(exc)},
                )
                return Response(
                    {
                        "error": "llm_provider_error",
                        "message": f"Resume import failed: {str(exc)}",
                    },
                    status=status.HTTP_502_BAD_GATEWAY,
                )

            serializer.validated_data["_parsed_data"] = parsed_data

        resume = serializer.save()
        return Response(
            ResumeDetailSerializer(resume).data,
            status=status.HTTP_201_CREATED,
        )


@method_decorator(csrf_exempt, name="dispatch")
class ResumeDetail(APIView):
    @token_required
    def get(self, request, resume_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(ResumeDetailSerializer(resume).data)

    @token_required
    def patch(self, request, resume_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        serializer = ResumePatchSerializer(resume, data=request.data, partial=True)
        if serializer.is_valid():
            updated = serializer.save()
            # Pin toggles aren't content edits, so they don't get a version.
            if set(serializer.validated_data) - {"is_pinned"}:
                Version.objects.create(
                    resume=updated,
                    snapshot=ResumeSnapshotSerializer(updated).data,
                    created_by=request.user,
                )
            return Response(ResumeDetailSerializer(updated).data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    @token_required
    def delete(self, request, resume_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        resume.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


@method_decorator(csrf_exempt, name="dispatch")
class ResumeDuplicate(APIView):
    @token_required
    def post(self, request, resume_id):
        source = _get_resume_or_404(resume_id, request.user)
        if not source:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        new_resume = Resume.objects.create(
            owner=request.user,
            title=f"{source.title} (Copy)",
            template=source.template,
            visual_theme=source.visual_theme,
            pages=source.pages,
            config_override=source.config_override,
            is_pinned=False,
        )
        for section in source.sections.select_related("section_type").all():
            new_section = Section.objects.create(
                resume=new_resume,
                section_type=section.section_type,
                order=section.order,
                is_visible=section.is_visible,
            )
            for entry in section.entries.all():
                SectionEntry.objects.create(
                    section=new_section,
                    order=entry.order,
                    raw_input=entry.raw_input,
                    content=entry.content,
                    generation_status=entry.generation_status,
                )

        return Response(
            ResumeDetailSerializer(new_resume).data,
            status=status.HTTP_201_CREATED,
        )


@method_decorator(csrf_exempt, name="dispatch")
class RenderResumeView(APIView):
    @token_required
    def post(self, request, resume_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        try:
            latex = assemble_resume_latex(resume)
            pdf_bytes = compile_latex(latex)
            pdf_b64 = base64.b64encode(pdf_bytes).decode("utf-8")
            return Response({"pdf": pdf_b64, "latex": latex})
        except ValueError as exc:
            ldap_id = getattr(request.user, "username", "unknown")
            ip_address = get_client_ip(request)
            record_user_violation(
                ldap_id=ldap_id,
                event_type="RENDERING_SECURITY_VIOLATION",
                severity="high",
                resume_id=str(resume.id),
                endpoint=request.path,
                ip_address=ip_address,
                metadata={"error": str(exc)},
            )
            return Response(
                {"error": f"Rendering security violation: {str(exc)}"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception as exc:
            return Response({"error": f"Resume compilation failed: {str(exc)}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


def _rollback_style(resume, pre_style: dict) -> None:
    """Revert resume.config_override["style"] to pre_style after a compile failure."""
    from django.db import transaction

    with transaction.atomic():
        locked = Resume.objects.select_for_update().get(pk=resume.pk)
        config = {**(locked.config_override or {}), "style": pre_style}
        locked.config_override = config
        locked.latex_cache_valid = False
        locked.save(update_fields=["config_override", "latex_cache_valid", "updated_at"])

    resume.config_override = locked.config_override
    resume.latex_cache_valid = False


@method_decorator(csrf_exempt, name="dispatch")
class ResumeStyleView(APIView):
    @token_required
    def get(self, request, resume_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        from resume_renderer.services.styling import get_style_options, resolve_style

        return Response({
            "style": resolve_style(resume),
            "options": get_style_options(resume.template),
        })

    @token_required
    def patch(self, request, resume_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        from rest_framework import serializers as drf_serializers
        from resume_renderer.services.styling import (
            apply_style,
            resolve_style,
            validate_style_patch,
        )

        try:
            patch = validate_style_patch(dict(request.data), resume.template)
        except drf_serializers.ValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)

        pre_style = resolve_style(resume)
        changed = apply_style(resume, patch)

        if not changed:
            return Response({
                "changed": False,
                "style": resolve_style(resume),
            })

        # Re-assemble and compile with the new style
        try:
            latex = assemble_resume_latex(resume)
            pdf_bytes = compile_latex(latex)
        except Exception as exc:
            _rollback_style(resume, pre_style)
            log_excerpt = str(exc)[-2000:]
            return Response(
                {
                    "error": (
                        "LaTeX compilation failed after style change. "
                        "The style has been rolled back to its previous value.\n"
                        f"{log_excerpt}"
                    )
                },
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        pdf_b64 = base64.b64encode(pdf_bytes).decode("utf-8")
        response_data = {
            "changed": True,
            "style": resolve_style(resume),
            "pdf": pdf_b64,
            "latex": latex,
        }

        # Optionally include page count via pymupdf
        try:
            import fitz  # pymupdf
            doc = fitz.open(stream=pdf_bytes, filetype="pdf")
            response_data["page_count"] = doc.page_count
            response_data["pages"] = doc.page_count
        except Exception:
            pass  # skip silently if unavailable or parse error

        return Response(response_data)


@method_decorator(csrf_exempt, name="dispatch")
class ResumeTemplateSwitchView(APIView):
    @token_required
    def post(self, request, resume_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        serializer = ResumeTemplateSwitchSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        template_key = serializer.validated_data["template_key"]
        theme_key = serializer.validated_data.get("theme_key")
        dry_run = serializer.validated_data.get("dry_run", False)

        template = ResumeTemplate.objects.filter(key=template_key, is_active=True).first()
        if not template:
            return Response(
                {"error": f"Template '{template_key}' does not exist or is inactive."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if theme_key:
            theme = VisualTheme.objects.filter(key=theme_key).first()
            if not theme:
                return Response(
                    {"error": f"Theme '{theme_key}' does not exist."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            theme = template.available_themes.first()
            if not theme:
                return Response(
                    {"error": f"Template '{template.key}' has no available themes."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if not template.available_themes.filter(pk=theme.pk).exists():
            return Response(
                {"error": f"Theme '{theme.key}' is not available for template '{template.key}'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if template.family not in (theme.compatible_families or []):
            return Response(
                {"error": f"Theme '{theme.key}' is not compatible with template family '{template.family}'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from resume_renderer.schemas.converter_registry import get_converter

        manifest_tsts = template.section_manifest.select_related("section_type").all()
        for tst in manifest_tsts:
            try:
                get_converter(theme.converter_set_key, tst.section_type.key)
            except KeyError:
                return Response(
                    {"error": f"Theme '{theme.key}' lacks a converter for section '{tst.section_type.key}'."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        from .services.template_switch import apply_switch, plan_switch, section_has_content

        plan = plan_switch(resume, template, theme)

        if plan.is_noop:
            if dry_run:
                return Response({
                    "dry_run": True,
                    "plan": {
                        "will_hide": [],
                        "will_add_empty": [],
                        "will_restore": [],
                        "style_reset": [],
                        "unchanged": [s.section_type.key for s in resume.sections.all()],
                    },
                })
            from resume_renderer.services.styling import get_style_options, resolve_style

            return Response({
                "changed": False,
                "template": {"key": template.key, "display_name": template.display_name},
                "theme_key": theme.key,
                "sections": [
                    {
                        "key": s.section_type.key,
                        "display_name": s.section_type.display_name,
                        "order": s.order,
                        "is_visible": s.is_visible,
                        "has_data": section_has_content(s),
                    }
                    for s in resume.sections.select_related("section_type").prefetch_related("entries").order_by("order")
                ],
                "style": resolve_style(resume),
                "options": get_style_options(template),
                "warnings": [],
            })

        if dry_run:
            return Response({
                "dry_run": True,
                "plan": {
                    "will_hide": plan.will_hide,
                    "will_add_empty": plan.will_add_empty,
                    "will_restore": plan.will_restore,
                    "style_reset": plan.style_reset,
                    "unchanged": plan.unchanged,
                },
            })

        try:
            result = apply_switch(resume, plan)
            return Response(result, status=status.HTTP_200_OK)
        except Exception as exc:
            resume.refresh_from_db()
            log_excerpt = str(exc)[-2000:]
            return Response(
                {
                    "error": (
                        "LaTeX compilation failed after template switch. "
                        "The switch has been rolled back to its previous state.\n"
                        f"{log_excerpt}"
                    )
                },
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )


@method_decorator(csrf_exempt, name="dispatch")
class SectionListCreate(APIView):
    @token_required
    def get(self, request, resume_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        sections = resume.sections.select_related("section_type").prefetch_related("entries")
        return Response(SectionSerializer(sections, many=True).data)

    @token_required
    def post(self, request, resume_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        section_type_key = request.data.get("section_type_key")
        if not section_type_key:
            return Response(
                {"error": "section_type_key is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Validate this section type exists in the template's manifest
        tst = TemplateSectionType.objects.filter(
            template=resume.template, section_type__key=section_type_key
        ).select_related("section_type").first()

        if not tst:
            return Response(
                {"error": f"Section type '{section_type_key}' is not available for this template."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Enforce unique_together — section type already on this resume
        if resume.sections.filter(section_type=tst.section_type).exists():
            return Response(
                {"error": f"Section '{section_type_key}' already exists on this resume."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        max_order = resume.sections.order_by("-order").values_list("order", flat=True).first()
        new_order = (max_order or 0) + 1

        section = Section.objects.create(
            resume=resume,
            section_type=tst.section_type,
            order=new_order,
            is_visible=True,
        )
        # Create empty entry for singleton sections
        if not tst.section_type.allow_multiple_entries:
            SectionEntry.objects.create(
                section=section, order=0, raw_input="", content=None, generation_status="pending"
            )

        return Response(SectionSerializer(section).data, status=status.HTTP_201_CREATED)


@method_decorator(csrf_exempt, name="dispatch")
class SectionDetail(APIView):
    @token_required
    def patch(self, request, resume_id, section_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        section = _get_section_or_404(resume, section_id)
        if not section:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        if "order" in request.data:
            section.order = int(request.data["order"])
        if "is_visible" in request.data:
            section.is_visible = bool(request.data["is_visible"])
        if "order" in request.data or "is_visible" in request.data:
            # Both change the rendered document, so drop the cached LaTeX.
            resume.latex_cache_valid = False
            resume.save(update_fields=["latex_cache_valid"])
        section.save()
        return Response(SectionSerializer(section).data)

    @token_required
    def delete(self, request, resume_id, section_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        section = _get_section_or_404(resume, section_id)
        if not section:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        tst = TemplateSectionType.objects.filter(
            template=resume.template, section_type=section.section_type
        ).first()
        if tst and tst.is_required:
            return Response(
                {"error": f"Section '{section.section_type.key}' is required and cannot be removed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        section.delete()
        resume.latex_cache_valid = False
        resume.save(update_fields=["latex_cache_valid"])
        return Response(status=status.HTTP_204_NO_CONTENT)


@method_decorator(csrf_exempt, name="dispatch")
class EntryListCreate(APIView):
    @token_required
    def post(self, request, resume_id, section_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        section = _get_section_or_404(resume, section_id)
        if not section:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        if not section.section_type.allow_multiple_entries:
            return Response(
                {"error": "This section only supports a single entry."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        version_log.snapshot(resume, request.user)
        max_order = section.entries.order_by("-order").values_list("order", flat=True).first()
        new_order = (max_order or -1) + 1
        # Ready-made content (e.g. from structured fields) skips the LLM.
        content = request.data.get("content")

        entry = SectionEntry.objects.create(
            section=section,
            order=new_order,
            raw_input=request.data.get("raw_input", ""),
            content=content,
            generation_status="done" if content else "pending",
        )
        if content:
            resume.latex_cache_valid = False
            resume.save(update_fields=["latex_cache_valid"])
        return Response(SectionEntrySerializer(entry).data, status=status.HTTP_201_CREATED)


@method_decorator(csrf_exempt, name="dispatch")
class EntryDetail(APIView):
    @token_required
    def patch(self, request, resume_id, section_id, entry_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        section = _get_section_or_404(resume, section_id)
        if not section:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        entry = _get_entry_or_404(section, entry_id)
        if not entry:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        if "content" in request.data or "order" in request.data:
            version_log.snapshot(resume, request.user)
        if "raw_input" in request.data:
            entry.raw_input = request.data["raw_input"]
        if "content" in request.data:
            entry.content = request.data["content"]
            # Hand-written content is as final as generated content.
            entry.generation_status = "done" if entry.content else "pending"
        if "order" in request.data:
            entry.order = int(request.data["order"])
        if "content" in request.data or "order" in request.data:
            # Both change the rendered document, so drop the cached LaTeX.
            resume.latex_cache_valid = False
            resume.save(update_fields=["latex_cache_valid"])

        entry.save()
        return Response(SectionEntrySerializer(entry).data)

    @token_required
    def delete(self, request, resume_id, section_id, entry_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        section = _get_section_or_404(resume, section_id)
        if not section:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        entry = _get_entry_or_404(section, entry_id)
        if not entry:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        # Block deletion of singleton section's only entry
        if not section.section_type.allow_multiple_entries:
            return Response(
                {"error": "Cannot delete the entry of a singleton section."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        version_log.snapshot(resume, request.user)
        entry.delete()
        resume.latex_cache_valid = False
        resume.save(update_fields=["latex_cache_valid"])
        return Response(status=status.HTTP_204_NO_CONTENT)


@method_decorator(csrf_exempt, name="dispatch")
class GenerateEntryView(APIView):
    @token_required
    def post(self, request, resume_id, section_id, entry_id):
        """Generate now, or with ?async=1 start a background job and return its id (202)."""
        if request.query_params.get("async") != "1":
            return self._generate(request, resume_id, section_id, entry_id)
        resume = _get_resume_or_404(resume_id, request.user)
        section = _get_section_or_404(resume, section_id) if resume else None
        if not (section and _get_entry_or_404(section, entry_id)):
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        job = jobs.submit(request.user, "generate", lambda: self._generate(request, resume_id, section_id, entry_id))
        return Response(jobs.as_json(job), status=status.HTTP_202_ACCEPTED)

    def _generate(self, request, resume_id, section_id, entry_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        section = _get_section_or_404(resume, section_id)
        if not section:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        entry = _get_entry_or_404(section, entry_id)
        if not entry:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        stdef = section.section_type
        ldap_id = getattr(request.user, "username", "anonymous")
        ip_address = get_client_ip(request)

        # 1. Check account restriction in MySQL/Django
        restriction = check_user_restriction(ldap_id)
        if restriction is not None:
            blocked_str = restriction.blocked_until.isoformat() if restriction.blocked_until else ""
            return Response(
                {
                    "error": "account_restricted",
                    "message": "AI generation is temporarily restricted for this account.",
                    "blocked_until": blocked_str,
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        # 2. Validate basic input constraints
        if not entry.raw_input or not entry.raw_input.strip():
            return Response(
                {"error": "raw_input is empty — provide input before generating."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # 3. Check for prompt injection signal in untrusted user input
        if detect_prompt_injection(entry.raw_input):
            record_user_violation(
                ldap_id=ldap_id,
                event_type="PROMPT_INJECTION_SIGNAL",
                severity="high",
                resume_id=str(resume.id),
                section_type=stdef.key,
                endpoint=request.path,
                ip_address=ip_address,
                metadata={"input_snippet": entry.raw_input[:200]},
            )

        # 4. Check & acquire quota from Redis rate limiter (atomic Lua script)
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
                resume_id=str(resume.id),
                section_type=stdef.key,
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
                    "error": "llm_rate_limit_exceeded",
                    "limit_type": rate_res.limit_type,
                    "message": rate_res.message,
                    "retry_after": rate_res.retry_after,
                    "reset_at": rate_res.reset_at.isoformat() if rate_res.reset_at else None,
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        version_log.snapshot(resume, request.user)

        # Mark as generating
        entry.generation_status = "generating"
        entry.save(update_fields=["generation_status"])

        try:
            # Only these section types have a senior-resume retrieval repository.
            RETRIEVAL_SECTION_KEYS = {s.value for s in SectionKey}

            retrieved_context = None
            if stdef.key in RETRIEVAL_SECTION_KEYS:
                try:
                    from rag.chroma_client import get_resume_collection
                    from rag.retrieval.main_pipeline import run_retrieval_pipeline

                    collection = get_resume_collection()
                    rag_result = run_retrieval_pipeline(
                        query=entry.raw_input,
                        section_key=stdef.key,
                        chroma_collection=collection,
                        top_n=20,
                        top_m=3,
                    )
                    retrieved_context = rag_result.get("retrieved_context")
                    if retrieved_context:
                        print("\n==================== [RAG RETRIEVAL PIPELINE] ====================")
                        print(f"Query/Input: {repr(entry.raw_input[:100])}...")
                        print(f"Retrieved {len(retrieved_context)} context chunks for LLM Generation:")
                        for idx, ctx in enumerate(retrieved_context):
                            print(f"  * Chunk #{idx+1} | Score: {ctx.get('score')} | Section: {ctx.get('section_key')} | Title: {ctx.get('entry_title')}")
                            print(f"    Content: {repr(ctx.get('chunk')[:150])}...")
                        print("==================================================================\n")
                except Exception as rag_exc:
                    # Don't crash generation if retrieval fails — proceed without context.
                    print(f"[WARN] RAG retrieval failed: {rag_exc}")
                    retrieved_context = None

            prompt = build_resume_prompt(
                section_type=stdef.key,
                user_input=entry.raw_input,
                current_content=entry.content,
                stdef=stdef,
                retrieved_context=retrieved_context,
            )
            entry.last_sent_prompt = prompt
            entry.save(update_fields=["last_sent_prompt"])

            llm = LLMClient()
            raw_output = llm.generate_json(prompt)
            response_data = _unpack_llm_response(raw_output)
            if response_data is None:
                entry.generation_status = "failed"
                entry.save(update_fields=["generation_status"])
                return Response(
                    {
                        "error": "invalid_llm_json",
                        "message": "LLM response must include a non-question improvement_suggestion and a concrete example.",
                    },
                    status=status.HTTP_502_BAD_GATEWAY,
                )

            # 5. Validate output against expected JSON schema and classify content
            generated_content = response_data["generated_content"]
            # Models sometimes return one entry as a bare object, not a one-item list.
            if (stdef.json_schema or {}).get("type") == "array" and isinstance(
                generated_content, dict
            ):
                generated_content = [generated_content]
            is_valid, is_empty, err_msg = validate_and_classify_llm_output(
                generated_content, stdef.json_schema, stdef.key
            )

            if not is_valid:
                log_security_event(
                    ldap_id=ldap_id,
                    event_type="INVALID_LLM_JSON",
                    severity="warning",
                    resume_id=str(resume.id),
                    section_type=stdef.key,
                    endpoint=request.path,
                    ip_address=ip_address,
                    metadata={"error": err_msg, "raw_snippet": str(raw_output)[:300]},
                )
                entry.generation_status = "failed"
                entry.save(update_fields=["generation_status"])
                return Response(
                    {
                        "error": "invalid_llm_json",
                        "message": f"LLM output failed schema validation: {err_msg}",
                    },
                    status=status.HTTP_502_BAD_GATEWAY,
                )

            # 6. Handle valid empty JSON as off-topic input
            if is_empty:
                record_user_violation(
                    ldap_id=ldap_id,
                    event_type="OFF_TOPIC_INPUT",
                    severity="info",
                    resume_id=str(resume.id),
                    section_type=stdef.key,
                    endpoint=request.path,
                    ip_address=ip_address,
                    metadata={"input_snippet": entry.raw_input[:200]},
                )
                entry.generation_status = "failed"
                entry.save(update_fields=["generation_status"])
                return Response(
                    {
                        "error": "invalid_resume_content",
                        "message": "The input does not appear to contain content relevant to this resume section.",
                    },
                    status=status.HTTP_422_UNPROCESSABLE_ENTITY,
                )

            # Measure bullet widths and repair out-of-band ones (1 LLM retry).
            generated_content = fit_bullets_in_content(generated_content, stdef.key, llm)

            entry.content = generated_content
            entry.improvement_suggestion = response_data["improvement_suggestion"]
            entry.improvement_example = response_data["example"]
            entry.generation_status = "done"
            entry.save(
                update_fields=[
                    "content",
                    "improvement_suggestion",
                    "improvement_example",
                    "generation_status",
                    "updated_at",
                ]
            )

            resume.latex_cache_valid = False
            resume.save(update_fields=["latex_cache_valid"])

            response = SectionEntrySerializer(entry).data
            response.update(
                {
                    "generated_content": generated_content,
                    "improvement_suggestion": response_data["improvement_suggestion"],
                    "example": response_data["example"],
                }
            )
            return Response(response)

        except LLMClientError as exc:
            log_security_event(
                ldap_id=ldap_id,
                event_type="LLM_PROVIDER_ERROR",
                severity="warning",
                resume_id=str(resume.id),
                section_type=stdef.key,
                endpoint=request.path,
                ip_address=ip_address,
                metadata={"error": str(exc)},
            )
            entry.generation_status = "failed"
            entry.save(update_fields=["generation_status"])
            return Response(
                {
                    "error": "llm_provider_error",
                    "message": "The AI service could not complete this request. Please try again later.",
                    "details": str(exc),
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )
        except Exception as exc:
            entry.generation_status = "failed"
            entry.save(update_fields=["generation_status"])
            return Response(
                {"error": "internal_error", "message": str(exc)},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def extract_resume_text(name: str, data: bytes) -> str:
    """Plain text from an uploaded PDF, DOCX or text file."""
    import io
    import re
    import zipfile

    lower = name.lower()
    if lower.endswith(".pdf"):
        import pymupdf

        with pymupdf.open(stream=data, filetype="pdf") as doc:
            return "\n".join(page.get_text() for page in doc).strip()
    if lower.endswith(".docx"):
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            xml = z.read("word/document.xml").decode("utf-8", errors="ignore")
        xml = re.sub(r"</w:p>", "\n", xml)
        return re.sub(r"<[^>]+>", "", xml).strip()
    if lower.endswith((".txt", ".tex", ".md")):
        return data.decode("utf-8", errors="ignore").strip()
    raise ValueError("Upload a PDF, DOCX, or text file.")


@method_decorator(csrf_exempt, name="dispatch")
class ExtractResumeTextView(APIView):
    """Turn an uploaded resume file into text for the import flow. No LLM call."""

    @token_required
    def post(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            return Response({"error": "No file uploaded."}, status=status.HTTP_400_BAD_REQUEST)
        if upload.size > MAX_UPLOAD_BYTES:
            return Response({"error": "File is larger than 5 MB."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            text = extract_resume_text(upload.name, upload.read())
        except Exception as exc:  # noqa: BLE001 - corrupt files raise assorted errors
            return Response(
                {"error": f"Could not read that file: {exc}"}, status=status.HTTP_400_BAD_REQUEST
            )
        if len(text) < 30:
            return Response(
                {"error": "That file has no readable text (is it a scan?)."},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        return Response({"text": text[:20000]})


@method_decorator(csrf_exempt, name="dispatch")
class FollowupQuestionsView(APIView):
    """Up to 3 questions about missing facts, asked before generating an entry.

    Never blocks writing: any failure returns an empty list so the student can
    generate straight away.
    """

    @token_required
    def post(self, request, resume_id, section_id, entry_id):
        resume = _get_resume_or_404(resume_id, request.user)
        section = _get_section_or_404(resume, section_id) if resume else None
        entry = _get_entry_or_404(section, entry_id) if section else None
        if not entry:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        text = (request.data.get("raw_input") or entry.raw_input or "").strip()
        if len(text) < 10 or len(text) > 1500 or detect_prompt_injection(text):
            return Response({"questions": []})

        ldap_id = getattr(request.user, "username", "unknown")
        if check_user_restriction(ldap_id) is not None:
            return Response({"questions": []})
        rate_res = rate_limiter.check_and_acquire(ldap_id)
        if not rate_res.is_allowed:
            return Response({"questions": []})

        try:
            raw = LLMClient().generate_json(build_followup_prompt(section.section_type.key, text))
        except LLMClientError:
            return Response({"questions": []})
        return Response({"questions": clean_followup_questions(raw)})


@method_decorator(csrf_exempt, name="dispatch")
class RewriteBulletView(APIView):
    """Three alternative wordings of one bullet. Counts against the AI quota."""

    @token_required
    def post(self, request, resume_id, section_id, entry_id):
        resume = _get_resume_or_404(resume_id, request.user)
        section = _get_section_or_404(resume, section_id) if resume else None
        entry = _get_entry_or_404(section, entry_id) if section else None
        if not entry:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)

        bullet = (request.data.get("bullet") or "").strip()
        if not bullet or len(bullet) > 500:
            return Response({"error": "Send one bullet of up to 500 characters."}, status=status.HTTP_400_BAD_REQUEST)
        if detect_prompt_injection(bullet):
            return Response({"error": "invalid_resume_content"}, status=status.HTTP_422_UNPROCESSABLE_ENTITY)

        ldap_id = getattr(request.user, "username", "unknown")
        if check_user_restriction(ldap_id) is not None:
            return Response({"error": "account_restricted"}, status=status.HTTP_403_FORBIDDEN)
        rate_res = rate_limiter.check_and_acquire(ldap_id)
        if not rate_res.is_allowed:
            return Response(
                {
                    "error": "llm_rate_limit_exceeded",
                    "limit_type": rate_res.limit_type,
                    "message": rate_res.message,
                    "retry_after": rate_res.retry_after,
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        notes = (entry.raw_input or "")[:1500]
        try:
            raw = LLMClient().generate_json(build_rewrite_prompt(bullet, notes))
        except LLMClientError as exc:
            return Response({"error": "llm_provider_error", "message": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
        return Response({"variants": clean_rewrite_variants(raw, f"{bullet}\n{notes}")})


class AiUsageView(APIView):
    """How much AI the signed-in student has left in the current windows."""

    @token_required
    def get(self, request):
        usage = rate_limiter.get_usage(getattr(request.user, "username", "unknown"))
        return Response(
            {
                "short": {
                    "left": max(0, usage["limit_30m"] - usage["count_30m"]),
                    "limit": usage["limit_30m"],
                    "resets_in": usage["ttl_30m"],
                },
                "daily": {
                    "left": max(0, usage["limit_daily"] - usage["count_daily"]),
                    "limit": usage["limit_daily"],
                    "resets_in": usage["ttl_daily"],
                },
            }
        )


@method_decorator(csrf_exempt, name="dispatch")
class VersionList(APIView):
    @token_required
    def get(self, request, resume_id):
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        version_log.prune(resume)
        items = resume.versions.order_by("-created_at")[:40]
        return Response({"results": [version_log.summarize(v) for v in items]})

    @token_required
    def post(self, request, resume_id):
        """Save a named checkpoint right now."""
        resume = _get_resume_or_404(resume_id, request.user)
        if not resume:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        v = version_log.snapshot(resume, request.user, force=True)
        return Response(version_log.summarize(v), status=status.HTTP_201_CREATED)


@method_decorator(csrf_exempt, name="dispatch")
class VersionRestore(APIView):
    @token_required
    def post(self, request, resume_id, version_id):
        resume = _get_resume_or_404(resume_id, request.user)
        version = resume.versions.filter(id=version_id).first() if resume else None
        if not version:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        version_log.restore(resume, version, request.user)
        resume.refresh_from_db()
        return Response(ResumeDetailSerializer(resume).data)


def _source_link(request):
    """Builds a short-lived signed link to the senior's original resume PDF."""
    from django.core import signing
    from django.urls import reverse

    def link(snippet):
        sig = signing.dumps(str(snippet.source_id), salt="reference-resume")
        return request.build_absolute_uri(reverse("reference-resume-file")) + f"?sig={sig}"

    return link


class ExamplesView(APIView):
    """Anonymised snippets from seniors' resumes that resemble what the student wrote."""

    @token_required
    def get(self, request, resume_id, section_id, entry_id):
        from rag.snippets import find_examples

        resume = _get_resume_or_404(resume_id, request.user)
        section = _get_section_or_404(resume, section_id) if resume else None
        entry = _get_entry_or_404(section, entry_id) if section else None
        if not entry:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        query = request.query_params.get("q") or entry.raw_input or ""
        department = (request.query_params.get("department") or "")[:128]
        key = "key_projects" if section.section_type.key == "other_projects" else section.section_type.key
        return Response({"results": find_examples(key, query[:1500], department, link=_source_link(request))})


class SectionExamplesView(APIView):
    """Same as ExamplesView, but by section key, so the wizard can ask before an entry is saved."""

    @token_required
    def get(self, request):
        from rag.snippets import find_examples

        key = (request.query_params.get("section") or "")[:64]
        if key == "other_projects":
            key = "key_projects"
        query = (request.query_params.get("q") or "")[:1500]
        department = (request.query_params.get("department") or "")[:128]
        return Response({"results": find_examples(key, query, department, link=_source_link(request))})


class ReferenceResumeFile(APIView):
    """Opens a senior's resume PDF from a signed link (a new tab cannot send the auth header)."""

    authentication_classes: list = []
    permission_classes: list = []

    def get(self, request):
        from django.core import signing
        from django.http import FileResponse, Http404

        from rag.models import ReferenceResume

        try:
            rid = signing.loads(request.query_params.get("sig", ""), salt="reference-resume", max_age=1800)
            ref = ReferenceResume.objects.get(id=rid)
            return FileResponse(ref.resume_file.open("rb"), content_type="application/pdf")
        except (signing.BadSignature, ReferenceResume.DoesNotExist, ValueError, OSError):
            raise Http404


class JobStatus(APIView):
    @token_required
    def get(self, request, job_id):
        job = jobs.Job.objects.filter(id=job_id, owner=request.user).first()
        if not job:
            return Response({"error": "not found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(jobs.as_json(job))
