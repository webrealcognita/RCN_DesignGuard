"""Projects, page text and activity live in PostgreSQL (schema designguard); drawing bytes in the file store."""
import pytest

from app import activity, filestore, storage


def test_project_round_trip_and_list():
    p = storage.create({"name": "Lot 1 (training)", "state": "WA", "job_ref": "A1-0001-26"})
    p["manual"] = {"site_area": 450.0}
    storage.save(p)
    assert storage.load(p["id"])["manual"] == {"site_area": 450.0}
    assert storage.find_by_job("A1-0001-26")["id"] == p["id"]
    assert [x["id"] for x in storage.list_all()] == [p["id"]]
    assert storage.list_all()[0]["job_ref"] == "A1-0001-26"


def test_list_exposes_assessed_at_only_once_assessed():
    p = storage.create({"name": "Lot 2 (training)", "state": "WA", "job_ref": "A1-0003-26"})
    assert storage.list_all()[0]["assessed_at"] is None
    p["results"] = {"outcome": "NO_BREACHES", "summary": {}, "assessed_at": "2026-12-04T10:00:00"}
    storage.save(p)
    assert storage.list_all()[0]["assessed_at"] == "2026-12-04T10:00:00"


def test_duplicate_job_ref_raises():
    storage.create({"state": "WA", "job_ref": "A1-0001-26"})
    with pytest.raises(storage.DuplicateJob):
        storage.create({"state": "WA", "job_ref": "A1-0001-26"})


def test_texts_follow_files_and_delete_cascades():
    p = storage.create({"state": "WA"})
    p["files"] = [{"id": "abcd1234", "name": "plan.pdf"}]
    storage.save(p)
    storage.save_text(p["id"], "abcd1234", [{"page": 1, "text": "SITE AREA 450"}])
    assert storage.texts(p) == {"plan.pdf": [{"page": 1, "text": "SITE AREA 450"}]}
    storage.delete_text(p["id"], "abcd1234")
    assert storage.texts(p) == {}
    storage.save_text(p["id"], "abcd1234", [])
    storage.delete(p["id"])
    with pytest.raises(KeyError):
        storage.load(p["id"])


def test_load_rejects_bad_ids():
    for bad in ("", "../x", "a" * 65):
        with pytest.raises(KeyError):
            storage.load(bad)


def test_activity_actor_defaults_and_named_actor():
    storage_p = storage.create({"name": "Lot 2 (training)", "state": "WA", "job_ref": "A1-0002-26"})
    activity.record("assess", "Ran", storage_p, outcome="REVIEW_REQUIRED")
    activity.record("guide_publish", "Published", actor={"id": "u-1", "name": "Riley Reviewer (training)"})
    feed = activity.recent()
    assert feed[0]["actor"] == "Riley Reviewer (training)" and feed[0]["actor_id"] == "u-1"
    assert feed[1]["actor"] == "Local session" and feed[1]["job_ref"] == "A1-0002-26"
    assert feed[1]["outcome"] == "REVIEW_REQUIRED"


def test_filestore_keys_and_round_trip():
    key = filestore.standalone_key("20261204101010-abc123", "0123abcd")
    filestore.write(key, b"%PDF")
    assert filestore.path_for(key).read_bytes() == b"%PDF"
    filestore.delete(key)
    filestore.delete(key)  # missing file is fine
    assert not filestore.path_for(key).exists()
    assert filestore.job_key("A1-0001-26", "0123abcd-1") == "jobs/A1-0001-26/0123abcd-1"
    filestore.path_for(filestore.job_key("A1-0001-26", "0123abcd"))
    filestore.path_for(filestore.job_key("B2-0042-26-AV3", "0123abcd"))


@pytest.mark.parametrize("bad", ["../etc/passwd", "standalone/../../x", "jobs/a1-0001-26/0123abcd",
                                 "standalone/abc/0123abcd", "standalone/20261204101010-abc123/0123abcd\n",
                                 "other/x/y", ""])
def test_filestore_rejects_bad_keys(bad):
    with pytest.raises(ValueError):
        filestore.path_for(bad)
