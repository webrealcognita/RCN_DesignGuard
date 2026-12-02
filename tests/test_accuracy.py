"""Accuracy scorer: answer key -> extraction + engine -> verdicts (incl. the critical missed-breach case)."""
import subprocess
import sys
from pathlib import Path

from openpyxl import load_workbook

from app import engine, extraction
from app.accuracy import score, summary

ROOT = Path(__file__).resolve().parent.parent
PDF = "RCN_training_drawings.pdf"


def test_scores_reading_and_rules(tmp_path):
    key = tmp_path / "key.xlsx"
    subprocess.run([sys.executable, str(ROOT / "scripts" / "make_answer_key.py"), str(key)], check=True, cwd=ROOT)

    # What DesignGuard actually does on the training drawing (to build known agree/disagree cases)
    ex = extraction.extract(ROOT / "samples" / PDF)
    p = {"id": "t", "state": "VIC", "council": "sample-city-council", "zone": "GRZ1", "overlays": ["BMO"],
         "estate": "riverbend-estate", "client": "demo-builder", "manual": {}, "files": [{"name": PDF, "measures": ex["measures"]}]}
    M, found = engine.resolve(p), {f["rule_id"]: f["status"] for f in engine.assess(p, {PDF: ex["page_text"]})["findings"]}
    read_ok, extra, conflict = "site_area_m2", "wall_height_m", "building_height_m"  # 448 m², 6.1 m, 8.6 vs 9.4 m
    assert M[read_ok]["value"] == 448 and M[extra]["value"] is not None and M[conflict]["reason"] == "conflict"
    passing = next(r for r, s in found.items() if s == "PASS")

    wb = load_workbook(key)
    jobs, vals, rr = wb["Jobs"], wb["Values"], wb["Rule results"]
    for c, v in enumerate(["JOB-01", PDF, "VIC", "Sample City Council", "GRZ1", "BMO", "Riverbend Estate", "Demo Builder"], 1):
        jobs.cell(row=3, column=c, value=v)
    keys = {vals.cell(row=2, column=c).value: c for c in range(1, vals.max_column + 1)}
    vals.cell(row=4, column=1, value="JOB-01")
    vals.cell(row=4, column=keys[read_ok], value=448)                           # correct
    vals.cell(row=4, column=keys["front_setback_m"], value=4.5)                 # wrong value (drawing says 4.0)
    vals.cell(row=4, column=keys[f"{extra}__location"], value="Not on drawing")  # found but not on drawing
    vals.cell(row=4, column=keys[conflict], value=9.4)                          # conflicting on drawing
    rows = [("Breached", "RB-3.1"), ("Met", "RB-3.1"), ("Breached", passing), ("Met", "")]
    for r, (res, rid) in enumerate(rows, 3):
        rr.cell(row=r, column=1, value="JOB-01"); rr.cell(row=r, column=8, value=res); rr.cell(row=r, column=11, value=rid)
    wb.save(key)

    out = score(key, ROOT / "samples")
    reading = {r["measure"]: r["verdict"] for r in out["reading"]}
    assert reading[M[read_ok]["label"]] == "correct"
    assert reading[M["front_setback_m"]["label"]] == "wrong value"
    assert reading[M[extra]["label"]] == "found but not on drawing"
    assert reading[M[conflict]["label"]] == "conflict"
    assert len(reading) == 4  # blank answers are not scored
    assert [r["verdict"] for r in out["rules"]] == ["agree", "false alarm", "MISSED BREACH", "not matched"]
    assert "**Missed breaches** (reviewer: Breached, DesignGuard: PASS): **1**" in summary(out)
