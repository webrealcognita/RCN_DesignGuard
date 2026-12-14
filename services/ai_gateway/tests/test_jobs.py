import hashlib
from datetime import datetime, timezone

import sqlalchemy as sa

from app import db
from app.providers import ProviderError, RunResult
from tests.conftest import SAMPLE_KEY, SAMPLE_PDF

F = {"file_key": SAMPLE_KEY, "filename": "sample.pdf", "page": 1}
BASE = {"module": "quality_gate", "job_ref": "D1-2026-01", "round_id": "r1", "consent_scope": "LOCAL"}
READ = {**BASE, **F}
CHECK = {**BASE, "change": {"description": "Move door", "page": 1, "source_file": "markup.pdf"},
         "original": F, "revised": [F, F]}


def rows():
    with db.get_engine().connect() as c:
        return c.execute(sa.select(db.calls)).mappings().all()


def res(data, i=10, o=5):
    return RunResult(data=data, tokens_in=i, tokens_out=o)


def chk(result, images):
    return res({"result": result, "explanation": "x", "evidence": [{"image": im, "note": "n"} for im in images]})


def test_read_redlines_ok(client, fake_provider):
    items = [{"description": "Move door", "evidence": "cloud", "location": "top", "confidence": 0.9},
             {"description": "Add window", "evidence": "arrow", "location": "left", "confidence": 0.8}]
    fake = fake_provider(queue=[res({"items": items})])
    r = client.post("/api/jobs/read-redlines", json=READ)
    assert r.status_code == 200
    assert len(r.json()["items"]) == 2 and r.json()["provider"] == "fake"
    (row,) = rows()
    assert row["outcome"] == "ok" and row["pages"] == 1 and row["job"] == "read-redlines"
    assert row["file_sha256"] == [hashlib.sha256(SAMPLE_PDF.read_bytes()).hexdigest()]
    assert "Move door" not in " ".join(str(v) for v in row.values())
    assert fake.calls[0][2] == 1


def test_refused_when_off(client):
    r = client.post("/api/jobs/read-redlines", json=READ)
    assert r.status_code == 503
    assert rows()[0]["outcome"] == "refused"


def test_local_scope_refuses_claude(client, fake_provider):
    fake_provider(location="EXTERNAL", queue=[res({"items": []})])
    assert client.post("/api/jobs/read-redlines", json=READ).status_code == 403
    fake_provider(location="LOCAL", queue=[res({"items": []})])
    assert client.post("/api/jobs/read-redlines", json={**READ, "consent_scope": "EXTERNAL"}).status_code == 200


def test_none_scope_refused(client, fake_provider):
    fake_provider(queue=[res({"items": []})])
    assert client.post("/api/jobs/read-redlines", json={**READ, "consent_scope": "NONE"}).status_code == 403


def test_not_ready_503(client, fake_provider):
    fake_provider(ready=False)
    r = client.post("/api/jobs/read-redlines", json=READ)
    assert r.status_code == 503 and r.json()["detail"] == "Fake not ready."


def test_cap_reached(client, fake_provider):
    fake_provider(location="EXTERNAL", paid=True, queue=[res({"items": []})])
    with db.get_engine().begin() as c:
        db.record_call(c, ts=datetime.now(timezone.utc), module="m", job="read-redlines", provider="p",
                       model="m", cost_usd=20.0, outcome="ok")
    r = client.post("/api/jobs/read-redlines", json={**READ, "consent_scope": "EXTERNAL"})
    assert r.status_code == 429 and "$20.00" in r.json()["detail"]


def test_bad_key_400(client, fake_provider):
    fake_provider(queue=[res({"items": []})])
    assert client.post("/api/jobs/read-redlines", json={**READ, "file_key": "jobs/../x"}).status_code == 400


def test_corrupt_pdf_is_400(client, fake_provider):
    import os
    from pathlib import Path
    fake_provider(queue=[res({"items": []})])
    key = "jobs/D1-2026-01/deadbeef"
    (Path(os.environ["AI_FILE_STORE"]) / key).write_bytes(b"junk bytes, not a pdf")
    r = client.post("/api/jobs/read-redlines", json={**READ, "file_key": key, "filename": "bad.pdf"})
    assert r.status_code == 400 and r.json()["detail"] == "bad.pdf could not be read."


def test_read_redlines_bad_json_is_502(client, fake_provider):
    fake_provider(queue=[ProviderError("The model's answer was not valid JSON.")])
    r = client.post("/api/jobs/read-redlines", json=READ)
    assert r.status_code == 502 and r.json()["detail"] == "The model's answer was not valid JSON."
    assert rows()[0]["outcome"] == "error"


def test_validation_422(client, fake_provider):
    assert client.post("/api/jobs/read-redlines", json={**READ, "page": 0}).status_code == 422
    assert client.post("/api/jobs/check-change", json={**CHECK, "revised": []}).status_code == 422


def test_check_change_combines(client, fake_provider):
    fake = fake_provider(queue=[chk("PASS", ["O", "R1"]), chk("FAIL", ["O", "R2"])])
    r = client.post("/api/jobs/check-change", json=CHECK)
    assert r.status_code == 200
    j = r.json()
    assert j["result"] == "FAIL" and j["first"]["result"] == "PASS" and j["second"]["result"] == "FAIL"
    assert [c[2] for c in fake.calls] == [3, 3]
    assert j["evidence"][0].startswith("Original (sample.pdf p.1)")
    assert "Revised (sample.pdf p.1): n" in j["evidence"]
    (row,) = rows()
    assert row["pages"] == 3 and row["tokens_in"] == 20 and row["tokens_out"] == 10


def test_check_change_pass_needs_both_sides(client, fake_provider):
    fake_provider(queue=[chk("PASS", ["O"]), chk("PASS", ["O"])])
    assert client.post("/api/jobs/check-change", json=CHECK).json()["result"] == "REVIEW"


def test_explanation_from_deciding_check(client, fake_provider):
    first = res({"result": "FAIL", "explanation": "Door not moved", "evidence": [{"image": "O", "note": "n"}]})
    fake_provider(queue=[first, chk("PASS", ["O", "R1"])])
    j = client.post("/api/jobs/check-change", json=CHECK).json()
    assert j["result"] == "FAIL" and j["explanation"] == "Door not moved"


def test_downgrade_explanation(client, fake_provider):
    fake_provider(queue=[chk("PASS", ["O"]), chk("PASS", ["O"])])
    j = client.post("/api/jobs/check-change", json=CHECK).json()
    assert j["result"] == "REVIEW"
    assert j["explanation"] == ("Unsure: the AI did not cite evidence from both the original markup and the "
                                "revised drawing.")


def test_partial_failure_still_costs_tokens(client, fake_provider):
    fake_provider(location="EXTERNAL", paid=True, queue=[chk("PASS", ["O", "R1"]), ProviderError("boom")])
    r = client.post("/api/jobs/check-change", json={**CHECK, "consent_scope": "EXTERNAL"})
    assert r.status_code == 502
    (row,) = rows()
    assert row["outcome"] == "error" and row["tokens_in"] == 10 and row["cost_usd"] > 0


ACCURACY = {"module": "quality_gate.accuracy", "job_ref": "ACCURACY", "consent_scope": "EXTERNAL",
            "file_key": "qg-accuracy/c01-clear/markup.pdf", "filename": "markup_C01.pdf", "page": 1}


def test_read_redlines_reads_the_synthetic_set(client, fake_provider, monkeypatch, tmp_path):
    import shutil
    (tmp_path / "c01-clear").mkdir()
    shutil.copy(SAMPLE_PDF, tmp_path / "c01-clear" / "markup.pdf")
    monkeypatch.setenv("AI_QG_ACCURACY_DIR", str(tmp_path))
    fake_provider(queue=[res({"items": []})])
    r = client.post("/api/jobs/read-redlines", json=ACCURACY)
    assert r.status_code == 200, r.text
    (row,) = rows()
    assert (row["module"], row["job_ref"], row["outcome"]) == ("quality_gate.accuracy", "ACCURACY", "ok")
    assert row["file_sha256"] == [hashlib.sha256(SAMPLE_PDF.read_bytes()).hexdigest()]


def test_synthetic_set_keys_cannot_leave_their_root(client, fake_provider, monkeypatch, tmp_path):
    monkeypatch.setenv("AI_QG_ACCURACY_DIR", str(tmp_path / "set"))
    (tmp_path / "x.pdf").write_bytes(SAMPLE_PDF.read_bytes())
    fake_provider(queue=[res({"items": []})] * 2)
    for key in ("qg-accuracy/../x.pdf", "qg-accuracy/c01/../../x.pdf"):
        r = client.post("/api/jobs/read-redlines", json={**ACCURACY, "file_key": key})
        assert r.status_code == 400
    assert {row["outcome"] for row in rows()} == {"refused"}


def test_refused_answer_counts_toward_the_cap(client, fake_provider):
    fake_provider(location="EXTERNAL", paid=True,
                  queue=[ProviderError("The AI provider declined this request.", 40, 5)])
    r = client.post("/api/jobs/check-change", json={**CHECK, "consent_scope": "EXTERNAL"})
    assert r.status_code == 502
    (row,) = rows()
    assert row["outcome"] == "error" and (row["tokens_in"], row["tokens_out"]) == (40, 5) and row["cost_usd"] > 0
