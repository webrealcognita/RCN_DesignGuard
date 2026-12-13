import json

import pytest

from app import activity, source_watch, sources

A = {"id": "u-a", "name": "Dana Drafter (training)"}
URL = "https://www.planning.example.gov.au/codes/test-code"
EDIT, LIB = "designguard.rules.edit", "designguard.library.view"


def _page(*docs: tuple[str, str]) -> bytes:
    links = "".join(f'<a href="{href}">{label}</a>' for href, label in docs)
    return f"<html><head><script>var t = Date.now();</script></head><body><h1>Test Code</h1>{links}</body></html>".encode()


V1 = _page(("/docs/test-code-amendment-1.pdf", "Test Code Amendment 1 (PDF)"), ("/about", "About"))
V2 = _page(("/docs/test-code-amendment-1.pdf", "Test Code Amendment 1 (PDF)"),
           ("/docs/test-code-amendment-2.pdf", "Test Code Amendment 2 (PDF)"))


def _fetcher(body: bytes, ctype: str = "text/html; charset=utf-8"):
    return lambda url: (body, ctype)


def _boom(url):
    raise OSError("timed out")


@pytest.fixture
def src():
    return sources.create({"id": "test-code-2024", "title": "Test Code (fictional)", "jurisdiction": "VIC",
                           "issuer": "Test Authority (fictional)", "edition": "Amendment 1", "url": URL}, A)


def test_not_watchable():
    assert source_watch.not_watchable(None).startswith("No web address")
    assert source_watch.not_watchable("http://www.wa.gov.au/x") == "Only https addresses are read."
    assert "not an allowed official host" in source_watch.not_watchable("https://www.example.com/x")
    assert "not an allowed official host" in source_watch.not_watchable("https://evilgov.au/x")
    assert source_watch.not_watchable("https://www.wa.gov.au/x") is None
    assert source_watch.not_watchable("https://gov.au/x") is None


def test_fingerprint_uses_document_links_and_ignores_scripts():
    fp = source_watch.fingerprint(V1, "text/html", URL)
    assert fp == {"kind": "page", "documents": [
        ["https://www.planning.example.gov.au/docs/test-code-amendment-1.pdf", "Test Code Amendment 1 (PDF)"]]}
    a = source_watch.fingerprint(b"<p>Hello</p><script>1</script>", "text/html", URL)
    b = source_watch.fingerprint(b"<p>Hello </p><script>2</script>", "text/html", URL)
    assert a["kind"] == "text" and a == b
    pdf = source_watch.fingerprint(b"%PDF-1.7 abc", "application/pdf", URL + ".pdf")
    assert pdf["kind"] == "file"


def test_first_check_is_the_baseline_then_a_new_document_flags_once(src):
    s = source_watch.check_source(src["id"], _fetcher(V1))
    assert s["watch_status"] == "ok" and s["watch_note"].startswith("First check")
    assert source_watch.check_source(src["id"], _fetcher(V1))["watch_status"] == "ok"

    s = source_watch.check_source(src["id"], _fetcher(V2))
    assert s["watch_status"] == "changed" and "Test Code Amendment 2 (PDF)" in s["watch_note"]
    assert s["watch_changed_at"] and s["edition"] == "Amendment 1" and s["status"] == "current"
    first_changed = s["watch_changed_at"]
    s = source_watch.check_source(src["id"], _fetcher(V2))
    assert s["watch_changed_at"] == first_changed
    flagged = [a for a in activity.recent() if "possible update to test-code-2024" in a["text"]]
    assert len(flagged) == 1 and "A person must review it" in flagged[0]["text"]


def test_error_does_not_clear_an_open_flag(src):
    source_watch.check_source(src["id"], _fetcher(V1))
    source_watch.check_source(src["id"], _fetcher(V2))
    s = source_watch.check_source(src["id"], _boom)
    assert s["watch_status"] == "changed"
    other = sources.create({"id": "other-code", "title": "Other (fictional)", "jurisdiction": "VIC",
                            "issuer": "X (fictional)", "edition": "1", "url": URL + "/other"}, A)
    s = source_watch.check_source(other["id"], _boom)
    assert s["watch_status"] == "error" and "timed out" in s["watch_note"]


def test_mark_reviewed_takes_the_new_page_as_baseline(src):
    with pytest.raises(sources.StateError):
        source_watch.mark_reviewed(src["id"], A)
    source_watch.check_source(src["id"], _fetcher(V1))
    source_watch.check_source(src["id"], _fetcher(V2))
    s = source_watch.mark_reviewed(src["id"], A)
    assert s["watch_status"] == "ok" and s["watch_pending"] is None and A["name"] in s["watch_note"]
    assert json.loads(s["watch_fingerprint"]) == source_watch.fingerprint(V2, "text/html", URL)
    assert source_watch.check_source(src["id"], _fetcher(V2))["watch_status"] == "ok"


def test_unwatchable_and_superseded_sources(src):
    bare = sources.create({"id": "no-url", "title": "No URL (fictional)", "jurisdiction": "VIC",
                           "issuer": "X (fictional)", "edition": "1"}, A)
    assert source_watch.check_source(bare["id"], _boom)["watch_status"] == "skipped"
    sources.supersede(bare["id"], A, src["id"], "replaced")
    assert source_watch.check_source(bare["id"], _boom)["watch_status"] == "skipped"  # unchanged: not re-checked
    counts = source_watch.run_all(_fetcher(V1), pause=0)
    assert counts == {"ok": 1, "changed": 0, "error": 0, "skipped": 0}


def test_api(platform_as, src):
    viewer, editor = platform_as([LIB]), platform_as([LIB, EDIT])
    assert viewer.get("/api/source-watch").json()["hosts"] == [".gov.au"]
    assert viewer.post("/api/source-watch").status_code == 403
    listed = viewer.get("/api/sources").json()
    assert listed[0]["id"] == src["id"] and listed[0]["rule_count"] == 0
    source_watch.check_source(src["id"], _fetcher(V1))
    source_watch.check_source(src["id"], _fetcher(V2))
    assert viewer.post(f"/api/sources/{src['id']}/watch/reviewed", json={}).status_code == 403
    r = editor.post(f"/api/sources/{src['id']}/watch/reviewed", json={})
    assert r.status_code == 200 and r.json()["watch_status"] == "ok"
    assert editor.post(f"/api/sources/{src['id']}/watch/reviewed", json={}).status_code == 409
