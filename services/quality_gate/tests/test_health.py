import pytest
import sqlalchemy as sa
from fastapi.testclient import TestClient

from app import db, filestore
from app.main import app


def test_health_standalone(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json() == {"ok": True, "service": "quality_gate", "version": "1.0.0"}


def test_platform_requires_token(monkeypatch):
    monkeypatch.setenv("QG_SERVICE_TOKEN", "p" * 40)
    assert TestClient(app).get("/api/health").status_code == 401


def test_bad_acting_user_is_400(platform_no_user):
    assert platform_no_user.get("/api/health", headers={"X-Acting-User": "%%%"}).status_code == 400


def test_schema_tables_exist():
    names = set(sa.inspect(db.get_engine()).get_table_names(schema="quality_gate"))
    assert {"rounds", "documents", "tasks", "checks", "time_entries", "events", "notifications", "rdms_sync"} <= names


def test_filestore_rejects_escape():
    with pytest.raises(ValueError):
        filestore.path_for("jobs/../x")
