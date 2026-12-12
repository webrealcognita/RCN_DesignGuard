import sqlalchemy as sa
from alembic import command
from alembic.config import Config

from app import ai_client, db
from tests.qg_fixtures import create_round


def test_create_with_scope(platform, store_file):
    rnd = create_round(platform, store_file, ai_consent_scope="EXTERNAL")
    assert rnd["ai_consent_scope"] == "EXTERNAL" and "ai_consent" not in rnd
    assert any(e["detail"].get("ai_consent_scope") == "EXTERNAL" for e in rnd["events"])


def test_create_legacy_consent(platform, store_file):
    assert create_round(platform, store_file, ai_consent=True)["ai_consent_scope"] == "LOCAL"
    assert create_round(platform, store_file, job_ref="B2-0002-26")["ai_consent_scope"] == "NONE"


def test_bad_scope_422(platform, store_file):
    from tests.qg_fixtures import round_body
    r = platform.post("/api/rounds", json=round_body(store_file, ai_consent_scope="CLOUD"))
    assert r.status_code == 422 and r.json()["detail"].startswith("AI consent: ")


def test_ai_status_not_configured(platform, monkeypatch):
    monkeypatch.delenv("QG_AI_GATEWAY_URL", raising=False)
    r = platform.get("/api/ai/status")
    assert r.status_code == 200
    assert r.json() == {"configured": False, "ready": False, "reason": "AI is not connected to this engine."}


def test_status_gateway_error_and_cache(monkeypatch):
    monkeypatch.setenv("QG_AI_GATEWAY_URL", "http://gw.invalid")
    calls = []

    class Fake:
        def status(self):
            calls.append(1)
            raise ai_client.GatewayError("down")
    monkeypatch.setattr(ai_client, "gateway", lambda: Fake())
    assert ai_client.status() == {"configured": True, "ready": False, "reason": "down"}
    ai_client.status()
    assert len(calls) == 1


def test_migration_maps_old_consent():
    cfg = Config(str(db._ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(db._ROOT / "alembic"))
    cfg.attributes["url"] = db.normalise_url(db._env_url())
    try:
        command.downgrade(cfg, "0002")
        with db.get_engine().begin() as conn:
            for i, flag in enumerate((True, False)):
                conn.execute(sa.text(
                    "INSERT INTO quality_gate.rounds (id, job_ref, round_no, client, job_name, region, client_email,"
                    " status, ai_consent, created_by, created_at, updated_at) VALUES (:id, 'A1-0001-26', :n, 'c', 'j',"
                    " 'VIC', 'a@b.co', 'INTAKE_REVIEW', :f, 'x', now(), now())"), {"id": f"m{i}", "n": i + 1, "f": flag})
        command.upgrade(cfg, "head")
        with db.get_engine().begin() as conn:
            got = dict(conn.execute(sa.text("SELECT id, ai_consent_scope FROM quality_gate.rounds")).all())
        assert got == {"m0": "LOCAL", "m1": "NONE"}
    finally:
        command.upgrade(cfg, "head")
