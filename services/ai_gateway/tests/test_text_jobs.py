import json

import pytest

from tests.test_jobs import BASE, res, rows

CTX = {"client": "Acme Homes", "region": "WA"}
TASKS = [{"id": "T1", "seq": 1, "page": 1, "source_file": "m.pdf", "description": "Move door secret-text"},
         {"id": "T2", "seq": 2, "page": 2, "source_file": None, "description": "Add window"}]
PLAN = {**BASE, "context": CTX, "pack": {"status": "NO_APPROVED_PACK"}, "tasks": TASKS}
CHECKS = [{"ref": "C1", "description": "Door moved secret-text", "result": "FAIL", "explanation": "no"},
          {"ref": "C2", "description": "Window added", "result": "REVIEW", "explanation": "unsure"},
          {"ref": "C3", "description": "Wall", "result": "PASS", "explanation": "ok"}]
HAND = {**BASE, "context": CTX, "checks": CHECKS}


def rec(tid, **kw):
    return {"task_id": tid, "discipline": "Architectural", "action": "Do it", "acceptance": "Visible on plan",
            "dependencies": [], "clarification": "", "risk": "LOW", **kw}


def plan_out(*recs, questions=()):
    return res({"tasks": list(recs), "scope_questions": list(questions)})


def hand_out(refs=("C1", "C2"), **kw):
    return res({"summary": "Two open.", "risks": [{"check_ref": r, "action": "Fix"} for r in refs],
                "handover": ["Call client"], **kw})


def post_plan(client, fake_provider, out, body=PLAN):
    fake = fake_provider(queue=[out])
    return client.post("/api/jobs/plan-tasks", json=body), fake


def post_hand(client, fake_provider, out, body=HAND):
    fake = fake_provider(queue=[out])
    return client.post("/api/jobs/handover", json=body), fake


def test_plan_tasks_happy_path(client, fake_provider):
    r, fake = post_plan(client, fake_provider, plan_out(rec("T1"), rec("T2", dependencies=["T1"]),
                                                          questions=["Which door?"]))
    assert r.status_code == 200
    j = r.json()
    assert [t["task_id"] for t in j["tasks"]] == ["T1", "T2"]
    assert j["tasks"][1]["dependencies"] == ["T1"] and j["scope_questions"] == ["Which door?"]
    assert j["prompt_version"] == "rcn-qg-ai-1.0" and j["provider"] == "fake" and j["model"] == "fake-1"
    assert fake.calls[0][2] == 0
    (row,) = rows()
    assert row["outcome"] == "ok" and row["pages"] == 0 and row["job"] == "plan-tasks"


@pytest.mark.parametrize("recs", [
    [rec("T1")],                              # missing
    [rec("T1"), rec("T1")],                   # duplicate
    [rec("T1"), rec("T2"), rec("T3")],        # invented id
])
def test_plan_rejects_missing_or_duplicate_task(client, fake_provider, recs):
    r, _ = post_plan(client, fake_provider, plan_out(*recs))
    assert r.status_code == 502
    assert rows()[0]["outcome"] == "error"


@pytest.mark.parametrize("dep", [["T9"], ["T1"]])
def test_plan_rejects_unknown_or_self_dependency(client, fake_provider, dep):
    r, _ = post_plan(client, fake_provider, plan_out(rec("T1", dependencies=dep), rec("T2")))
    assert r.status_code == 502 and rows()[0]["outcome"] == "error"


PLAN3 = {**PLAN, "tasks": TASKS + [{"id": "T3", "seq": 3, "page": 1, "source_file": "m.pdf", "description": "Add wall"}]}


def deps_of(client, fake_provider, *recs):
    r, _ = post_plan(client, fake_provider, plan_out(*recs), body=PLAN3)
    assert r.status_code == 200 and rows()[0]["outcome"] == "ok"
    return {t["task_id"]: t["dependencies"] for t in r.json()["tasks"]}


def test_plan_two_cycle_drops_the_closing_dependency(client, fake_provider):
    # #2 on #3 and #3 on #2: in round order #2 keeps its dependency, #3's closes the loop and is dropped.
    out = deps_of(client, fake_provider, rec("T3", dependencies=["T2", "T1"]), rec("T1"), rec("T2", dependencies=["T3"]))
    assert out == {"T1": [], "T2": ["T3"], "T3": ["T1"]}


def test_plan_three_cycle_drops_only_the_closing_dependency(client, fake_provider):
    out = deps_of(client, fake_provider, rec("T1", dependencies=["T2"]), rec("T2", dependencies=["T3"]),
                  rec("T3", dependencies=["T1"]))
    assert out == {"T1": ["T2"], "T2": ["T3"], "T3": []}


def test_plan_without_a_loop_keeps_every_dependency(client, fake_provider):
    out = deps_of(client, fake_provider, rec("T1"), rec("T2", dependencies=["T1"]),
                  rec("T3", dependencies=["T2", "T1"]))
    assert out == {"T1": [], "T2": ["T1"], "T3": ["T2", "T1"]}


@pytest.mark.parametrize("field", ["action", "acceptance"])
def test_plan_rejects_blank_action_or_acceptance(client, fake_provider, field):
    r, _ = post_plan(client, fake_provider, plan_out(rec("T1", **{field: "   "}), rec("T2")))
    assert r.status_code == 502


def test_plan_caps_and_trims_text(client, fake_provider):
    big = "x" * 3000
    out = plan_out(rec("T1", discipline="  " + big, action=big, acceptance=big, clarification=big),
                   rec("T2", dependencies=["T1", "T1"]), questions=[big] * 30)
    j = post_plan(client, fake_provider, out)[0].json()
    t = j["tasks"][0]
    assert len(t["discipline"]) == 60 and len(t["action"]) == 1000
    assert len(t["acceptance"]) == 1000 and len(t["clarification"]) == 1000
    assert j["tasks"][1]["dependencies"] == ["T1"]
    assert len(j["scope_questions"]) == 20 and all(len(q) == 500 for q in j["scope_questions"])


@pytest.mark.parametrize("filler", [
    "No ambiguity or missing information.", "None", "None needed.", "N/A", "n/a", "-", "—",
    "No questions.", "No clarification needed", "No further questions at this stage.", "Nil",
    "No", "no.", "Not applicable", "Nothing to clarify.",
])
def test_plan_drops_placeholder_questions(client, fake_provider, filler):
    out = plan_out(rec("T1", clarification=filler), rec("T2", clarification="Which window size?"),
                   questions=[filler, "Confirm the garage door width?"])
    j = post_plan(client, fake_provider, out)[0].json()
    assert [t["clarification"] for t in j["tasks"]] == ["", "Which window size?"]
    assert j["scope_questions"] == ["Confirm the garage door width?"]


@pytest.mark.parametrize("real", [
    "No dimension is given for the new window: confirm the width.",
    "No ambiguity on the door, but is the window sill height kept?",
    "Nonetheless, confirm the porch depth.",
    "No questions about the door; confirm the sill height on the window.",
])
def test_plan_keeps_real_questions(client, fake_provider, real):
    j = post_plan(client, fake_provider, plan_out(rec("T1", clarification=real), rec("T2"), questions=[real]))[0].json()
    assert j["tasks"][0]["clarification"] == real and j["scope_questions"] == [real]


@pytest.mark.parametrize("recs", [
    [rec("T1", dependencies=[["T2"]]), rec("T2")],
    [rec("T1", dependencies=[{"a": 1}]), rec("T2")],
    [rec("T1", dependencies=[5]), rec("T2")],
])
def test_plan_non_string_dependency_is_invalid_and_logged(client, fake_provider, recs):
    r, _ = post_plan(client, fake_provider, plan_out(*recs))
    assert r.status_code == 502 and rows()[0]["outcome"] == "error"


def test_handover_non_string_check_ref_is_invalid_and_logged(client, fake_provider):
    r, _ = post_hand(client, fake_provider, res({"summary": "x", "risks": [
        {"check_ref": ["C1"], "action": "Fix"}, {"check_ref": "C2", "action": "Fix"}], "handover": []}))
    assert r.status_code == 502 and rows()[0]["outcome"] == "error"


def test_handover_blank_action_for_open_check_is_invalid(client, fake_provider):
    r, _ = post_hand(client, fake_provider, res({"summary": "x", "risks": [
        {"check_ref": "C1", "action": "  "}, {"check_ref": "C2", "action": "Fix"}], "handover": []}))
    assert r.status_code == 502 and rows()[0]["outcome"] == "error"


def test_plan_bad_risk_is_invalid(client, fake_provider):
    r, _ = post_plan(client, fake_provider, plan_out(rec("T1", risk="EXTREME"), rec("T2")))
    assert r.status_code == 502


def test_handover_happy_path(client, fake_provider):
    r, fake = post_hand(client, fake_provider, hand_out())
    assert r.status_code == 200
    j = r.json()
    assert j["summary"] == "Two open." and [x["check_ref"] for x in j["risks"]] == ["C1", "C2"]
    assert j["handover"] == ["Call client"] and j["prompt_version"] == "rcn-qg-ai-1.0"
    assert fake.calls[0][2] == 0 and rows()[0]["job"] == "handover"


def test_handover_requires_every_open_check(client, fake_provider):
    r, _ = post_hand(client, fake_provider, hand_out(refs=("C1",)))
    assert r.status_code == 502 and rows()[0]["outcome"] == "error"


def test_handover_rejects_unknown_check_ref(client, fake_provider):
    r, _ = post_hand(client, fake_provider, hand_out(refs=("C1", "C2", "C9")))
    assert r.status_code == 502


def test_handover_request_validation(client, fake_provider):
    fake_provider(queue=[])
    dup = {**HAND, "checks": [CHECKS[0], CHECKS[0]]}
    assert client.post("/api/jobs/handover", json=dup).status_code == 422
    assert client.post("/api/jobs/handover", json={**HAND, "checks": []}).status_code == 422
    assert client.post("/api/jobs/plan-tasks", json={**PLAN, "tasks": []}).status_code == 422
    huge = {**PLAN, "pack": {"status": "APPROVED_PACK", "x": "y" * 20001}}
    assert client.post("/api/jobs/plan-tasks", json=huge).status_code == 422


def test_ai_text_with_compliant_is_invalid_plan(client, fake_provider):
    r, _ = post_plan(client, fake_provider, plan_out(rec("T1", action="This is Compliant."), rec("T2")))
    assert r.status_code == 502
    r, _ = post_plan(client, fake_provider, plan_out(rec("T1"), rec("T2"), questions=["is it compliant?"]))
    assert r.status_code == 502


def test_ai_text_with_compliant_is_invalid_handover(client, fake_provider):
    r, _ = post_hand(client, fake_provider, hand_out(summary="All compliant"))
    assert r.status_code == 502
    r, _ = post_hand(client, fake_provider, res({"summary": "x", "risks": [
        {"check_ref": "C1", "action": "compliant now"}, {"check_ref": "C2", "action": "Fix"}], "handover": []}))
    assert r.status_code == 502


@pytest.mark.parametrize("path,body,out", [
    ("plan-tasks", PLAN, lambda: plan_out(rec("T1"), rec("T2"))),
    ("handover", HAND, lambda: hand_out()),
])
def test_new_jobs_check_consent(client, fake_provider, path, body, out):
    url = f"/api/jobs/{path}"
    fake_provider(queue=[out()])
    assert client.post(url, json={**body, "consent_scope": "NONE"}).status_code == 403
    fake_provider(location="EXTERNAL", queue=[out()])
    assert client.post(url, json=body).status_code == 403
    fake_provider(location="LOCAL", queue=[out()])
    assert client.post(url, json={**body, "consent_scope": "EXTERNAL"}).status_code == 200
    rs = rows()
    assert [r["outcome"] for r in rs] == ["refused", "refused", "ok"]
    assert "secret-text" not in json.dumps([[str(v) for v in r.values()] for r in rs])


def test_new_jobs_off_is_503(client):
    assert client.post("/api/jobs/plan-tasks", json=PLAN).status_code == 503
    assert client.post("/api/jobs/handover", json=HAND).status_code == 503
