from datetime import date, timedelta

import pytest

from app import collect, store

TODAY = date.today()
OLD = (TODAY - timedelta(days=400)).isoformat()
RECENT = (TODAY - timedelta(days=10)).isoformat()

DG_RULES = [
    {"id": "NSW-H-01", "library_id": "NSW", "title": "Maximum building height", "layer": "state", "library": "NSW",
     "library_status": "draft", "validated": True, "validated_by": "Val Reviewer", "validated_on": RECENT,
     "clause": "Codes SEPP 3.10", "source": "Codes SEPP 2008", "edition": "2026-12-04", "last_verified_on": RECENT,
     "stale": False, "archived": False, "value": 8.5},
    {"id": "NSW-H-02", "library_id": "NSW", "title": "Front setback", "layer": "state", "library": "NSW",
     "library_status": "draft", "validated": False, "clause": "Codes SEPP 3.12", "stale": False, "archived": False},
    {"id": "NSW-H-03", "library_id": "NSW", "title": "Old rule", "layer": "state", "library": "NSW",
     "library_status": "draft", "validated": True, "stale": True, "stale_reason": "Source superseded",
     "archived": False},
    {"id": "SCC-H-01", "library_id": "sample-city-council", "title": "Maximum building height", "layer": "council",
     "library": "Sample City Council (fictional training)", "library_status": "training", "validated": True,
     "stale": False, "archived": False},
    {"id": "DB-01", "library_id": "demo-builder", "title": "Revision shown in title block", "layer": "client",
     "library": "Demo Builder Co", "library_status": "validated", "validated": True, "stale": False,
     "archived": False},
]
DG_SOURCES = [
    {"id": "codes-sepp", "title": "Codes SEPP 2008", "issuer": "NSW Government", "jurisdiction": "NSW",
     "edition": "2026-12-04", "status": "current", "checked_on": RECENT, "checked_by": "Val Reviewer",
     "rule_count": 3},
    {"id": "old-code", "title": "Old code", "issuer": "X", "jurisdiction": "VIC", "edition": "1", "status": "current",
     "checked_on": OLD},
]
DG_GUIDES = [{"id": "g1", "name": "Sample Estate Guide", "authority": "estate", "state": "VIC", "edition": 2,
              "published_on": None, "decided": 3, "cells": 10, "rows": 5}]
QG_KB = [
    {"id": "k1", "kind": "CLIENT_STANDARD", "client": "Acme Homes", "region": "VIC", "title": "Title block layout",
     "body": "Acme wants the revision cloud on every changed sheet.", "source": "Acme drafting manual v3",
     "owner": "Team Leader", "version": 2, "review_due": (TODAY + timedelta(days=100)).isoformat(),
     "state": "REVIEWED", "reviewed_by": "Quinn QA"},
    {"id": "k2", "kind": "CLIENT_STANDARD", "client": "Bolt Builders", "region": "VIC", "title": "Bolt title block",
     "body": "Bolt wants the revision table top right.", "source": "Bolt standard", "state": "REVIEWED"},
    {"id": "k3", "kind": "HISTORICAL_ERROR", "client": None, "region": None, "title": "Missed setback dimension",
     "body": "Setback dimension missing on site plan.", "source": "QA round", "state": "DRAFT"},
    {"id": "k4", "kind": "INTERNAL_PROCEDURE", "client": None, "region": None, "title": "Revision procedure",
     "body": "Every revision gets a cloud and a table entry.", "source": "QA/QC manual", "state": "OVERDUE"},
]
EST_LIBS = [
    {"id": "r1", "client": "Acme Homes", "region": "VIC", "effective_date": RECENT, "status": "REVIEWED",
     "version": 3, "reviewed_by": "Eve Estimator", "missing": []},
    {"id": "r2", "client": "Bolt Builders", "region": "NSW", "effective_date": OLD, "status": "REVIEWED",
     "version": 1, "missing": []},
]


L2H_RANGES = [
    {"id": "c1", "name": "Acme range", "client": "Acme Homes", "training": False, "status": "REVIEWED", "version": 2,
     "reviewed_by": "Pat Product", "designs": 12},
    {"id": "c2", "name": "RCN demo range (fictional)", "client": "", "training": True, "status": "DRAFT", "version": 1,
     "designs": 5},
]


def _fake_fetch(fail=()):
    def fetch(module):
        if module in fail:
            raise collect.ModuleError("not reachable (ConnectError)")
        if module == "designguard":
            return ([collect.rule_entry(r, TODAY) for r in DG_RULES]
                    + [collect.source_entry(s, TODAY) for s in DG_SOURCES]
                    + [collect.guide_entry(g) for g in DG_GUIDES])
        if module == "quality_gate":
            return [collect.kb_entry(k) for k in QG_KB]
        if module == "land_to_home":
            return [collect.product_range_entry(c) for c in L2H_RANGES]
        return [collect.rate_library_entry(lib, TODAY) for lib in EST_LIBS]
    return fetch


@pytest.fixture
def synced(monkeypatch):
    monkeypatch.setattr(collect, "fetch", _fake_fetch())
    store.sync("Test")


def _status(eid):
    return store.get(eid)["status"]


def test_one_review_status_for_every_module(synced):
    assert _status("designguard:rule:NSW/NSW-H-01") == "REVIEWED"
    assert _status("designguard:rule:NSW/NSW-H-02") == "DRAFT"
    assert _status("designguard:rule:NSW/NSW-H-03") == "STALE"
    # Fictional training rules are never fact, even though their library counts them as validated.
    e = store.get("designguard:rule:sample-city-council/SCC-H-01")
    assert e["status"] == "DRAFT" and "Fictional" in e["status_note"]
    assert store.get("designguard:rule:demo-builder/DB-01")["client"] == "Demo Builder Co"
    assert _status("designguard:source:codes-sepp") == "REVIEWED"
    assert _status("designguard:source:old-code") == "STALE"
    assert store.get("designguard:guide:g1")["status_note"] == "Unreviewed: 3 of 10 figures decided"
    assert _status("quality_gate:knowledge:k4") == "STALE"
    assert store.get("quality_gate:knowledge:k4")["category"] == "workflow"
    assert store.get("quality_gate:knowledge:k1")["category"] == "client"
    assert _status("estimating:rate_library:r1") == "REVIEWED"
    assert _status("estimating:rate_library:r2") == "STALE"
    assert store.get("estimating:rate_library:r1")["link"] == "/estimating/rates/r1"


def test_search_keeps_other_clients_out(synced):
    acme = store.search("title block", client="acme homes")
    ids = {r["id"] for r in acme["results"]}
    assert "quality_gate:knowledge:k1" in ids
    assert "quality_gate:knowledge:k2" not in ids          # another client's standard
    browse = store.search("title block")
    assert {"quality_gate:knowledge:k1", "quality_gate:knowledge:k2"} <= {r["id"] for r in browse["results"]}
    # Stemming and codes: "setbacks" finds "setback"; a rule code finds its rule.
    assert "quality_gate:knowledge:k3" in {r["id"] for r in store.search("setbacks")["results"]}
    assert store.search("SCC-H-01")["results"][0]["id"] == "designguard:rule:sample-city-council/SCC-H-01"
    assert store.search(None, status="STALE")["total"] == 4   # rule, source, procedure, rate library


def test_ai_context_is_reviewed_and_client_scoped(synced):
    ctx = store.context("Acme Homes", "VIC")
    ids = {e["id"] for e in ctx["entries"]}
    assert "quality_gate:knowledge:k1" in ids and "estimating:rate_library:r1" in ids
    assert "quality_gate:knowledge:k2" not in ids                     # other client
    assert "designguard:rule:NSW/NSW-H-01" not in ids                 # other state
    assert "quality_gate:knowledge:k3" not in ids                     # draft
    assert "designguard:rule:sample-city-council/SCC-H-01" not in ids  # fictional
    assert all(e["source"] for e in ctx["entries"])
    no_client = {e["id"] for e in store.context(None, "NSW")["entries"]}
    assert "designguard:rule:NSW/NSW-H-01" in no_client
    assert not any(i.startswith("estimating:") or i.endswith("k1") for i in no_client)


def test_a_failed_module_keeps_its_last_entries(monkeypatch, synced):
    monkeypatch.setattr(collect, "fetch", _fake_fetch(fail=("quality_gate",)))
    out = store.sync("Test")
    assert out["results"]["quality_gate"] == {"ok": False, "error": "not reachable (ConnectError)"}
    assert store.get("quality_gate:knowledge:k1") is not None
    mods = {m["module"]: m for m in store.overview()["modules"]}
    assert mods["quality_gate"]["error"] and mods["quality_gate"]["entries"] == 4
    assert mods["estimating"]["error"] is None and mods["estimating"]["entries"] == 2


def test_overview_counts(synced):
    o = store.overview()
    assert o["by_kind"]["KNOWLEDGE"] == {"REVIEWED": 2, "DRAFT": 1, "STALE": 1, "RETIRED": 0}
    assert [c["client"] for c in o["clients"]] == ["Acme Homes", "Bolt Builders", "Demo Builder Co"]
    assert o["last_run"]["started_by"] == "Test"


def test_not_connected_module_is_reported():
    out = store.sync("Test", ("designguard",))
    assert out["results"]["designguard"] == {"ok": False, "error": "not connected"}


def test_api_permissions_and_filters(as_user, monkeypatch, synced):
    viewer = as_user(("intel.view", "qg.view", "designguard.view", "designguard.library.view", "est.view"))
    r = viewer.get("/api/search", params={"q": "title block", "client": "Acme Homes"})
    assert r.status_code == 200 and r.json()["total"] >= 1
    assert viewer.get("/api/search", params={"status": "MAYBE"}).status_code == 422
    assert viewer.get("/api/entries/quality_gate:knowledge:k1").json()["title"] == "Title block layout"
    assert viewer.get("/api/entries/nope").status_code == 404
    assert viewer.get("/api/context", params={"client": "Acme Homes"}).status_code == 200
    assert viewer.post("/api/sync").status_code == 403
    assert as_user(("qg.view",)).get("/api/overview").status_code == 403
    assert as_user(("intel.view",)).get("/api/search").json()["total"] == 0

    import app.main
    monkeypatch.setattr(collect, "fetch", _fake_fetch())
    r = as_user().post("/api/sync")
    assert r.status_code == 202 and r.json()["started"] is True
    app.main._thread.join(10)
    assert as_user().get("/api/overview").json()["last_run"]["started_by"] == "Riley Reviewer (training)"


def test_people_see_only_modules_they_can_open(as_user, synced):
    estimator = as_user(("intel.view", "est.view", "designguard.view"))
    kinds = {r["kind"] for r in estimator.get("/api/search", params={"limit": 100}).json()["results"]}
    assert kinds == {"RATE_LIBRARY", "GUIDE"}
    assert estimator.get("/api/entries/quality_gate:knowledge:k1").status_code == 404
    drafter = as_user(("intel.view", "qg.view"))
    assert {c["client"] for c in drafter.get("/api/overview").json()["clients"]} == {"Acme Homes", "Bolt Builders"}
    assert all(e["id"].startswith("quality_gate:")
               for e in drafter.get("/api/context", params={"client": "Acme Homes"}).json()["entries"])


def test_service_token_required(as_user):
    from fastapi.testclient import TestClient

    import app.main
    as_user()   # sets the token
    bare = TestClient(app.main.app)
    assert bare.get("/api/overview").status_code == 401
    assert bare.get("/api/health").status_code == 200


def test_land_to_home_product_ranges(synced):
    assert _status("land_to_home:product_range:c1") == "REVIEWED"
    assert _status("land_to_home:product_range:c2") == "DRAFT", "fictional training range is never fact"
    assert store.get("land_to_home:product_range:c1")["link"] == "/land-to-home/ranges/c1"
    assert ("land_to_home", "PRODUCT_RANGE") in store.visible(["l2h.view"])
    assert ("land_to_home", "PRODUCT_RANGE") not in store.visible(["est.view"])
