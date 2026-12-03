import base64

import pytest
from fastapi.testclient import TestClient

import app.main
from app.service_auth import configured_token, parse_acting_user

TOKEN = "t" * 40
ACTING_USER_FIXTURE = ("eyJpZCI6InUtMSIsIm5hbWUiOiJab8OrIEV4YW1wbGUgKHRyYWluaW5nKSIsInBlcm1pc3Npb25zIjpb"
                       "ImpvYnMudmlldyIsImRlc2lnbmd1YXJkLnZpZXciXX0")


def b64(s: str) -> str:
    return base64.urlsafe_b64encode(s.encode("utf-8")).decode().rstrip("=")


@pytest.fixture
def client():
    return TestClient(app.main.app)


def test_standalone_mode_needs_no_token(client, monkeypatch):
    monkeypatch.delenv("DG_SERVICE_TOKEN", raising=False)
    assert client.get("/api/meta").status_code == 200


def test_token_required_when_configured(client, monkeypatch):
    monkeypatch.setenv("DG_SERVICE_TOKEN", TOKEN)
    r = client.get("/api/meta")
    assert r.status_code == 401
    assert r.json() == {"detail": "Service token required"}
    assert client.get("/api/meta", headers={"X-Service-Token": "wrong"}).status_code == 401
    assert client.get("/api/meta", headers={"X-Service-Token": TOKEN}).status_code == 200


def test_static_ui_not_guarded(client, monkeypatch):
    monkeypatch.setenv("DG_SERVICE_TOKEN", TOKEN)
    assert client.get("/").status_code == 200


def test_fixture_decodes_non_ascii():
    assert parse_acting_user(ACTING_USER_FIXTURE) == {
        "id": "u-1", "name": "Zoë Example (training)", "permissions": ["jobs.view", "designguard.view"]}


def test_none_header_is_none():
    assert parse_acting_user(None) is None


@pytest.mark.parametrize("bad", ["%%%", b64('{"id": 1, "name": "n", "permissions": []}'), b64("[]"),
                                 b64('{"id": "u", "name": "n", "permissions": "x"}'), b64("not json")])
def test_bad_acting_user_rejected(bad):
    with pytest.raises(ValueError):
        parse_acting_user(bad)


def test_bad_acting_user_header_is_400(client, monkeypatch):
    monkeypatch.setenv("DG_SERVICE_TOKEN", TOKEN)
    r = client.get("/api/meta", headers={"X-Service-Token": TOKEN, "X-Acting-User": "%%%"})
    assert r.status_code == 400
    assert r.json() == {"detail": "Bad X-Acting-User header"}


def test_short_token_refused(monkeypatch):
    monkeypatch.setenv("DG_SERVICE_TOKEN", "short")
    with pytest.raises(RuntimeError, match="at least 32"):
        configured_token()
