"""Slice C (AC1/AC4): no in-process embedder/reranker or vector-database client in the
diagnostic package — the retrieval service's HTTP contract is the only retrieval seam
(ADR-0001). This test is the lock: it fails if anything re-imports Qdrant or the
sentence-transformer stack into the backend, or resurrects car_diag/rag/.
"""
import os
import subprocess
import sys


def test_app_local_rag_directory_is_gone():
    import car_diag
    assert not os.path.isdir(os.path.join(os.path.dirname(car_diag.__file__), "rag"))


def test_graph_import_pulls_no_vector_or_embedder_stack():
    backend = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    code = ("import sys, car_diag.graph; "
            "assert 'qdrant_client' not in sys.modules, 'qdrant_client imported in-process'; "
            "assert 'sentence_transformers' not in sys.modules, 'sentence-transformers imported in-process'; "
            "assert not any(m.startswith('car_diag.rag') for m in sys.modules)")
    r = subprocess.run([sys.executable, "-c", code], cwd=backend, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
