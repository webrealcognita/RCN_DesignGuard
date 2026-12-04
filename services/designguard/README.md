# RCN DesignGuard v0.1 — Residential Design Compliance & Governance (prototype)

Local web app that reviews residential drawing packages against layered rules
(national → state → council → estate → client) and reports **what fails, why, where, and how to fix it**.

> **Controlled test build.** Runs on `127.0.0.1` only. Use sample or sanitised drawings only.
> No authentication, client separation or validated compliance library yet.

## Quick start

Requires **Python 3.11+**.

**Windows:** double-click `start.bat` (creates `.venv`, installs, opens the browser).
**macOS / Linux:** `./start.sh`

Manual:
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate      macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python run.py            # add --reload while developing
```
Open **http://127.0.0.1:8765**

The engine stores data in PostgreSQL (schema `designguard`): run `docker compose up -d db` from the repo root first and set `DG_DATABASE_URL` in `.env` (see `.env.example`). `run.py` applies migrations on start.

## Training walkthrough (5 minutes)
1. Click **Load training example** (fictional Lot 214, VIC, GRZ1 + BMO, Riverbend Estate, Demo Builder Co).
2. **Measurements** tab: note the height conflict (8.6 m site plan vs 9.4 m elevations).
3. **Save and run assessment** → 4 FAIL, 1 REVIEW, 7 VERIFY.
4. Open the **PDF report**, **CSV**, and **Marked-up drawing** (redline boxes + summary sheet).
5. Enter `9.4` as building height → re-run: council height rule becomes FAIL, the drawing conflict stays flagged.

## Testing and accuracy
Tester setup, workflow test script, issue reporting and the accuracy test process: **[docs/TESTING.md](../../docs/TESTING.md)**.
Answer-key template: [docs/DesignGuard_answer_key_template.xlsx](../../docs/DesignGuard_answer_key_template.xlsx) (regenerate with `python scripts/make_answer_key.py <out.xlsx>`).
Score a filled-in key: `python scripts/accuracy.py <answer_key.xlsx> <drawings_folder>` → `reports/`.

## RCN AI Quality Gate
Sister product (client redlines → change register → drafting → checks → Team Leader/QA sign-off), served by the same
server at **http://127.0.0.1:8765/qg/**. Code in `quality_gate/`, data in `data/quality_gate/`, guide in `quality_gate/README.md`.

## Status meanings (core rule of the system)
| Status | Meaning |
|---|---|
| FAIL | Confirmed breach of a **validated** rule, based on consistent evidence |
| REVIEW | A **draft** (unvalidated) rule appears breached → qualified reviewer must assess |
| VERIFY | Evidence missing, undetectable or conflicting → **never** treated as compliant |
| PASS | Evidence meets the rule (indicative only when the rule is draft) |

The system never states a design is "compliant".

## Structure
```
app/
  main.py        FastAPI routes + static UI
  engine.py      evidence resolution, applicability, rule evaluation, outcome
  extraction.py  PDF (pdfplumber, with bbox) + DXF (ezdxf) text/measurement extraction
  measures.py    measurement catalogue (regex patterns, units, derived ratios)
  rules.py       rule library loader (layered JSON)
  exprs.py       safe formula evaluator for formula-based limits
  reporting.py   PDF + CSV report      annotate.py  redline mark-up PDF
  storage.py     JSON-per-project storage (data/projects/<id>/)
rules/           national/ states/ councils/<STATE>/ estates/<STATE>/ clients/
static/          index.html, app.js, styles.css (no build step)
samples/         fictional training PDF + DXF, test_cases.json
scripts/         make_samples.py (regenerates samples)
tests/           pytest suite (engine, cases, API)
docs/            PROCESS.md (end-to-end process + roadmap), PROMPTS.md (next-step prompts)
```

## Rule schema (JSON)
```json
{"id": "RB-3.1", "title": "Minimum front setback", "type": "min", "measure": "front_setback_m",
 "value": 4.5, "clause": "Riverbend Design Guidelines v2 s3.1", "severity": "high",
 "applies_when": {"zone": ["GRZ*"], "overlays_any": ["BMO"]},
 "corrective_action": "Relocate the dwelling to achieve 4.5 m."}
```
Types: `min`, `max`, `min_expr`/`max_expr` (`expr` uses measure keys + min/max/abs), `required`, `text_present` (`patterns`).
Library `status`: `validated`, `training` (fictional, demo only) or `draft`. Draft breaches report as REVIEW.

## API
`GET /api/meta` · `GET|POST /api/projects` · `GET|PUT|DELETE /api/projects/{id}` · `GET /api/projects/{id}/rules`
`POST /api/projects/{id}/files` · `GET|PUT /api/projects/{id}/measurements` · `POST /api/projects/{id}/assess`
`GET /api/projects/{id}/report.pdf|report.csv` · `GET /api/projects/{id}/annotated/{fileId}.pdf` · `POST /api/demo`
Interactive docs: http://127.0.0.1:8765/docs

## Tests
```bash
pip install -r requirements-dev.txt
pytest -q
```
Tests also need the compose db (`docker compose up -d db`) and `DG_TEST_DATABASE_URL` in `.env` or the environment, pointing at a database whose name ends `_test` or `_e2e` (tables are truncated per test).

## Known limitations (v0.1)
Text-labelled dimensions only (no geometry/dimension-entity reading, no OCR for scans) · DXF mark-up not produced ·
side setback formula uses the max wall height for all walls · state/national rules are unvalidated candidates ·
no auth, audit log, multi-user or tenancy · JSON file storage.

## Using with Claude Code / Antigravity
The repository root holds `CLAUDE.md` (Claude Code) and `AGENTS.md` (Antigravity and other agents) with the project context
and guardrails. Ready-made next-step prompts are in [docs/PROMPTS.md](../../docs/PROMPTS.md).
