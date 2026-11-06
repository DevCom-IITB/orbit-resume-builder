"""Version history: throttled automatic snapshots, listing, and restore."""

from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from .models import Resume, Section, SectionEntry, SectionTypeDefinition, Version
from .serializers import ResumeSnapshotSerializer

MIN_GAP = timedelta(minutes=2)  # edits closer together share one snapshot
KEEP = 40  # per resume
MAX_AGE = timedelta(hours=24)  # history is only kept for a day


def prune(resume: Resume) -> None:
    """Drop history older than MAX_AGE."""
    resume.versions.filter(created_at__lt=timezone.now() - MAX_AGE).delete()



def snapshot(resume: Resume, user=None, force: bool = False):
    """Record the resume's current state. Skips when the last one is under MIN_GAP old."""
    prune(resume)
    last = resume.versions.order_by("-created_at").first()
    if not force and last and timezone.now() - last.created_at < MIN_GAP:
        return None
    version = Version.objects.create(
        resume=resume, snapshot=ResumeSnapshotSerializer(resume).data, created_by=user
    )
    stale = resume.versions.order_by("-created_at").values_list("id", flat=True)[KEEP:]
    if stale:
        Version.objects.filter(id__in=list(stale)).delete()
    return version


def summarize(version: Version) -> dict:
    """Small, snapshot-free description for the history list."""
    snap = version.snapshot or {}
    sections = snap.get("sections", [])
    entries = sum(len(s.get("entries", [])) for s in sections)
    return {
        "id": str(version.id),
        "created_at": version.created_at.isoformat(),
        "title": snap.get("title", ""),
        "entries": entries,
        "sections": sum(1 for s in sections if s.get("entries")),
    }


@transaction.atomic
def restore(resume: Resume, version: Version, user=None) -> None:
    """Put content, section order/visibility, title and page count back. Undoable."""
    snapshot(resume, user, force=True)  # so the restore itself can be undone

    snap = version.snapshot
    wanted = {s["section_type"]["key"]: s for s in snap.get("sections", [])}
    existing = {s.section_type.key: s for s in resume.sections.select_related("section_type")}

    for key, data in wanted.items():
        section = existing.get(key)
        if section is None:
            stdef = SectionTypeDefinition.objects.filter(key=key).first()
            if stdef is None:
                continue
            section = Section.objects.create(resume=resume, section_type=stdef)
        section.order = data.get("order", section.order)
        section.is_visible = data.get("is_visible", True)
        section.save(update_fields=["order", "is_visible"])
        section.entries.all().delete()
        for e in data.get("entries", []):
            SectionEntry.objects.create(
                section=section,
                order=e.get("order", 0),
                raw_input=e.get("raw_input", ""),
                content=e.get("content"),
                generation_status=e.get("generation_status", "pending"),
                improvement_suggestion=e.get("improvement_suggestion", ""),
                improvement_example=e.get("improvement_example", ""),
            )
    for key, section in existing.items():
        if key not in wanted:
            section.is_visible = False
            section.save(update_fields=["is_visible"])

    resume.title = snap.get("title", resume.title)
    resume.pages = snap.get("pages", resume.pages)
    resume.latex_cache_valid = False
    resume.save(update_fields=["title", "pages", "latex_cache_valid"])
