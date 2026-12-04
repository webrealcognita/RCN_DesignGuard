"""Activity log: user actions are recorded newest-first; clients may only add sign-in/out events."""
from fastapi.testclient import TestClient

from app.main import app


def test_actions_are_logged_newest_first():
    c = TestClient(app)
    pid = c.post("/api/demo").json()["id"]
    try:
        c.post(f"/api/projects/{pid}/assess")
        feed = c.get("/api/activity").json()
        mine = [e for e in feed if e["project_id"] == pid]
        assert [e["kind"] for e in mine[:2]] == ["assess", "project_created"]
        assert mine[0]["outcome"] == "ACTION_REQUIRED" and mine[0]["actor"] == "Local session"
        assert c.post("/api/activity", json={"kind": "sign_in"}).json()["text"] == "Signed in"
        assert c.post("/api/activity", json={"kind": "assess"}).status_code == 422  # clients cannot forge actions
    finally:
        c.delete(f"/api/projects/{pid}")
    assert c.get("/api/activity").json()[0]["kind"] == "project_deleted"
