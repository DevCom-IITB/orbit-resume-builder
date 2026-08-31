"""Single entry point the rest of the app uses to reach the RAG pipeline.

Retrieval is a *nice-to-have* on the generation path: it improves phrasing by
showing the model how seniors wrote the same section, but a resume generates
perfectly well without it. The optional extras (chromadb, sentence-transformers
and their torch dependency) are multiple gigabytes, so they are not in
requirements.txt and may simply be absent.

This module absorbs all three ways retrieval can be unavailable — feature flag
off, extras not installed, no index built — and turns them into "no context",
never an exception on the caller's hot path.
"""

import logging
from typing import Any, Dict, List, Optional

from django.conf import settings

from .retrieval.filtering import SectionKey

logger = logging.getLogger(__name__)

# Section types that have a reference corpus worth retrieving from. Header,
# education and skills are too formulaic for examples to help.
RETRIEVAL_SECTION_KEYS = frozenset(s.value for s in SectionKey)

_UNAVAILABLE_REASON: Optional[str] = None


def rag_enabled() -> bool:
    return bool(getattr(settings, "RAG_ENABLED", False))


def supports_section(section_key: str) -> bool:
    return section_key in RETRIEVAL_SECTION_KEYS


def retrieve_context(
    section_key: str,
    query: str,
    top_n: int = 20,
    top_m: int = 5,
) -> Optional[List[Dict[str, Any]]]:
    """Return reference chunks for this section, or None when unavailable.

    Never raises: callers treat None as "generate without examples".
    """
    global _UNAVAILABLE_REASON

    if not rag_enabled() or not supports_section(section_key) or not query.strip():
        return None

    try:
        from .chroma_client import get_resume_collection
        from .retrieval.main_pipeline import run_retrieval_pipeline
    except ImportError as exc:
        if _UNAVAILABLE_REASON != str(exc):
            _UNAVAILABLE_REASON = str(exc)
            logger.warning(
                "RAG_ENABLED is on but the retrieval extras are missing (%s). "
                "Install them with: pip install -r requirements-rag.txt",
                exc,
            )
        return None

    try:
        result = run_retrieval_pipeline(
            query=query,
            section_key=section_key,
            chroma_collection=get_resume_collection(),
            top_n=top_n,
            top_m=top_m,
        )
    except Exception as exc:
        # A missing collection, a corrupt index, a model download failure —
        # none of these should cost the user their generation.
        logger.warning("RAG retrieval failed for section '%s': %s", section_key, exc)
        return None

    return result.get("retrieved_context") or None
