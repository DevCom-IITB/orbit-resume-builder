import json
from pathlib import Path

from django.core.management.base import BaseCommand

from rag.models import ReferenceResume, ReferenceSnippet
from rag.snippets import snippets_from_resume_text


class Command(BaseCommand):
    help = (
        "Load example snippets. --sample loads a small hand-written set for development. "
        "--from-reference-resumes builds anonymised snippets from imported senior resumes."
    )

    def add_arguments(self, parser):
        parser.add_argument("--sample", action="store_true")
        parser.add_argument("--from-reference-resumes", action="store_true")

    def handle(self, *args, **opts):
        if opts["sample"]:
            path = Path(__file__).resolve().parents[2] / "sample_snippets.json"
            ReferenceSnippet.objects.filter(is_sample=True).delete()
            rows = json.loads(path.read_text())
            ReferenceSnippet.objects.bulk_create(ReferenceSnippet(is_sample=True, **r) for r in rows)
            self.stdout.write(self.style.SUCCESS(f"Loaded {len(rows)} sample snippets."))
        if opts["from_reference_resumes"]:
            made = 0
            for resume in ReferenceResume.objects.all():
                resume.snippets.all().delete()
                for key, title, text in snippets_from_resume_text(resume.resume_text):
                    ReferenceSnippet.objects.create(
                        section_key=key, title=title, text=text, source=resume,
                        department=resume.department, domain=resume.domain, season_year=resume.season_year,
                    )
                    made += 1
            self.stdout.write(self.style.SUCCESS(f"Built {made} snippets from reference resumes."))
        if not (opts["sample"] or opts["from_reference_resumes"]):
            self.stdout.write("Nothing to do. Pass --sample or --from-reference-resumes.")
