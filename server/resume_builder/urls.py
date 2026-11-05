"""URL configuration for the standalone resume_builder project."""

from django.contrib import admin
from django.urls import include, path

from resumes.urls import shared_urlpatterns
from resumes.views import TemplateListView


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/templates/", TemplateListView.as_view()),
    path("api/sso/", include("ssoAuth.urls")),
    path("api/resume-renderer/", include("resume_renderer.urls")),
    path("api/bridge/", include("bridge.urls")),
    path("api/resumes/", include("resumes.urls")),
    path("api/shared/", include(shared_urlpatterns)),
]
