from django.urls import path

from .sharing import CommentResolve, ShareManage, SharedComment, SharedView
from .views import (
    AiUsageView,
    EntryDetail,
    JobStatus,
    ExamplesView,
    ReferenceResumeFile,
    SectionExamplesView,
    ExtractResumeTextView,
    FollowupQuestionsView,
    RewriteBulletView,
    EntryListCreate,
    GenerateEntryView,
    RenderResumeView,
    RefitPreviewView,
    RefitApplyView,
    ResumeDetail,
    ResumeListCreate,
    ResumeDuplicate,
    ResumeStyleView,
    ResumeTemplateSwitchView,
    SectionDetail,
    SectionListCreate,
    TemplateListView,
    VersionList,
    VersionRestore,
    VisualThemeListView,
)

urlpatterns = [
    path("templates/", TemplateListView.as_view()),
    path("ai-usage/", AiUsageView.as_view()),
    path("jobs/<uuid:job_id>/", JobStatus.as_view()),
    path("import/extract/", ExtractResumeTextView.as_view()),
    path("themes/", VisualThemeListView.as_view()),
    path("", ResumeListCreate.as_view()),
    path("<uuid:resume_id>/", ResumeDetail.as_view()),
    path("<uuid:resume_id>/duplicate/", ResumeDuplicate.as_view()),
    path("<uuid:resume_id>/share/", ShareManage.as_view()),
    path("<uuid:resume_id>/comments/<uuid:comment_id>/", CommentResolve.as_view()),
    path("<uuid:resume_id>/versions/", VersionList.as_view()),
    path("<uuid:resume_id>/versions/<uuid:version_id>/restore/", VersionRestore.as_view()),
    path("<uuid:resume_id>/render/", RenderResumeView.as_view()),
    path("<uuid:resume_id>/refit/preview/", RefitPreviewView.as_view()),
    path("<uuid:resume_id>/refit/apply/", RefitApplyView.as_view()),
    path("<uuid:resume_id>/style/", ResumeStyleView.as_view()),
    path("<uuid:resume_id>/template/", ResumeTemplateSwitchView.as_view()),
    path("<uuid:resume_id>/sections/", SectionListCreate.as_view()),
    path("<uuid:resume_id>/sections/<uuid:section_id>/", SectionDetail.as_view()),
    path("<uuid:resume_id>/sections/<uuid:section_id>/entries/", EntryListCreate.as_view()),
    path(
        "<uuid:resume_id>/sections/<uuid:section_id>/entries/<uuid:entry_id>/",
        EntryDetail.as_view(),
    ),
    path(
        "<uuid:resume_id>/sections/<uuid:section_id>/entries/<uuid:entry_id>/followups/",
        FollowupQuestionsView.as_view(),
    ),
    path(
        "<uuid:resume_id>/sections/<uuid:section_id>/entries/<uuid:entry_id>/rewrite/",
        RewriteBulletView.as_view(),
    ),
    path("examples/", SectionExamplesView.as_view()),
    path("reference-resume/", ReferenceResumeFile.as_view(), name="reference-resume-file"),
    path(
        "<uuid:resume_id>/sections/<uuid:section_id>/entries/<uuid:entry_id>/examples/",
        ExamplesView.as_view(),
    ),
    path(
        "<uuid:resume_id>/sections/<uuid:section_id>/entries/<uuid:entry_id>/generate/",
        GenerateEntryView.as_view(),
    ),
]

shared_urlpatterns = [
    path("<str:token>/", SharedView.as_view()),
    path("<str:token>/comments/", SharedComment.as_view()),
]
