"""Reviewed Realcognita knowledge on plan-tasks and check-change: optional, reference only, capped with the pack."""
import json

import pytest

from app import jobs, prompts
from tests.test_jobs import CHECK, chk, rows
from tests.test_text_jobs import PLAN, plan_out, rec

LINE = ("Reviewed Realcognita knowledge — reference only; never state it as a regulation unless its source is a "
        "regulation.")
ENTRY = {"kind": "HISTORICAL_ERROR", "title": "Door schedule missed", "body": "Update the door schedule with the plan.",
         "source": "QA return log (fictional)", "version": 2}


def _item(n: int, body_len: int = 900) -> dict:
    return {**ENTRY, "title": f"Entry {n}", "body": "b" * body_len, "version": n + 1}


def _size(pack, knowledge) -> int:
    return len(json.dumps(pack)) + (len(json.dumps(knowledge)) if knowledge else 0)


def test_the_reference_only_line_is_word_for_word():
    assert prompts.KNOWLEDGE_LINE == LINE


def test_plan_sends_knowledge_with_the_reference_only_line(client, fake_provider):
    fake = fake_provider(queue=[plan_out(rec("T1"), rec("T2"))])
    r = client.post("/api/jobs/plan-tasks", json={**PLAN, "knowledge": [ENTRY]})
    assert r.status_code == 200, r.text
    prompt = fake.calls[0][1]
    assert LINE in prompt
    data = json.loads(prompt.split("DATA: ", 1)[1])
    assert data["knowledge"] == [ENTRY]
    assert rows()[0]["outcome"] == "ok"


@pytest.mark.parametrize("extra", [{}, {"knowledge": []}])
def test_plan_without_knowledge_is_unchanged(client, fake_provider, extra):
    fake = fake_provider(queue=[plan_out(rec("T1"), rec("T2"))])
    assert client.post("/api/jobs/plan-tasks", json={**PLAN, **extra}).status_code == 200
    prompt = fake.calls[0][1]
    assert "Realcognita knowledge" not in prompt and "knowledge" not in json.loads(prompt.split("DATA: ", 1)[1])
    assert prompt == prompts.plan_prompt(PLAN["context"], PLAN["pack"], PLAN["tasks"])


def test_check_sends_knowledge_in_both_prompts(client, fake_provider):
    fake = fake_provider(queue=[chk("PASS", ["O", "R1"]), chk("PASS", ["O", "R2"])])
    r = client.post("/api/jobs/check-change", json={**CHECK, "knowledge": [ENTRY]})
    assert r.status_code == 200, r.text
    for _, prompt, _ in fake.calls:
        assert LINE in prompt and json.dumps([ENTRY]) in prompt


@pytest.mark.parametrize("extra", [{}, {"knowledge": []}])
def test_check_without_knowledge_is_unchanged(client, fake_provider, extra):
    fake = fake_provider(queue=[chk("PASS", ["O", "R1"]), chk("PASS", ["O", "R2"])])
    assert client.post("/api/jobs/check-change", json={**CHECK, **extra}).status_code == 200
    first, second = (c[1] for c in fake.calls)
    labels = ["O", "R1", "R2"]
    assert first == prompts.check_prompt("Move door", labels) and second == prompts.second_prompt("Move door", labels)
    assert "Realcognita knowledge" not in first + second


@pytest.mark.parametrize("bad", [
    {**ENTRY, "kind": "REGULATION"},
    {**ENTRY, "body": "x" * 1001},
    {**ENTRY, "title": "x" * 201},
    {**ENTRY, "source": ""},
    {**ENTRY, "version": 0},
])
def test_knowledge_entries_are_validated(client, fake_provider, bad):
    fake_provider(queue=[])
    assert client.post("/api/jobs/plan-tasks", json={**PLAN, "knowledge": [bad]}).status_code == 422
    assert client.post("/api/jobs/check-change", json={**CHECK, "knowledge": [bad]}).status_code == 422


def test_at_most_30_entries(client, fake_provider):
    fake_provider(queue=[])
    many = [_item(n, 10) for n in range(31)]
    assert client.post("/api/jobs/check-change", json={**CHECK, "knowledge": many}).status_code == 422


def test_pack_and_knowledge_are_capped_together(client, fake_provider):
    knowledge = [_item(n) for n in range(10)]
    pack = {"status": "APPROVED_PACK", "x": ""}
    pack["x"] = "y" * (jobs.CONTEXT_CAP - _size(pack, knowledge))
    assert _size(pack, knowledge) == jobs.CONTEXT_CAP
    fake_provider(queue=[plan_out(rec("T1"), rec("T2"))])
    assert client.post("/api/jobs/plan-tasks", json={**PLAN, "pack": pack, "knowledge": knowledge}).status_code == 200
    over = {**pack, "x": pack["x"] + "y"}
    r = client.post("/api/jobs/plan-tasks", json={**PLAN, "pack": over, "knowledge": knowledge})
    assert r.status_code == 422 and "20000" in r.text
    # Neither part alone is over the cap: only the two together are.
    assert _size(over, []) < jobs.CONTEXT_CAP and _size({}, knowledge) < jobs.CONTEXT_CAP


def test_check_knowledge_alone_is_capped(client, fake_provider):
    fake_provider(queue=[])
    knowledge = [_item(n, 1000) for n in range(20)]
    assert _size({}, knowledge) > jobs.CONTEXT_CAP
    r = client.post("/api/jobs/check-change", json={**CHECK, "knowledge": knowledge})
    assert r.status_code == 422 and "20000" in r.text
