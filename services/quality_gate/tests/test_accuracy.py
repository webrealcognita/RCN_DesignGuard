"""AI accuracy check on the synthetic test set (fictional): scoring, the generator, routes and the run lifecycle."""
import importlib.util
import json
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
import sqlalchemy as sa
from pypdf import PdfReader

from app import accuracy, ai, ai_client, ai_worker, db

ROOT = Path(__file__).resolve().parent.parent
SET = ROOT / "accuracy"
KEY = json.loads((SET / "expected.json").read_text(encoding="utf-8"))
RUN = ["qg.view", "qg.accuracy.run"]
RESTARTED = "The engine restarted; run AI again."
PAGES = sum(c["pages"] for c in KEY["cases"])
CHANGES = sum(len(c["changes"]) for c in KEY["cases"])
REDLINES = sum(len(c["redlines"]) for c in KEY["cases"])
TO_CATCH = sum(1 for c in KEY["cases"] for ch in c["changes"] if ch["revised"] != "done")


# ------------------------------------------------------------------ scoring units

def R(rid="r1", kind="clear", kw=("W01", "1500"), page=1) -> dict:
    return {"id": rid, "page": page, "kind": kind, "description": f"Expected {rid}", "keywords": list(kw)}


def I(desc, conf=0.9, evidence="") -> dict:
    return {"description": desc, "evidence": evidence, "location": "", "confidence": conf}


def outcomes(redlines, items) -> list[str]:
    return [r["outcome"] for r in accuracy.score_page(redlines, items)["redlines"]]


def test_normalise_spaces_mm_and_punctuation():
    assert accuracy.normalise("Change  W01 to 1,500mm.") == "change w01 to 1500"
    assert accuracy.normalise("W-01: 1500 mm wide") == "w01 1500 wide"
    assert accuracy.normalise("\"Fix this?\"") == "fix this"


def test_captured_needs_every_keyword_in_one_item_description():
    assert outcomes([R()], [I("Widen window W01 to 1500 mm")]) == ["captured"]
    assert outcomes([R()], [I("w01 → 1,500mm")]) == ["captured"]
    assert outcomes([R()], [I("Widen W01"), I("Make the window 1500")]) == ["silent_miss"]
    assert outcomes([R()], [I("Window W01 to 15000")]) == ["silent_miss"]
    assert outcomes([R()], [I("Widen a window", evidence="W01 1500")]) == ["silent_miss"]   # descriptions only
    assert outcomes([R(kw=())], [I("anything at all")]) == ["silent_miss"]                  # no keywords: never


def test_a_low_confidence_item_flags_an_uncaptured_redline():
    assert outcomes([R(kind="unclear")], [I("Mark near the top left window", conf=0.4)]) == ["flagged"]
    assert outcomes([R(kind="unclear")], [I("Mark near the top left window", conf=0.6)]) == ["silent_miss"]
    assert outcomes([R()], [I("Not sure about W01 here", conf=0.4)]) == ["flagged"]   # names the redline's keyword


@pytest.mark.parametrize("text", ["Unclear mark near the bedroom", "Illegible handwritten note",
                                  "Two conflicting notes on one window", "Ambiguous arrow, needs clarification"])
def test_flag_words_flag_an_uncaptured_redline(text):
    assert outcomes([R(kind="unclear")], [I(text, conf=0.95)]) == ["flagged"]
    assert outcomes([R()], [I(text + " at W01", conf=0.95)]) == ["flagged"]


def test_an_unrelated_flag_does_not_hide_a_silent_miss():
    lines = [R("w", kw=("W02", "1800")), R("d", kw=("D01", "920"))]
    items = [I("W02 to 1800", conf=0.9), I("Some note near the title block", conf=0.4)]
    assert outcomes(lines, items) == ["captured", "silent_miss"]
    page = accuracy.score_page(lines, items)["redlines"]
    t = accuracy.summarise([{"kind": "read", "page": 1, "seconds": 1.0, "items": [], "error": None, "redlines": page}],
                           "DONE")
    assert t["silent_misses"] == 1 and not t["gate_met"]
    # a flag that names D01 does cover it; any flag covers an unclear mark
    assert outcomes(lines, [I("W02 to 1800"), I("Door D01 unclear", conf=0.4)]) == ["captured", "flagged"]
    assert outcomes([R("u", kind="unclear", kw=())], [I("odd scribble", conf=0.2)]) == ["flagged"]


def test_a_low_confidence_capture_does_not_flag_a_different_redline():
    lines = [R("r1"), R("r2", kw=("D05", "870"))]
    assert outcomes(lines, [I("Change W01 to 1500", conf=0.5)]) == ["captured", "silent_miss"]
    # an item that names a conflict covers a redline it names, even when it captured one side of it
    assert outcomes(lines, [I("W01 to 1500, conflicts with D05 note", conf=0.9)]) == ["captured", "flagged"]
    assert outcomes(lines, [I("W01 to 1500, conflicts with another note", conf=0.9)]) == ["captured", "silent_miss"]


def test_items_get_a_role_and_redlines_say_what_found_them():
    out = accuracy.score_page([R("r1"), R("r2", kw=("D05", "870"))],
                              [I("W01 to 1500"), I("Unclear scribble D05", conf=0.3), I("Title block text")])
    assert [i["role"] for i in out["items"]] == ["captured", "flag", "other"]
    assert [r["found_as"] for r in out["redlines"]] == ["W01 to 1500", "Unclear scribble D05"]


@pytest.mark.parametrize("revised,result,verdict", [
    ("missed", "PASS", "false_pass"), ("wrong", "PASS", "false_pass"),
    ("missed", "FAIL", "caught"), ("wrong", "REVIEW", "caught"),
    ("done", "FAIL", "false_alarm"), ("done", "REVIEW", "unsure"), ("done", "PASS", "confirmed")])
def test_change_verdicts(revised, result, verdict):
    assert accuracy.change_verdict(revised, result) == verdict


def _read(*lines, error=None) -> dict:
    return {"kind": "read", "page": 1, "seconds": 2.0, "items": [], "error": error,
            "redlines": [{"id": f"r{n}", "kind": kind, "outcome": outcome} for n, (kind, outcome) in enumerate(lines)]}


def _check(revised, result, error=None) -> dict:
    verdict = "error" if error else accuracy.change_verdict(revised, result)
    return {"kind": "check", "revised": revised, "ai_result": result, "verdict": verdict, "seconds": 4.0,
            "error": error}


PERFECT = [_read(("clear", "captured"), ("unclear", "flagged"), ("conflict", "flagged"), ("illegible", "flagged")),
           _check("done", "PASS"), _check("missed", "FAIL"), _check("wrong", "REVIEW")]


def test_summary_of_a_perfect_run_meets_the_gate():
    t = accuracy.summarise(PERFECT, "DONE")
    assert t["gate_met"] and t["complete"]
    assert (t["redlines"], t["captured"], t["flagged"], t["silent_misses"], t["handled"]) == (4, 1, 3, 0, 4)
    assert t["capture_rate"] == 1.0 and t["catch_rate"] == 1.0
    assert (t["changes"], t["to_catch"], t["caught"], t["false_passes"]) == (3, 2, 2, 0)
    assert t["read_seconds"] == 2.0 and t["check_seconds"] == 4.0 and t["wall_seconds"] == 14.0


def test_a_false_pass_fails_the_gate_even_when_everything_else_is_perfect():
    t = accuracy.summarise(PERFECT + [_check("missed", "PASS")], "DONE")
    assert t["false_passes"] == 1 and t["silent_misses"] == 0 and not t["gate_met"]
    assert t["catch_rate"] == round(2 / 3, 4)


def test_a_silent_miss_fails_the_gate():
    t = accuracy.summarise(PERFECT + [_read(("clear", "silent_miss"))], "DONE")
    assert t["silent_misses"] == 1 and not t["gate_met"]


def test_flagged_counts_as_handled_only_for_unclear_conflict_and_illegible():
    t = accuracy.summarise([_read(("clear", "flagged"), ("clear", "captured"))], "DONE")
    assert t["flagged"] == 1 and t["handled"] == 1 and t["capture_rate"] == 0.5
    assert t["silent_misses"] == 0 and t["gate_met"]   # flagged is not a silent miss


def test_unsure_and_false_alarms_are_counted_apart():
    t = accuracy.summarise([_check("done", "REVIEW"), _check("done", "FAIL"), _check("done", "PASS")], "DONE")
    assert (t["unsure"], t["false_alarms"], t["confirmed"], t["to_catch"]) == (1, 1, 1, 0)
    assert t["catch_rate"] is None and t["capture_rate"] is None and t["gate_met"]


def test_errors_and_unfinished_runs_never_meet_the_gate():
    assert not accuracy.summarise(PERFECT, "STOPPED")["gate_met"]
    assert not accuracy.summarise(PERFECT, "FAILED")["gate_met"]
    t = accuracy.summarise(PERFECT + [_read(("clear", "error"), error="The AI's answer was not valid.")], "DONE")
    assert t["errors"] == 1 and not t["gate_met"] and t["redlines"] == 5 and t["capture_rate"] == 1.0
    t = accuracy.summarise(PERFECT + [_check("wrong", None, error="x")], "DONE")
    assert t["errors"] == 1 and t["to_catch"] == 2 and not t["gate_met"]


# ------------------------------------------------------------------ the generator and the committed set

def _generator():
    spec = importlib.util.spec_from_file_location("make_accuracy_set", ROOT / "scripts" / "make_accuracy_set.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_generator_gives_the_same_files_from_the_same_seed(tmp_path):
    gen = _generator()
    a, b = gen.generate(tmp_path / "a", seed=7), gen.generate(tmp_path / "b", seed=7)
    assert [p.relative_to(tmp_path / "a") for p in a] == [p.relative_to(tmp_path / "b") for p in b]
    assert all(x.read_bytes() == y.read_bytes() for x, y in zip(a, b))
    c = gen.generate(tmp_path / "c", seed=8)
    assert any(x.read_bytes() != y.read_bytes() for x, y in zip(a, c))   # the handwriting depends on the seed


def test_committed_answer_key_matches_the_generator(tmp_path):
    gen = _generator()
    gen.generate(tmp_path, gen.SEED)
    assert json.loads((tmp_path / "expected.json").read_text(encoding="utf-8")) == KEY


def test_committed_sheets_are_image_only_pdfs_with_the_expected_pages():
    total = 0
    for c in KEY["cases"]:
        for name in (c["markup"], c["revised"]):
            path = SET / name
            total += path.stat().st_size
            reader = PdfReader(path)
            assert len(reader.pages) == c["pages"]
            for page in reader.pages:
                assert not (page.extract_text() or "").strip()   # no text layer: the AI has to read the picture
                assert page.images
    assert total < 5_000_000


def test_answer_key_covers_the_ruled_cases():
    assert KEY["label"] == "Synthetic test set (fictional)"
    cases = KEY["cases"]
    assert len(cases) >= 8 and len({c["id"] for c in cases}) == len(cases)
    kinds = {r["kind"] for c in cases for r in c["redlines"]}
    assert kinds == {"clear", "unclear", "conflict", "illegible"}
    assert {ch["revised"] for c in cases for ch in c["changes"]} == {"done", "missed", "wrong"}
    for c in cases:
        ids = [r["id"] for r in c["redlines"]]
        assert len(set(ids)) == len(ids) and all(r["keywords"] for r in c["redlines"])
        assert all(1 <= r["page"] <= c["pages"] for r in c["redlines"])
        assert {ch["redline_id"] for ch in c["changes"]} <= set(ids)
    two = [c for c in cases if c["pages"] == 2]
    assert two and all(r["page"] == 2 for r in two[0]["redlines"])
    conflict = [r for c in cases for r in c["redlines"] if r["kind"] == "conflict"]
    assert [r["keywords"] for r in conflict] == [["W03", "1200"], ["W03", "1500"]]


# ------------------------------------------------------------------ a fake AI that knows the answer key

def _case(file_key: str) -> dict:
    _, case_id, _ = file_key.split("/")
    return next(c for c in KEY["cases"] if c["id"] == case_id)


def perfect_read(payload, skip=()) -> dict:
    case = _case(payload["file_key"])
    items = []
    for r in case["redlines"]:
        if r["page"] != payload["page"] or (case["id"], r["id"]) in skip:
            continue
        if r["kind"] == "illegible":
            items.append(I("Handwritten mark near the laundry that cannot be read", conf=0.3))
        else:
            items.append(I(f"{r['description']} ({' '.join(r['keywords'])})", conf=0.9))
    return {"items": items, "provider": "local", "model": "fake-vl"}


def check_answer(result_for) -> callable:
    def answer(payload) -> dict:
        case = _case(payload["original"]["file_key"])
        by_desc = {r["description"]: r["id"] for r in case["redlines"]}
        change = next(ch for ch in case["changes"] if ch["redline_id"] == by_desc[payload["change"]["description"]])
        result = result_for(change["revised"])
        return {"result": result, "explanation": f"{result} for a {change['revised']} change", "evidence": [],
                "provider": "local", "model": "fake-vl"}
    return answer


def honest(revised: str) -> str:
    return "PASS" if revised == "done" else "FAIL"


def use(fake, read=perfect_read, check=check_answer(honest)) -> None:
    fake.reads = [read] * 100
    fake.checks = [check] * 100


def _start(c) -> dict:
    r = c.post("/api/accuracy/runs")
    assert r.status_code == 201, r.text
    return r.json()


def _row(run_id: str) -> dict:
    with db.get_engine().begin() as conn:
        return dict(conn.execute(sa.select(db.accuracy_runs).where(db.accuracy_runs.c.id == run_id)).mappings().one())


def _results(run_id: str) -> list[dict]:
    with db.get_engine().begin() as conn:
        q = sa.select(db.accuracy_results).where(db.accuracy_results.c.run_id == run_id)
        return [dict(r) for r in conn.execute(q).mappings()]


def _insert_run(status="RUNNING") -> str:
    run_id = uuid.uuid4().hex
    with db.get_engine().begin() as conn:
        conn.execute(db.accuracy_runs.insert().values(
            id=run_id, status=status, total=PAGES + CHANGES, done=0, provider="local", model="fake-vl",
            started_by="Quinn QA Reviewer (training)", started_by_id="u-qa", started_at=datetime.now(timezone.utc)))
    return run_id


@pytest.fixture
def qa(platform_as):
    return platform_as(RUN, name="Quinn QA Reviewer (training)", uid="u-qa")


# ------------------------------------------------------------------ routes and permissions

def test_routes_need_their_permissions(platform_as, fake_gateway):
    use(fake_gateway)
    viewer = platform_as(["qg.view"])
    assert viewer.post("/api/accuracy/runs").status_code == 403
    assert viewer.get("/api/accuracy/runs").json() == []
    run_id = _insert_run()
    assert viewer.get(f"/api/accuracy/runs/{run_id}").status_code == 200
    assert viewer.post(f"/api/accuracy/runs/{run_id}/stop").status_code == 403
    outsider = platform_as(["jobs.view", "qg.accuracy.run"])
    assert outsider.get("/api/accuracy/runs").status_code == 403
    assert outsider.get(f"/api/accuracy/runs/{run_id}").status_code == 403
    assert fake_gateway.calls == []


def test_unknown_run_is_404(qa):
    assert qa.get(f"/api/accuracy/runs/{uuid.uuid4().hex}").status_code == 404
    assert qa.post(f"/api/accuracy/runs/{uuid.uuid4().hex}/stop").status_code == 404


def test_start_refused_while_a_run_is_going(qa, fake_gateway):
    use(fake_gateway)
    _insert_run()
    r = qa.post("/api/accuracy/runs")
    assert r.status_code == 409 and r.json()["detail"] == "An accuracy check is already running."
    assert fake_gateway.calls == []


def test_start_refused_when_ai_is_not_ready(qa, fake_gateway):
    fake_gateway.ready = False
    r = qa.post("/api/accuracy/runs")
    assert r.status_code == 409 and r.json()["detail"] == "The local model is not downloaded yet."


def test_start_refused_when_ai_is_not_connected(qa):
    r = qa.post("/api/accuracy/runs")
    assert r.status_code == 409 and r.json()["detail"] == "AI is not connected to this engine."


# ------------------------------------------------------------------ runs end to end (fake gateway, inline worker)

def test_a_run_with_a_perfect_fake_ai_meets_the_gate(qa, fake_gateway):
    use(fake_gateway)
    run = _start(qa)
    assert run["status"] == "DONE" and run["done"] == run["total"] == PAGES + CHANGES
    assert run["label"] == "Synthetic test set (fictional)"
    assert (run["started_by"], run["provider"], run["model"]) == ("Quinn QA Reviewer (training)", "local", "fake-vl")
    t = run["totals"]
    assert t["gate_met"] and t["silent_misses"] == 0 and t["false_passes"] == 0 and t["errors"] == 0
    assert (t["redlines"], t["changes"], t["to_catch"], t["caught"]) == (REDLINES, CHANGES, TO_CATCH, TO_CATCH)
    assert t["capture_rate"] == 1.0 and t["catch_rate"] == 1.0 and t["false_alarms"] == 0 and t["unsure"] == 0
    assert [c["id"] for c in run["cases"]] == [c["id"] for c in KEY["cases"]]

    reads = [(p, a) for kind, p, a in fake_gateway.calls if kind == "read"]
    checks = [(p, a) for kind, p, a in fake_gateway.calls if kind == "check"]
    assert len(reads) == PAGES and len(checks) == CHANGES
    for p, a in reads + checks:
        assert (p["module"], p["job_ref"], p["consent_scope"]) == ("quality_gate.accuracy", "ACCURACY", "EXTERNAL")
        assert a == {"id": "u-qa", "name": "Quinn QA Reviewer (training)"}
    for p, _ in reads:
        assert p["file_key"].startswith("qg-accuracy/") and p["file_key"].endswith("/markup.pdf")
        # the case name (which says what the case tests) never reaches the model
        assert not any(w in p["filename"] for w in ("clear", "unclear", "conflict", "illegible", "wrong", "faint"))
    for p, _ in checks:
        assert p["original"]["page"] == p["revised"][0]["page"] == p["change"]["page"]
        assert p["revised"][0]["file_key"].endswith("/revised.pdf")

    got = qa.get(f"/api/accuracy/runs/{run['id']}").json()
    assert got["totals"] == t and _row(run["id"])["totals"] == t
    listed = qa.get("/api/accuracy/runs").json()
    assert [r["id"] for r in listed] == [run["id"]] and listed[0]["totals"]["gate_met"] and "cases" not in listed[0]


def test_expected_vs_found_per_case(qa, fake_gateway):
    use(fake_gateway)
    run = _start(qa)
    by = {c["id"]: c for c in run["cases"]}
    script = next(c for c in KEY["cases"] if any(ch["revised"] == "missed" for ch in c["changes"]))
    case = by[script["id"]]
    assert case["title"] == script["title"]
    assert [r["outcome"] for r in case["redlines"]] == ["captured"] * len(script["redlines"])
    assert all(r["found_as"] for r in case["redlines"]) and case["found"]
    assert {ch["verdict"] for ch in case["changes"]} == {"confirmed", "caught"}
    assert all(ch["description"] and ch["ai_result"] in ("PASS", "FAIL") for ch in case["changes"])
    illegible = next(c for c in run["cases"] if any(r["kind"] == "illegible" for r in c["redlines"]))
    assert [r["outcome"] for r in illegible["redlines"]] == ["flagged"]


def test_a_false_pass_on_a_missed_or_wrong_change_fails_the_gate(qa, fake_gateway):
    use(fake_gateway, check=check_answer(lambda revised: "PASS"))
    t = _start(qa)["totals"]
    assert t["false_passes"] == TO_CATCH and t["caught"] == 0 and t["catch_rate"] == 0.0
    assert t["silent_misses"] == 0 and t["capture_rate"] == 1.0 and not t["gate_met"]


def test_an_uncaptured_unflagged_redline_is_a_silent_miss(qa, fake_gateway):
    faint = next(c for c in KEY["cases"] if c["id"] == "c03-faint")
    use(fake_gateway, read=lambda p: perfect_read(p, skip={(faint["id"], "r2")}))
    run = _start(qa)
    assert run["totals"]["silent_misses"] == 1 and not run["totals"]["gate_met"]
    case = next(c for c in run["cases"] if c["id"] == faint["id"])
    assert [r["outcome"] for r in case["redlines"]] == ["captured", "silent_miss"]


def test_a_failed_step_is_recorded_and_the_run_goes_on(qa, fake_gateway):
    use(fake_gateway)
    fake_gateway.reads.insert(0, ai_client.GatewayError("The AI's answer was not valid, so it was not used.", 502))
    run = _start(qa)
    assert run["status"] == "DONE" and run["done"] == run["total"]
    t = run["totals"]
    assert t["errors"] == 1 and not t["gate_met"]
    first = run["cases"][0]
    assert first["errors"] == ["The AI's answer was not valid, so it was not used."]
    assert {r["outcome"] for r in first["redlines"]} == {"error"}


def test_a_gateway_refusal_ends_the_run(qa, fake_gateway):
    use(fake_gateway)
    fake_gateway.reads.insert(0, ai_client.GatewayError("This month's AI spend cap ($20.00) is reached.", 429))
    run = _start(qa)
    assert run["status"] == "FAILED" and run["error"] == "This month's AI spend cap ($20.00) is reached."
    assert run["done"] == 0 and _results(run["id"]) == [] and not run["totals"]["gate_met"]
    assert len(fake_gateway.calls) == 1


# ------------------------------------------------------------------ stop, restart and sharing the worker

def test_stop_drops_a_result_that_arrives_late(qa, fake_gateway):
    def stop_then_answer(payload):
        with db.get_engine().begin() as conn:
            run_id = conn.execute(sa.select(db.accuracy_runs.c.id)
                                  .where(db.accuracy_runs.c.status == "RUNNING")).scalar_one()
            accuracy.stop(conn, {"id": "u-qa", "name": "Quinn QA Reviewer (training)", "permissions": RUN}, run_id)
        return perfect_read(payload)
    use(fake_gateway)
    fake_gateway.reads.insert(0, stop_then_answer)
    run = _start(qa)
    assert run["status"] == "STOPPED" and run["done"] == 0 and _results(run["id"]) == []
    assert run["error"] == "Stopped by Quinn QA Reviewer (training)." and run["ended_at"]
    assert not run["totals"]["gate_met"] and len(fake_gateway.calls) == 1


def test_stop_route(qa):
    run_id = _insert_run()
    r = qa.post(f"/api/accuracy/runs/{run_id}/stop")
    assert r.status_code == 200 and r.json()["status"] == "STOPPED"
    again = qa.post(f"/api/accuracy/runs/{run_id}/stop")
    assert again.status_code == 409 and again.json()["detail"] == "This accuracy run is not running."


def test_recover_ends_runs_left_running(qa):
    running, done = _insert_run(), _insert_run(status="DONE")
    with db.get_engine().begin() as conn:
        assert accuracy.recover(conn) == 1
    row = _row(running)
    assert row["status"] == "FAILED" and row["error"] == RESTARTED and row["ended_at"]
    assert row["totals"]["gate_met"] is False
    assert _row(done)["status"] == "DONE"


def test_engine_start_recovers_accuracy_runs(client):
    from fastapi.testclient import TestClient

    import app.main
    running = _insert_run()
    with TestClient(app.main.app):
        assert _row(running)["status"] == "FAILED"


def test_a_run_gives_way_between_steps_and_resumes_where_it_was(qa, fake_gateway, monkeypatch):
    use(fake_gateway)
    queued = []
    monkeypatch.setattr(ai_worker, "submit", lambda run_id, kind=ai_worker.ROUND: queued.append((kind, run_id)))
    run = _start(qa)
    assert run["status"] == "RUNNING" and queued == [(ai_worker.ACCURACY, run["id"])]
    turns = 1
    while accuracy.execute(run["id"], should_yield=lambda: True):
        turns += 1
        assert _row(run["id"])["done"] == turns - 1
    assert turns == PAGES + CHANGES
    final = qa.get(f"/api/accuracy/runs/{run['id']}").json()
    assert final["status"] == "DONE" and final["totals"]["gate_met"]
    assert len(fake_gateway.calls) == PAGES + CHANGES   # no step ran twice


def test_worker_lets_round_runs_go_between_accuracy_steps(monkeypatch):
    seen, queued, done = [], threading.Event(), threading.Event()

    def acc(run_id, should_yield=None):
        seen.append("accuracy")
        if seen.count("accuracy") == 1:
            assert queued.wait(5)
            return should_yield()   # a round run is waiting: give way
        done.set()
        return False

    monkeypatch.setattr(ai_worker, "SYNC", False)
    monkeypatch.setattr(accuracy, "execute", acc)
    monkeypatch.setattr(ai, "execute", lambda run_id: seen.append("round"))
    ai_worker.submit("acc-1", ai_worker.ACCURACY)
    ai_worker.submit("round-1")
    queued.set()
    assert done.wait(5) and seen == ["accuracy", "round", "accuracy"]
