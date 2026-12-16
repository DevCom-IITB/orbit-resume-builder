"""Tests for the RAG facade.

The whole point of this module is that retrieval is optional. Every way it can
be unavailable must come back as "no context", never as an exception on the
generation path.
"""

import sys

from django.test import override_settings

from rag import service


@override_settings(RAG_ENABLED=False)
def test_returns_nothing_when_the_feature_is_off():
    assert service.retrieve_context("key_projects", "built a thing") is None


@override_settings(RAG_ENABLED=True)
def test_returns_nothing_for_a_section_with_no_reference_corpus():
    # header and education are too formulaic for examples to help.
    assert service.retrieve_context("header", "Arnav Prasad") is None
    assert service.supports_section("key_projects") is True


@override_settings(RAG_ENABLED=True)
def test_returns_nothing_for_an_empty_query():
    assert service.retrieve_context("key_projects", "   ") is None


@override_settings(RAG_ENABLED=True)
def test_missing_extras_degrade_instead_of_raising(monkeypatch):
    """chromadb and sentence-transformers live in requirements-rag.txt."""
    monkeypatch.setitem(sys.modules, "rag.chroma_client", None)
    assert service.retrieve_context("key_projects", "built a thing") is None


@override_settings(RAG_ENABLED=True)
def test_a_failing_pipeline_does_not_cost_the_user_their_generation(monkeypatch):
    import types

    chroma = types.ModuleType("rag.chroma_client")
    chroma.get_resume_collection = lambda: object()
    monkeypatch.setitem(sys.modules, "rag.chroma_client", chroma)

    pipeline = types.ModuleType("rag.retrieval.main_pipeline")

    def boom(**kwargs):
        raise RuntimeError("collection does not exist")

    pipeline.run_retrieval_pipeline = boom
    monkeypatch.setitem(sys.modules, "rag.retrieval.main_pipeline", pipeline)

    assert service.retrieve_context("key_projects", "built a thing") is None


@override_settings(RAG_ENABLED=True)
def test_returns_the_retrieved_chunks_when_everything_works(monkeypatch):
    import types

    chroma = types.ModuleType("rag.chroma_client")
    chroma.get_resume_collection = lambda: "collection"
    monkeypatch.setitem(sys.modules, "rag.chroma_client", chroma)

    captured = {}
    pipeline = types.ModuleType("rag.retrieval.main_pipeline")

    def fake_pipeline(**kwargs):
        captured.update(kwargs)
        return {
            "retrieved_context": [
                {
                    "entry_title": "Orbit",
                    "section_key": "key_projects",
                    "chunk": "Built a LaTeX pipeline",
                    "score": 0.91,
                }
            ]
        }

    pipeline.run_retrieval_pipeline = fake_pipeline
    monkeypatch.setitem(sys.modules, "rag.retrieval.main_pipeline", pipeline)

    result = service.retrieve_context("key_projects", "built a resume tool")

    assert result[0]["chunk"] == "Built a LaTeX pipeline"
    assert captured["section_key"] == "key_projects"
    assert captured["chroma_collection"] == "collection"


@override_settings(RAG_ENABLED=True)
def test_an_empty_result_reads_as_no_context(monkeypatch):
    import types

    chroma = types.ModuleType("rag.chroma_client")
    chroma.get_resume_collection = lambda: object()
    monkeypatch.setitem(sys.modules, "rag.chroma_client", chroma)

    pipeline = types.ModuleType("rag.retrieval.main_pipeline")
    pipeline.run_retrieval_pipeline = lambda **kwargs: {"retrieved_context": []}
    monkeypatch.setitem(sys.modules, "rag.retrieval.main_pipeline", pipeline)

    assert service.retrieve_context("key_projects", "anything") is None
