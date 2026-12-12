"""Pilot success measures: target rules, every measure with no data, normal data and its edge cases, filters,
visibility, the two new inputs (follow-up rounds, the AI instruction rating) and the routes."""
import itertools
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import sqlalchemy as sa

from app import db, measures
from qg_fixtures import create_round, sample

NOW = datetime.now(timezone.utc)
VIEW = ["qg.view"]
DRAFTER = ["qg.view", "qg.draft"]
LEAD = ["qg.view", "qg.lead"]
KEYS = ["no_silent_misses", "redline_capture", "redline_capture_live", "task_accuracy", "qc_catch_rate",
        "false_alarms", "false_alarms_live", "turnaround", "rework_after_issue", "time_capture"]
_round_no = itertools.count(1)


def ago(days: float) -> datetime:
    return NOW - timedelta(days=days)


def _id() -> str:
    return uuid.uuid4().hex


def _insert(table, **values) -> str:
    values.setdefault("id", _id())
    with db.get_engine().begin() as conn:
        conn.execute(table.insert().values(**values))
    return values["id"]


def add_round(status="IN_PROGRESS", client="Demo Homes (fictional)", created=None, **over) -> str:
    created = created or ago(1)
    return _insert(db.rounds, job_ref="A1-0001-26", round_no=next(_round_no), client=client,
                   job_name="Lot 1 Sample Street", region="VIC", client_email="client@example.com", status=status,
                   created_by="Ivy Intake (training)", created_at=created, updated_at=created, **over)


def add_task(rid: str, done=True, done_at=None, ai_rewrite=None) -> str:
    return _insert(db.tasks, round_id=rid, seq=1, source="manual", source_file="markup.pdf", page=1,
                   description="Move door D01", done=done, done_at=(done_at or ago(1)) if done else None,
                   ai_rewrite=ai_rewrite, created_at=ago(2))


def add_entry(rid: str, tid: str, minutes: int | None = 5, stopped=True) -> str:
    return _insert(db.time_entries, round_id=rid, task_id=tid, user_name="Dana Drafter (training)",
                   started_at=ago(1), stopped_at=ago(1) if stopped else None, minutes=minutes)


def add_suggestion(rid: str, status: str, decided=None) -> str:
    return _insert(db.ai_suggestions, round_id=rid, run_id=_id(), source_file="markup.pdf", page=1,
                   description="Move door D01", status=status,
                   decided_at=(decided or ago(1)) if status in ("ADDED", "DISMISSED") else None, created_at=ago(2))


def add_check(rid: str, ai_result: str | None, qa_at=None) -> str:
    return _insert(db.checks, round_id=rid, seq=1, kind="redline_verification", result="REVIEW", title="Change 1",
                   explanation="Compare", ai_result=ai_result, qa_at=qa_at)


def closed_round(opened_days: float, sent_days: float, **over) -> str:
    rid = add_round("CLOSED", created=ago(opened_days), closed_at=ago(sent_days), **over)
    _insert(db.notifications, round_id=rid, kind="client_completion", recipient="client@example.com",
            subject="Done", body="Done", status="SENT", sent_at=ago(sent_days), created_at=ago(sent_days))
    return rid


def add_run(status="DONE", ended=None, **totals) -> str:
    base = {"redlines": 13, "captured": 9, "flagged": 2, "silent_misses": 2, "handled": 10, "capture_rate": None,
            "changes": 9, "to_catch": 2, "caught": 1, "false_passes": 1, "false_alarms": 2, "unsure": 1,
            "confirmed": 4, "catch_rate": 0.5, "errors": 0, "steps": 18, "complete": status == "DONE",
            "gate_met": False}
    ended = ended or NOW
    return _insert(db.accuracy_runs, status=status, total=18, done=18, provider="local", model="fake-vl",
                   totals=base | totals, started_by="Quinn QA Reviewer (training)", started_at=ended - timedelta(hours=1),
                   ended_at=ended)


def get(c, **params) -> dict:
    r = c.get("/api/measures", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def by_key(body: dict) -> dict[str, dict]:
    return {m["key"]: m for m in body["measures"]}


def m(c, key: str, **params) -> dict:
    return by_key(get(c, **params))[key]


# ------------------------------------------------------------------ targets and status (pure)

def M(key: str) -> measures.Measure:
    return measures.BY_KEY[key]


@pytest.mark.parametrize("key,text,number", [
    ("redline_capture", "90%", 90.0), ("redline_capture", "90", 90.0), ("redline_capture", " 87.5 % ", 87.5),
    ("redline_capture", "100%", 100.0), ("redline_capture", "101%", None), ("redline_capture", "90 days", None),
    ("no_silent_misses", "0", 0.0), ("no_silent_misses", "2", 2.0), ("no_silent_misses", "1.5", None),
    ("no_silent_misses", "0%", None), ("turnaround", "5 days", 5.0), ("turnaround", "2.5", 2.5),
    ("turnaround", "1 day", 1.0), ("turnaround", "5%", None), ("task_accuracy", "To agree", None),
    ("task_accuracy", "≥ 90%", None), ("task_accuracy", "", None),
])
def test_target_number(key, text, number):
    assert measures.target_number(M(key), text) == number


def test_clean_target_accepts_one_number_or_words_only():
    assert measures.clean_target(M("redline_capture"), "  95 % ") == "95 %"
    assert measures.clean_target(M("redline_capture"), "Agree with the pilot team") == "Agree with the pilot team"
    for bad in ("", "   ", "x" * 61, "At least 90%", "150%", "90 days"):
        with pytest.raises(measures.Invalid):
            measures.clean_target(M("redline_capture"), bad)
    with pytest.raises(measures.Invalid, match=r"such as 5 days \(lower is better\)"):
        measures.clean_target(M("turnaround"), "under 5 days")


@pytest.mark.parametrize("key,value,target,expected", [
    ("redline_capture", None, "90%", "NO_DATA"),          # no data beats every target
    ("no_silent_misses", None, "0", "NO_DATA"),
    ("redline_capture", 0.95, "To agree", "TO_AGREE"),
    ("redline_capture", 0.9, "90%", "MET"),
    ("redline_capture", 0.8999, "90%", "MET"),            # shown as 90.0%: compared as shown
    ("redline_capture", 0.8949, "90%", "NOT_MET"),
    ("no_silent_misses", 0, "0", "MET"),
    ("no_silent_misses", 1, "0", "NOT_MET"),
    ("false_alarms", 0.1, "10%", "MET"),                  # lower is better
    ("false_alarms", 0.25, "10%", "NOT_MET"),
    ("turnaround", 3.04, "3 days", "MET"),
    ("turnaround", 3.2, "3", "NOT_MET"),
    ("time_capture", 0.0, "0%", "MET"),
])
def test_status(key, value, target, expected):
    assert measures.status(M(key), value, target) == expected


def test_synthetic_figures_from_totals():
    figs = measures.synthetic({"captured": 9, "flagged": 2, "silent_misses": 2, "handled": 10, "to_catch": 2,
                               "caught": 1, "false_alarms": 2, "confirmed": 4, "unsure": 1})
    assert figs["no_silent_misses"] == {"value": 2, "n": 2, "of": 13, "detail": "2 of 13 scored redlines"}
    assert figs["redline_capture"]["value"] == pytest.approx(10 / 13)
    assert figs["qc_catch_rate"]["value"] == 0.5
    assert figs["false_alarms"] == {"value": pytest.approx(2 / 7), "n": 2, "of": 7,
                                    "detail": "2 of 7 done changes called FAIL"}


def test_synthetic_figures_without_a_run_or_without_anything_scored():
    assert all(f == {"value": None, "n": None, "of": None, "detail": measures.NO_RUN}
               for f in measures.synthetic(None).values())
    empty = measures.synthetic({"captured": 0, "flagged": 0, "silent_misses": 0, "handled": 0, "to_catch": 0,
                                "caught": 0, "false_alarms": 0, "confirmed": 0, "unsure": 0})
    assert all(f["value"] is None for f in empty.values())   # every step failed: no data, never 0 or 100%


# ------------------------------------------------------------------ the route with no data

def test_no_data_anywhere(platform):
    body = get(platform)
    assert [x["key"] for x in body["measures"]] == KEYS
    assert body["accuracy_run"] is None and body["clients"] == [] and body["days"] is None and body["since"] is None
    for x in body["measures"]:
        assert x["value"] is None and x["status"] == "NO_DATA", x
        assert x["source"] in ("synthetic test set", "pilot rounds")
        assert x["title"] and x["how"] and x["unit"] in ("count", "rate", "days") and x["better"] in ("higher", "lower")
    ms = by_key(body)
    assert ms["no_silent_misses"]["target"] == "0"
    assert {ms[k]["target"] for k in KEYS if k != "no_silent_misses"} == {"To agree"}
    assert [k for k in KEYS if ms[k]["source"] == "synthetic test set"] == [
        "no_silent_misses", "redline_capture", "qc_catch_rate", "false_alarms"]
    assert "compliant" not in str(body).lower()


def test_period_and_permission_rules(platform, platform_as):
    for bad in ("7", "0", "abc"):
        assert platform.get("/api/measures", params={"days": bad}).status_code == 422
    assert platform.get("/api/measures", params={"days": 30}).json()["days"] == 30
    assert platform.get("/api/measures", params={"client": "x" * 151}).status_code == 422
    assert platform_as(["qg.draft"]).get("/api/measures").status_code == 403
    assert platform_as(VIEW).get("/api/measures").status_code == 200


# ------------------------------------------------------------------ synthetic test set

def test_synthetic_measures_come_from_the_latest_finished_run(platform):
    add_run(ended=ago(10), silent_misses=0, captured=11, flagged=2, handled=13, caught=2, to_catch=2, false_alarms=0,
            gate_met=True)
    latest = add_run(ended=ago(5))
    add_run("STOPPED", ended=ago(1), silent_misses=9)   # stopped, failed and running runs never count
    add_run("FAILED", ended=ago(1), silent_misses=9)
    add_run("RUNNING", ended=ago(0), silent_misses=9)
    body = get(platform, days=30, client="Someone else")   # synthetic figures ignore the period and client
    assert body["accuracy_run"]["id"] == latest and body["accuracy_run"]["gate_met"] is False
    ms = by_key(body)
    assert (ms["no_silent_misses"]["value"], ms["no_silent_misses"]["status"]) == (2, "NOT_MET")
    assert ms["redline_capture"]["value"] == pytest.approx(10 / 13) and ms["redline_capture"]["status"] == "TO_AGREE"
    assert ms["qc_catch_rate"]["value"] == 0.5
    assert ms["false_alarms"]["value"] == pytest.approx(2 / 7)


def test_no_silent_misses_met_at_zero(platform):
    add_run(silent_misses=0, captured=11, flagged=2, handled=13)
    x = m(platform, "no_silent_misses")
    assert (x["value"], x["status"], x["detail"]) == (0, "MET", "0 of 13 scored redlines")


# ------------------------------------------------------------------ pilot rounds

def test_redline_capture_live(platform):
    rid = add_round()
    for status in ("ADDED", "ADDED", "ADDED", "DISMISSED", "PENDING", "PENDING", "CLOSED"):
        add_suggestion(rid, status)
    add_suggestion(rid, "DISMISSED", decided=ago(60))
    x = m(platform, "redline_capture_live")
    assert (x["value"], x["n"], x["of"]) == (0.6, 3, 5) and x["detail"] == "3 of 5 AI suggestions added"
    assert m(platform, "redline_capture_live", days=30)["value"] == 0.75   # the older decision is outside 30 days
    assert m(platform, "redline_capture_live", days=90)["value"] == 0.6


def test_redline_capture_live_no_data_with_only_undecided_suggestions(platform):
    rid = add_round()
    add_suggestion(rid, "PENDING")
    add_suggestion(rid, "CLOSED")
    x = m(platform, "redline_capture_live")
    assert (x["value"], x["status"], x["detail"]) == (None, "NO_DATA", None)


def test_task_accuracy(platform):
    rid = add_round()
    add_task(rid, ai_rewrite=False)
    add_task(rid, ai_rewrite=False)
    add_task(rid, ai_rewrite=True)
    add_task(rid, ai_rewrite=None)                    # no AI instruction: not counted
    add_task(rid, done=False)                         # not done: not counted
    add_task(rid, ai_rewrite=True, done_at=ago(45))   # outside 30 days
    x = m(platform, "task_accuracy")
    assert (x["n"], x["of"]) == (2, 4) and x["value"] == 0.5
    assert m(platform, "task_accuracy", days=30)["value"] == pytest.approx(2 / 3)


def test_task_accuracy_no_data_without_ai_instructions(platform):
    add_task(add_round(), ai_rewrite=None)
    assert m(platform, "task_accuracy")["status"] == "NO_DATA"


def test_false_alarms_live_counts_ai_fail_on_checks_people_passed(platform):
    passed = add_round("CLOSED", lead_at=ago(2), closed_at=ago(1))
    for result in ("FAIL", "PASS", "REVIEW", "SKIPPED", None):
        add_check(passed, result)
    waiting = add_round("READY_FOR_LEAD")             # not passed by anyone yet
    add_check(waiting, "FAIL")
    old = add_round("CLOSED", lead_at=ago(50), closed_at=ago(49))
    add_check(old, "PASS")
    x = m(platform, "false_alarms_live")
    assert (x["n"], x["of"]) == (1, 4) and x["value"] == 0.25
    assert m(platform, "false_alarms_live", days=30)["value"] == pytest.approx(1 / 3)


def test_false_alarms_live_no_data_before_any_pass(platform):
    add_check(add_round("READY_FOR_LEAD"), "FAIL")
    assert m(platform, "false_alarms_live")["status"] == "NO_DATA"


def test_turnaround_is_the_median_to_the_completion_message(platform):
    closed_round(opened_days=6, sent_days=4)    # 2 days
    closed_round(opened_days=10, sent_days=5)   # 5 days
    closed_round(opened_days=70, sent_days=60)  # 10 days, sent outside 30 days
    x = m(platform, "turnaround")
    assert (x["value"], x["of"], x["detail"]) == (5.0, 3, "Median of 3 closed rounds")
    assert m(platform, "turnaround", days=30)["value"] == 3.5
    _insert(db.notifications, round_id=add_round("READY_TO_NOTIFY"), kind="client_completion",
            recipient="client@example.com", subject="Done", body="Done", status="PREVIEW", created_at=NOW)
    assert m(platform, "turnaround", days=30)["of"] == 2   # a message not recorded as sent does not count


def test_turnaround_no_data_without_closed_rounds(platform):
    add_round("READY_TO_NOTIFY")
    assert m(platform, "turnaround")["status"] == "NO_DATA"


def test_rework_after_issue(platform):
    closed_round(5, 2)
    closed_round(5, 2)
    closed_round(5, 2)
    closed_round(5, 2)
    add_round(follows_missed=True)
    add_round(follows_missed=True, created=ago(40))
    x = m(platform, "rework_after_issue")
    assert (x["n"], x["of"], x["value"]) == (2, 4, 0.5) and x["detail"] == "2 follow-up rounds, 4 closed"
    assert m(platform, "rework_after_issue", days=30)["value"] == 0.25


def test_rework_no_data_without_closed_rounds_even_with_follow_ups(platform):
    add_round(follows_missed=True)
    x = m(platform, "rework_after_issue")
    assert (x["value"], x["status"], x["detail"]) == (None, "NO_DATA", "1 follow-up round, 0 closed")


def test_time_capture(platform):
    rid = add_round()
    timed = add_task(rid)
    add_entry(rid, timed, minutes=12)
    running = add_task(rid)
    add_entry(rid, running, minutes=None, stopped=False)   # a running timer is not recorded time
    zero = add_task(rid)
    add_entry(rid, zero, minutes=0)
    add_task(rid)                                           # no time at all
    add_task(rid, done=False)                               # not done: not counted
    x = m(platform, "time_capture")
    assert (x["n"], x["of"], x["value"]) == (1, 4, 0.25)


def test_time_capture_no_data_without_completed_changes(platform):
    add_task(add_round(), done=False)
    assert m(platform, "time_capture")["status"] == "NO_DATA"


def test_client_filter_is_exact_and_lists_clients(platform):
    a = add_round(client="Demo Homes (fictional)")
    b = add_round(client="Sample Builders (fictional)")
    add_task(a, ai_rewrite=False)
    add_task(b, ai_rewrite=True)
    body = get(platform)
    assert body["clients"] == ["Demo Homes (fictional)", "Sample Builders (fictional)"]
    assert by_key(body)["task_accuracy"]["value"] == 0.5
    assert m(platform, "task_accuracy", client="Sample Builders (fictional)")["value"] == 0.0
    assert m(platform, "task_accuracy", client="  Demo Homes (fictional) ")["value"] == 1.0
    assert m(platform, "task_accuracy", client="demo homes (fictional)")["status"] == "NO_DATA"
    assert get(platform, client="Sample Builders (fictional)")["clients"] == body["clients"]


def test_rounds_hidden_before_client_approval_do_not_count_for_people_who_cannot_see_them(platform, platform_as):
    intake = add_round("INTAKE_REVIEW", client="Hidden Homes (fictional)", follows_missed=True)
    add_suggestion(intake, "ADDED")
    add_suggestion(intake, "DISMISSED")
    closed_round(5, 2)
    drafter = by_key(get(platform_as(DRAFTER)))
    assert drafter["redline_capture_live"]["status"] == "NO_DATA" and drafter["rework_after_issue"]["value"] == 0.0
    assert "Hidden Homes (fictional)" not in get(platform_as(DRAFTER))["clients"]
    lead = by_key(get(platform_as(LEAD)))
    assert lead["redline_capture_live"]["value"] == 0.5 and lead["rework_after_issue"]["value"] == 1.0


# ------------------------------------------------------------------ targets

def test_set_target_needs_qg_lead_and_a_valid_target(platform_as):
    lead = platform_as(LEAD, name="Morgan Manager (training)", uid="u-7")
    assert platform_as(["qg.view", "qg.signoff"]).put("/api/measures/targets/redline_capture",
                                                      json={"target": "90%"}).status_code == 403
    assert lead.put("/api/measures/targets/nope", json={"target": "90%"}).status_code == 404
    bad = lead.put("/api/measures/targets/redline_capture", json={"target": "about 90%"})
    assert bad.status_code == 422 and bad.json()["detail"] == (
        "Target: write one number such as 90% (higher is better), or words such as To agree.")
    assert lead.put("/api/measures/targets/redline_capture", json={}).status_code == 422
    r = lead.put("/api/measures/targets/redline_capture", json={"target": " 90 % "})
    assert r.status_code == 200 and r.json()["target"] == "90 %" and r.json()["set_by"] == "Morgan Manager (training)"
    add_run(captured=11, flagged=2, silent_misses=0, handled=12)
    x = m(lead, "redline_capture")
    assert (x["target"], x["status"], x["target_set_by"]) == ("90 %", "MET", "Morgan Manager (training)")
    assert x["target_set_on"]
    lead.put("/api/measures/targets/redline_capture", json={"target": "95"})
    assert m(lead, "redline_capture")["status"] == "NOT_MET"
    lead.put("/api/measures/targets/redline_capture", json={"target": "To agree"})
    assert m(lead, "redline_capture")["status"] == "TO_AGREE"
    with db.get_engine().connect() as conn:
        events = conn.execute(sa.select(db.events.c.detail).where(db.events.c.kind == "measure_target_set")
                              .order_by(db.events.c.id)).scalars().all()
    assert [(e["target"], e["previous"]) for e in events] == [("90 %", "To agree"), ("95", "90 %"),
                                                              ("To agree", "95")]


def test_no_silent_misses_target_can_change_but_starts_at_zero(platform_as):
    lead = platform_as(LEAD)
    add_run(silent_misses=1)
    assert m(lead, "no_silent_misses")["status"] == "NOT_MET"
    lead.put("/api/measures/targets/no_silent_misses", json={"target": "1"})
    assert m(lead, "no_silent_misses")["status"] == "MET"


# ------------------------------------------------------------------ the two new inputs

def test_follow_up_round_flag(platform, store_file):
    plain = create_round(platform, store_file)
    assert plain["follows_missed"] is False
    follow = create_round(platform, store_file, follows_missed=True)
    assert follow["follows_missed"] is True
    created = next(e for e in follow["events"] if e["kind"] == "round_created")
    assert created["detail"]["follows_missed"] is True


def test_ai_instruction_rating_on_completion(platform, platform_as, store_file, fake_gateway):
    one = [("original_markup_DEMO.pdf", sample("original_markup_DEMO.pdf"))]
    rnd = create_round(platform, store_file, files=one, ai_consent_scope="LOCAL")
    rid = rnd["id"]
    assert platform.post(f"/api/rounds/{rid}/scan").status_code == 200
    scanned = platform.get(f"/api/rounds/{rid}").json()["tasks"]
    assert len(scanned) >= 2
    assert platform.post(f"/api/rounds/{rid}/ai/plan").status_code == 200
    r = platform.post(f"/api/rounds/{rid}/tasks", json={"page": 1, "description": "Add a linen cupboard"})
    manual = r.json()["tasks"][-1]
    assert platform.patch(f"/api/rounds/{rid}/tasks/{manual['id']}", json={"ai_rewrite": True}).status_code == 409
    approve = platform.post(f"/api/rounds/{rid}/request-approval", json={"reconciled": True}).json()
    token = approve["approval_link"].rsplit("/", 1)[-1]
    assert platform.post(f"/api/client/rounds/{token}/decision", json={"approved": True}).status_code == 200
    drafter = platform_as(DRAFTER, name="Dana Drafter (training)", uid="u-2")
    assert drafter.post(f"/api/rounds/{rid}/start").status_code == 200

    def tick(tid, **body):
        return drafter.patch(f"/api/rounds/{rid}/tasks/{tid}", json={"done": True, "note": "Drawn on A101"} | body)

    first, second = scanned[0]["id"], scanned[1]["id"]
    assert tick(first, ai_rewrite=True).status_code == 200
    assert tick(second, ai_rewrite=False).status_code == 200      # answered: the instruction was fine
    no_plan = tick(manual["id"], ai_rewrite=True)                # added after the plan: nothing to rate
    assert no_plan.status_code == 409 and no_plan.json()["detail"] == "This change has no AI instruction to rate."
    body = tick(manual["id"]).json()
    rating = {t["id"]: t["ai_rewrite"] for t in body["tasks"]}
    assert (rating[first], rating[second], rating[manual["id"]]) == (True, False, None)
    done = next(e for e in body["events"] if e["kind"] == "task_done" and e["detail"]["task_id"] == first)
    assert done["detail"]["ai_rewrite"] is True
    x = m(platform, "task_accuracy")
    assert (x["n"], x["of"], x["value"]) == (1, 2, 0.5)
    reopened = drafter.patch(f"/api/rounds/{rid}/tasks/{first}", json={"done": False}).json()
    assert next(t for t in reopened["tasks"] if t["id"] == first)["ai_rewrite"] is None
    assert m(platform, "task_accuracy")["of"] == 1
    unanswered = tick(first).json()                              # field missing: not answered, not "no rewrite"
    assert next(t for t in unanswered["tasks"] if t["id"] == first)["ai_rewrite"] is None
    assert m(platform, "task_accuracy")["of"] == 1
