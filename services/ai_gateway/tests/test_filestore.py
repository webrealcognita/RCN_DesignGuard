import pytest

from app import filestore


@pytest.mark.parametrize("key", ["jobs/../../etc/passwd", "standalone/x/y", "jobs/D1-2026-01/../../x"])
def test_path_for_rejects_outside_store(key):
    with pytest.raises(ValueError):
        filestore.path_for(key)


def test_path_for_resolves_under_root():
    p = filestore.path_for("jobs/D1-2026-01/0123abcd")
    assert p.is_relative_to(filestore.root().resolve())
