from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app import db, providers
from app.consent import covers


def test_status_off_by_default(client):
    r = client.get("/api/status")
    assert r.status_code == 200
    body = r.json()
    assert body["provider"] == "off"
    assert body["ready"] is False
    assert body["reason"] == "AI is switched off on the gateway."


def test_status_needs_token_when_set(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_TOKEN", "t" * 40)
    import app.main
    c = TestClient(app.main.app)
    assert c.get("/api/status").status_code == 401
    assert c.get("/api/status", headers={"X-Service-Token": "t" * 40}).status_code == 200
    assert c.get("/api/health").status_code == 200


class FakeProvider:
    name = "claude"
    model = "fake-model"
    location = "EXTERNAL"
    paid = True

    def status(self):
        return True, None


def _row(ts, cost):
    return dict(ts=ts, module="quality_gate", job="read-redlines", job_ref="D1-2026-01", round_id="r1",
                actor_id="u1", actor_name="Riley", provider="claude", model="fake-model", pages=1,
                file_sha256=["ab"], tokens_in=10, tokens_out=5, cost_usd=cost, duration_ms=100, outcome="ok",
                error=None)


def test_status_reports_fake_provider(client, monkeypatch):
    monkeypatch.setattr(providers, "get_provider", lambda s: FakeProvider())
    now = datetime.now(timezone.utc)
    last_month = now.replace(day=1) - timedelta(days=1)
    with db.get_engine().begin() as conn:
        db.record_call(conn, **_row(now, 1.25))
        db.record_call(conn, **_row(now, 0.75))
        db.record_call(conn, **_row(last_month, 9))
    body = client.get("/api/status").json()
    assert body["ready"] is True
    assert body["location"] == "EXTERNAL"
    assert body["month_spend_usd"] == 2.0
    assert body["cap_usd"] == 20.0


def test_covers():
    assert covers("EXTERNAL", "LOCAL") and covers("LOCAL", "LOCAL")
    assert not covers("LOCAL", "EXTERNAL")
    assert not covers("NONE", "LOCAL")
    assert not covers(None, "LOCAL")


def test_price_defaults_pinned(monkeypatch):
    from app.config import settings
    for name in ("AI_PRICE_IN_PER_MTOK", "AI_PRICE_OUT_PER_MTOK"):
        monkeypatch.delenv(name, raising=False)
    s = settings()
    assert s.price_in == 0.10 and s.price_out == 0.50
