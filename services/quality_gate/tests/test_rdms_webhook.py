"""RDMS webhook: queued time entries sent with an Idempotency-Key, retried while RDMS is down. CSV export stays."""
import json
import logging
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import pytest
import sqlalchemy as sa

from app import config, db, rdms
from qg_fixtures import approved_round, create_round

TOKEN = "rdms-secret-token-4f9a2c"
URL = "https://rdms.example.test/api/time-entries"
LEAD = ["qg.view", "qg.lead"]
NOT_SET_UP = "RDMS webhook is not set up; use the CSV export."


class FakeWebhook:
    """Stands in for httpx.post: queued answers (a status code or an exception), then 200."""

    def __init__(self):
        self.answers: list = []
        self.calls: list[dict] = []

    def __call__(self, url, json=None, headers=None, timeout=None, **kw):
        self.calls.append({"url": url, "json": json, "headers": headers, "timeout": timeout, **kw})
        answer = self.answers.pop(0) if self.answers else 200
        if isinstance(answer, Exception):
            raise answer
        return httpx.Response(answer, text=f"body {TOKEN}", request=httpx.Request("POST", url))


@pytest.fixture
def webhook(monkeypatch):
    monkeypatch.setenv("QG_RDMS_WEBHOOK_URL", URL)
    monkeypatch.setenv("QG_RDMS_API_TOKEN", TOKEN)
    fake = FakeWebhook()
    monkeypatch.setattr(rdms.httpx, "post", fake)
    return fake


@pytest.fixture(autouse=True)
def _no_webhook_by_default(monkeypatch):
    monkeypatch.delenv("QG_RDMS_WEBHOOK_URL", raising=False)
    monkeypatch.delenv("QG_RDMS_API_TOKEN", raising=False)


def _rows() -> list[dict]:
    with db.get_engine().connect() as conn:
        return [dict(r) for r in conn.execute(sa.select(db.rdms_sync).order_by(db.rdms_sync.c.created_at)).mappings()]


def _entry(rid: str, status: str = "PENDING", attempts: int = 0, minutes_ago: int = 0) -> str:
    eid = uuid.uuid4().hex
    with db.get_engine().begin() as conn:
        conn.execute(db.rdms_sync.insert().values(
            id=eid, round_id=rid, time_entry_id=uuid.uuid4().hex, status=status, attempts=attempts,
            payload={"schema": "rcn.quality_gate.time_entry.v1", "minutes": 5},
            created_at=datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)))
    return eid


def _timed(c, store_file, **kw):
    """Start drafting, time change 1, stop the timer. Returns the clock-stop response."""
    rnd = approved_round(c, store_file, **kw)
    rid, tid = rnd["id"], rnd["tasks"][0]["id"]
    assert c.post(f"/api/rounds/{rid}/start").status_code == 200
    assert c.post(f"/api/rounds/{rid}/tasks/{tid}/clock/start").status_code == 200
    return c.post(f"/api/rounds/{rid}/tasks/{tid}/clock/stop")


def test_clock_stop_sends_with_idempotency_key(platform, store_file, webhook):
    r = _timed(platform, store_file, rdms_job_id="RDMS-9")
    assert r.status_code == 200, r.text
    [row] = _rows()
    [call] = webhook.calls
    assert call["url"] == URL and call["timeout"] == 10
    assert call["headers"]["Idempotency-Key"] == row["id"]
    assert call["headers"]["Authorization"] == f"Bearer {TOKEN}"
    assert call["json"] == row["payload"] | {"event_id": row["id"]}
    assert call["json"]["rdms_job_id"] == "RDMS-9"
    assert row["status"] == "SENT" and row["sent_at"] and row["attempts"] == 1 and row["last_error"] is None
    rnd = platform.get(f"/api/rounds/{row['round_id']}").json()
    sent = next(e for e in rnd["events"] if e["kind"] == "rdms_sent")
    assert sent["detail"] == {"entries": 1}


def test_webhook_500_stays_pending_and_token_never_leaks(platform, platform_as, store_file, webhook, caplog):
    caplog.set_level(logging.DEBUG)
    webhook.answers.append(500)
    r = _timed(platform, store_file)
    assert r.status_code == 200, r.text
    [row] = _rows()
    assert (row["status"], row["attempts"], row["last_error"], row["sent_at"]) == ("PENDING", 1, "500", None)
    lead = platform_as(LEAD, uid="u-lead")
    webhook.answers.append(503)
    retry = lead.post("/api/rdms/retry")
    assert retry.status_code == 200 and retry.json() == {"sent": 0, "failed": 1}
    status = lead.get("/api/rdms/status")
    assert status.json() == {"mode": "webhook", "pending": 1, "failing": 1}
    [row] = _rows()
    assert row["attempts"] == 2 and row["last_error"] == "503"
    detail = lead.get(f"/api/rounds/{row['round_id']}")
    for text in (json.dumps(_rows(), default=str), caplog.text, r.text, retry.text, status.text, detail.text):
        assert TOKEN not in text


def test_clock_stop_succeeds_when_webhook_is_down(platform, store_file, webhook, caplog):
    webhook.answers.append(httpx.ConnectError(f"cannot reach {URL}?token={TOKEN}"))
    r = _timed(platform, store_file)
    assert r.status_code == 200, r.text
    assert r.json()["time_entries"][0]["stopped_at"]
    [row] = _rows()
    assert (row["status"], row["attempts"], row["last_error"]) == ("PENDING", 1, "ConnectError")
    assert TOKEN not in caplog.text


def test_clock_stop_succeeds_when_the_push_itself_breaks(platform, store_file, webhook, monkeypatch, caplog):
    def broken(*a, **kw):
        raise RuntimeError(f"database gone {TOKEN}")
    monkeypatch.setattr(rdms, "push_pending", broken)
    r = _timed(platform, store_file)
    assert r.status_code == 200, r.text
    assert [x["status"] for x in _rows()] == ["PENDING"] and TOKEN not in caplog.text


def test_retry_sends_each_entry_once(platform, platform_as, store_file, webhook):
    rid = create_round(platform, store_file)["id"]
    first, second = _entry(rid, minutes_ago=2), _entry(rid, attempts=1, minutes_ago=1)
    _entry(rid, status="SENT", minutes_ago=3)
    _entry(rid, status="EXPORTED", minutes_ago=3)
    lead = platform_as(LEAD, uid="u-lead")
    webhook.answers += [200, 500]
    assert lead.post("/api/rdms/retry").json() == {"sent": 1, "failed": 1}
    assert lead.post("/api/rdms/retry").json() == {"sent": 1, "failed": 0}
    assert lead.post("/api/rdms/retry").json() == {"sent": 0, "failed": 0}
    assert [c["headers"]["Idempotency-Key"] for c in webhook.calls] == [first, second, second]
    assert all(c["json"]["event_id"] == c["headers"]["Idempotency-Key"] for c in webhook.calls)
    by_id = {r["id"]: r for r in _rows()}
    assert by_id[first]["status"] == by_id[second]["status"] == "SENT" and by_id[second]["attempts"] == 3


def test_unreachable_webhook_ends_the_batch(platform, platform_as, store_file, webhook):
    rid = create_round(platform, store_file)["id"]
    first, second = _entry(rid, minutes_ago=2), _entry(rid, minutes_ago=1)
    webhook.answers.append(httpx.ConnectTimeout("timed out"))
    assert platform_as(LEAD, uid="u-lead").post("/api/rdms/retry").json() == {"sent": 0, "failed": 1}
    by_id = {r["id"]: r for r in _rows()}
    assert by_id[first]["last_error"] == "ConnectTimeout" and by_id[second]["attempts"] == 0
    assert len(webhook.calls) == 1


def test_push_holds_no_transaction_while_sending(platform, platform_as, store_file, webhook, monkeypatch):
    """A slow webhook must not block the CSV export, and an entry the export took stays EXPORTED."""
    rid = create_round(platform, store_file)["id"]
    first, second = _entry(rid, minutes_ago=2), _entry(rid, minutes_ago=1)
    lead = platform_as(LEAD, uid="u-lead")
    exported = {}

    def slow_post(url, json=None, headers=None, timeout=None, **kw):
        if not exported:   # while the first send is "in flight", the export must run to the end
            exported["r"] = lead.get("/api/rdms/export.csv")
        return httpx.Response(200, request=httpx.Request("POST", url))
    webhook.__class__.__call__  # keep the fixture used
    import app.rdms as r
    r.httpx.post = slow_post
    out = rdms.push_pending()
    assert exported["r"].status_code == 200 and len(exported["r"].content.decode("utf-8-sig").strip().splitlines()) == 3
    assert out == {"sent": 0, "failed": 0}   # both were exported meanwhile: the guarded update leaves them be
    assert {x["status"] for x in _rows()} == {"EXPORTED"} and {x["id"] for x in _rows()} == {first, second}


def test_batch_stops_at_the_time_budget(platform, platform_as, store_file, webhook):
    rid = create_round(platform, store_file)["id"]
    _entry(rid, minutes_ago=3), _entry(rid, minutes_ago=2), _entry(rid, minutes_ago=1)
    assert rdms.push_pending(budget=0) == {"sent": 0, "failed": 0} and webhook.calls == []
    assert [x["status"] for x in _rows()] == ["PENDING"] * 3 and all(x["attempts"] == 0 for x in _rows())


def test_retry_permission_and_csv_mode(platform_as, store_file):
    assert platform_as(["qg.view", "qg.draft"]).post("/api/rdms/retry").status_code == 403
    r = platform_as(LEAD, uid="u-lead").post("/api/rdms/retry")
    assert r.status_code == 409 and r.json()["detail"] == NOT_SET_UP


def test_status_counts(platform, platform_as, store_file, monkeypatch):
    rid = create_round(platform, store_file)["id"]
    _entry(rid)
    _entry(rid, attempts=2)
    _entry(rid, status="SENT", attempts=1)
    _entry(rid, status="EXPORTED")
    for perms in (["qg.view"], ["qg.draft"], ["qg.signoff"]):
        r = platform_as(perms).get("/api/rdms/status")
        assert r.status_code == 200 and r.json() == {"mode": "csv", "pending": 2, "failing": 1}
    assert platform_as(["jobs.view"]).get("/api/rdms/status").status_code == 403
    monkeypatch.setenv("QG_RDMS_WEBHOOK_URL", URL)
    assert platform.get("/api/rdms/status").json()["mode"] == "webhook"


def test_csv_export_still_works_with_a_webhook(platform, platform_as, store_file, webhook):
    webhook.answers.append(500)
    assert _timed(platform, store_file).status_code == 200
    r = platform_as(LEAD, uid="u-lead").get("/api/rdms/export.csv")
    assert r.status_code == 200 and len(r.content.decode("utf-8-sig").strip().splitlines()) == 2
    assert [x["status"] for x in _rows()] == ["EXPORTED"]


@pytest.mark.parametrize("url,ok", [
    ("https://rdms.example.test/hook", True),
    ("http://localhost:9000/hook", True),
    ("http://127.0.0.1:9000/hook", True),
    ("http://rdms.example.test/hook", False),
    ("ftp://rdms.example.test/hook", False),
    ("https:///no-host", False),
    ("rdms.example.test", False),
])
def test_webhook_url_rules(url, ok, monkeypatch, caplog):
    monkeypatch.setattr(config, "_warned", set())
    monkeypatch.setenv("QG_RDMS_WEBHOOK_URL", url)
    with caplog.at_level(logging.WARNING):
        assert config.rdms_webhook_url() == (url if ok else None)
        config.rdms_webhook_url()
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == (0 if ok else 1)
    assert all(url not in r.getMessage() for r in warnings)


def test_blank_webhook_is_csv_mode(monkeypatch, caplog):
    monkeypatch.setenv("QG_RDMS_WEBHOOK_URL", "  ")
    assert config.rdms_webhook_url() is None and rdms.mode() == "csv" and not caplog.records
