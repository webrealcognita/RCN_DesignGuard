# RCN AI Quality Gate engine

Takes a set of client markups ("markup round") through the gate: intake → client approval of the change list →
drafting → quality check → Team Leader → independent QA/QC → completion message. Ported from Bill's v0.4 pilot
(`docs/quality_gate/v04_reference/`, read-only) onto the platform: PostgreSQL schema `quality_gate`, the shared file
store, the platform's sign-in and permissions. The web app (`apps/web`, `/quality-gate`) owns every screen; browsers
never call this engine.

AI is optional and goes through the AI gateway only (`QG_AI_GATEWAY_URL`, off by default): it suggests redlines and gives opinions on changes, and people decide. The base scan is rules-only (PDF annotations and typed `REDLINE:` / `CHANGE REQUEST:` lines), so every
sheet must still be reconciled by hand. Nothing is emailed: messages are outbox previews that a person records as sent.
Reports are documentation-control records, never a statutory certification.

## Run

```
docker compose up -d db          # from the repo root
cd services/quality_gate
pip install -r requirements-dev.txt
python run.py                    # migrates, then serves http://127.0.0.1:8770 (--reload for dev)
python -m pytest -q              # needs QG_TEST_DATABASE_URL (a database ending _test or _e2e)
```

## Settings (`.env`, git-ignored; see `.env.example`)

| Key | Meaning |
|---|---|
| `QG_DATABASE_URL` | PostgreSQL URL (required) |
| `QG_TEST_DATABASE_URL` | Test database; tests refuse a name not ending `_test`/`_e2e` and only empty `quality_gate.*` tables |
| `QG_SERVICE_TOKEN` | Blank = standalone. Set (32+ chars, = web `ENGINE_SERVICE_TOKEN`) and `/api/*` needs `X-Service-Token` |
| `QG_FILE_STORE` | Shared file store root (blank = `<repo>/data/files`); keys `jobs/<job_ref>/<id>` |
| `QG_PUBLIC_BASE_URL` | Web address used in client approval links (default `http://127.0.0.1:3000`) |
| `QG_HOST`, `QG_PORT` | Bind address (default `127.0.0.1`) and port (default `8770`) |
| `QG_RDMS_WEBHOOK_URL` | Blank = CSV export only. `https://` (or `http://` to localhost/127.0.0.1): stopped timers are POSTed with `Idempotency-Key`; failures stay queued for `POST /api/rdms/retry` |
| `QG_RDMS_API_TOKEN` | Bearer token for the RDMS webhook; never logged, stored or returned |

## Workflow

| Status | Next step (permission) |
|---|---|
| `INTAKE_REVIEW` | scan, edit the change register, request client approval (`qg.intake`) |
| `AWAITING_CLIENT_APPROVAL` | client approves (→ drafting) or requests changes (→ intake) through the one-time link |
| `APPROVED_FOR_DRAFTING` | start drafting (`qg.draft`) |
| `IN_PROGRESS` | timers, tick changes off, upload revised files, run the quality check (`qg.draft`) |
| `READY_FOR_LEAD` | Team Leader approves or returns (`qg.lead`); a FAIL check blocks approval |
| `READY_FOR_QA` | QA/QC approves with evidence (12+ characters) for every REVIEW check, or returns (`qg.signoff`); must not be the Team Leader who approved |
| `READY_TO_NOTIFY` | prepare the completion message, record it as sent (`qg.signoff` or `qg.lead`) |
| `CLOSED` | done |

Rounds before client approval are visible only with `qg.intake`, `qg.lead` or `qg.signoff` (others get 404).
Approval links are `secrets.token_urlsafe(36)`, stored as SHA-256, valid 14 days and once. Notification bodies contain
the approval link, so they are returned only on internal (acting-user) routes, never on `/api/client/*`.

Rule packs: `rule_packs/<client>__<region>.json`; only `"approved": true` packs apply (see `rule_packs/README.md`).
`samples/` holds synthetic demo files only.

## AI accuracy check (synthetic test set)

`accuracy/` is a synthetic test set (fictional): image-only PDF markups with red redlines, the drafter's revised
sheets, and the answer key `accuracy/expected.json`. `python scripts/make_accuracy_set.py` writes it again (same seed,
same files; keep it under 5 MB). A run reads every markup page and checks every expected change through the AI gateway
(module `quality_gate.accuracy`, job_ref `ACCURACY`, consent scope `EXTERNAL`: the files are synthetic, never client
data; the gateway's spend cap still applies) and scores it:

- redline **captured** (one AI item names all its keywords), **flagged** (the AI asked a person to look: confidence
  under 0.6, or it called a mark unclear, illegible or conflicting) or **silent miss**; flagged counts as handled only
  for unclear, conflicting and illegible redlines;
- change check **false pass** (PASS on a missed or wrong change), **caught**, **false alarm** (FAIL on a done change)
  or **unsure** (REVIEW on a done change);
- **gate met**: a finished run with no silent miss, no false pass and no failed step.

| Route | Permission |
|---|---|
| `POST /api/accuracy/runs` (409 while a run is going or AI is not ready) | `qg.accuracy.run` |
| `POST /api/accuracy/runs/{id}/stop` | `qg.accuracy.run` |
| `GET /api/accuracy/runs` (latest 10), `GET /api/accuracy/runs/{id}` (with cases) | `qg.view` |

Runs share the single AI worker and give way to round AI work between steps; an engine restart ends a running one.

## Knowledge base

Client standards, regional requirements, internal procedures and historical errors (`app/knowledge.py`, tables
`kb_entries`, `kb_history`; web `/quality-gate/knowledge`). Every saved edit is a new DRAFT version; someone other than
the last editor marks it REVIEWED (`qg.kb.review`). Past its review date an entry is "Review overdue" and treated as a
draft. Reviewed, in-date entries for the round's client (or all clients) and region (or all regions) go to the AI
`plan-tasks` and `check-change` jobs as reference only: newest review first, at most 30, text cut at 1000 characters,
and with the rule pack under 20 000 characters. Plan notes and check opinions record which entry versions were sent.
Accuracy runs never send knowledge. "Add to knowledge base" on a FAIL/REVIEW check or a Team Leader / QA return writes
a DRAFT historical error with the job, round, check, cause and fix, never a person's name.

| Route | Permission |
|---|---|
| `GET /api/kb` (filters `kind`, `client`, `status`), `GET /api/kb/{id}`, `GET /api/kb/{id}/history` | `qg.view` |
| `POST /api/kb`, `PUT /api/kb/{id}` (`expected_version`, 409 when stale) | `qg.kb.edit` |
| `POST /api/kb/{id}/review`, `POST /api/kb/{id}/retire` | `qg.kb.review` |
| `POST /api/rounds/{rid}/kb-from-check` (`check_id` or `event_id`) | `qg.kb.edit` |
| `GET /api/rule-packs` (installed files, read-only) | `qg.view` |

## Pilot success measures

The figures a drafting-team pilot is judged by (`app/measures.py`; web `/quality-gate/measures`). Each says its source:
"synthetic test set" figures (No silent misses, Redline capture, QC catch rate, False alarms) come from the latest
finished (DONE) accuracy run, whatever the period or client; "pilot rounds" figures (Redline capture (live), Task
accuracy, False alarms (live), Turnaround, Rework after issue, Time capture) come from the rounds the viewer may see,
filtered by period (30 / 90 days / all) and client (exact name). Two inputs feed them: the new-round checkbox "Follows
up changes the client says we missed" (`rounds.follows_missed`) and, on the completion of a change that has an AI
task plan instruction, "The AI instruction needed rewriting" (`tasks.ai_rewrite`; null without an instruction).
Nothing to divide by reads "No data yet", never 0% or 100%. Targets (`measure_targets`) are "To agree" unless set
(No silent misses: 0); only one plain number (rates in %, turnaround in days) gives Met / Not met.

| Route | Permission |
|---|---|
| `GET /api/measures?days=30\|90&client=` | `qg.view` |
| `PUT /api/measures/targets/{key}` (`{target}`; 404 unknown key, 422 bad target) | `qg.lead` |
