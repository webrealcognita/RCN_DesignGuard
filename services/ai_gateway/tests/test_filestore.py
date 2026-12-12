import pytest

from app import filestore
from app.config import BASE_DIR


@pytest.mark.parametrize("key", ["jobs/../../etc/passwd", "standalone/x/y", "jobs/D1-2026-01/../../x"])
def test_path_for_rejects_outside_store(key):
    with pytest.raises(ValueError):
        filestore.path_for(key)


def test_path_for_resolves_under_root():
    p = filestore.path_for("jobs/D1-2026-01/0123abcd")
    assert p.is_relative_to(filestore.root().resolve())


def test_accuracy_keys_resolve_under_their_own_root(monkeypatch, tmp_path):
    monkeypatch.setenv("AI_QG_ACCURACY_DIR", str(tmp_path))
    assert filestore.path_for("qg-accuracy/c01-clear/markup.pdf") == (tmp_path / "c01-clear" / "markup.pdf").resolve()
    assert filestore.path_for("qg-accuracy/c07-two-sheets/revised.pdf").is_relative_to(tmp_path.resolve())


def test_accuracy_root_defaults_to_the_quality_gate_set(monkeypatch):
    monkeypatch.delenv("AI_QG_ACCURACY_DIR", raising=False)
    assert filestore.accuracy_root() == BASE_DIR.parent / "quality_gate" / "accuracy"


@pytest.mark.parametrize("key", [
    "qg-accuracy/../../etc/passwd", "qg-accuracy/../x.pdf", "qg-accuracy/c01/../../x.pdf", "qg-accuracy/c01/..",
    "qg-accuracy//etc/x.pdf", "qg-accuracy/c01\\..\\..\\x.pdf", "qg-accuracy/c01/sub/markup.pdf",
    "/qg-accuracy/c01/markup.pdf", "qg-accuracy/.hidden/x.pdf", "qg-accuracy/c01/.pdf", "qg-accuracy/c01/x.exe",
    "qg-accuracy/C01/markup.pdf", "qg-accuracy/c01/markup.pdf/..", "qg-accuracy/c01", "qg-accuracy/",
    "jobs/qg-accuracy/c01/markup.pdf", "qg-accuracy/c01/markup.pdf\x00.png",
])
def test_accuracy_keys_refuse_traversal(key, monkeypatch, tmp_path):
    monkeypatch.setenv("AI_QG_ACCURACY_DIR", str(tmp_path))
    with pytest.raises(ValueError):
        filestore.path_for(key)
