# Quality Gate on the platform — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bill's v0.4 Quality Gate runs as a platform engine (`services/quality_gate`) with premium Next.js screens, platform jobs, permissions and a public client approval page.

**Architecture:** A new FastAPI engine with its own PostgreSQL schema `quality_gate`, guarded by the shared service token and `X-Acting-User`, the same as DesignGuard. The web app owns sign-in, uploads (file store + `core.files`), the browser proxy allow-list and every screen. The old `/qg` copy inside DesignGuard is removed.

**Tech Stack:**
- Engine: Python 3.11+, FastAPI, SQLAlchemy Core, Alembic, psycopg 3, pypdf, openpyxl, reportlab, pytest.
- Web: Next.js 14 app router, MUI, Prisma 7, Vitest, Playwright (msedge).

**Spec:** `docs/superpowers/specs/2026-12-12-quality-gate-platform-design.md`. The v0.4 behaviour reference is `docs/quality_gate/v04_reference/app/main.py` and `documents.py`. That reference is read-only and is never imported.

## Global Constraints

- **Statuses:** exactly `INTAKE_REVIEW`, `AWAITING_CLIENT_APPROVAL`, `APPROVED_FOR_DRAFTING`, `IN_PROGRESS`, `READY_FOR_LEAD`, `READY_FOR_QA`, `READY_TO_NOTIFY`, `CLOSED`.
- **Check results:** `PASS`, `FAIL`, `REVIEW`. Never print "compliant", "certified" or "approved for construction".
- **No LLM calls** anywhere (invariant 10):
  - Scan mode is always `RULES_ONLY`.
  - The AI copy reads: "AI assist: not connected — waiting on the approved AI provider".
- **Engine binding:** binds `127.0.0.1` by default (`QG_HOST`). In Docker it binds 0.0.0.0 with no published port.
- **Engine auth:** in platform mode (`QG_SERVICE_TOKEN` set), `/api/*` needs `X-Service-Token`. Permission checks read `permissions`, never role names.
- **Browser access:** browsers never call the engine. Every browser call goes through the web allow-list.
- **Engine env:** `QG_HOST`, `QG_PORT` (default 8770), `QG_SERVICE_TOKEN`, `QG_DATABASE_URL`, `QG_TEST_DATABASE_URL`, `QG_FILE_STORE`, `QG_PUBLIC_BASE_URL` (default `http://127.0.0.1:3000`).
- **Web env:** `QUALITY_GATE_URL`. It reuses `ENGINE_SERVICE_TOKEN`.
- **File keys:** `jobs/{job_ref}/{uuid}`, written by the web and read-only in the engine.
- **Intake limits:**
  - 1–12 files per upload, each ≤ 20 MB.
  - Allowed types: `.pdf .png .jpg .jpeg .csv .xlsx`.
  - PDFs ≤ 80 pages and not encrypted.
  - Filenames unique, case-insensitive.
  - Email regex `^[^@\s]+@[^@\s]+\.[^@\s]+$`.
- **Approval token:** `secrets.token_urlsafe(36)`, stored as a SHA-256 hex string. It expires after 14 days and works once.
- **QA rules:**
  - QA evidence is ≥ 12 characters per REVIEW check.
  - The QA approver's id ≠ the Team Leader approver's id.
- **Client portal copy:** "Approval authorises Realcognita to begin drafting. It is not a technical compliance certification."
- **Report footer:** "Internal documentation-control record. Not a statutory certification."
- **Never:**
  - `prisma migrate reset` or `docker compose down -v`.
  - Client files or secrets in the repo.
  - Committing `.env` files.
- **Commits** end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A round is opened by a user without intake/lead/QA permission while it is still before client approval.** Expected: 404, the same as a round that doesn't exist. Covered by a test in Task 2.
2. **The client approval link is opened twice, after expiry, or with a malformed token.** Expected: a clear "already decided" (409), "expired" (410) or "invalid" (404) page, and the round does not change. Covered by tests in Task 2 (engine) and Task 7 (web route).
3. **An upload where the engine rejects one file, for example a 90-page PDF.** Expected: nothing is stored. The web deletes the bytes it wrote and the `core.files` rows. Covered by a test in Task 5.
4. **A job with Quality Gate rounds is deleted, or "Clear every job" runs.** Expected: its rounds, files and rows are removed, never orphaned. Covered by a test in Task 3 (engine delete route) and wired in Task 5.
5. **The Team Leader also tries to approve QA.** Expected: refused with a 409 that names the reason. Covered by a test in Task 3.

---

## File structure

```
services/quality_gate/
  app/__init__.py  config.py  service_auth.py  identity.py  db.py  filestore.py
  app/documents.py     validate uploads, read PDF text/annotations, spreadsheet + rule-pack checks
  app/rounds.py        round state machine (all business rules; no FastAPI)
  app/reports.py       CSV + PDF completion report
  app/main.py          FastAPI routes -> rounds.py
  alembic/ env.py  versions/0001_quality_gate_schema.py   alembic.ini
  rule_packs/          README.md + simonds_homes__vic.example.json (from v0.4)
  samples/             v0.4 sample_files (demo only)
  tests/ conftest.py test_health.py test_intake.py test_drafting.py test_signoff.py test_documents.py
  run.py requirements.txt requirements-dev.txt Dockerfile .env.example README.md
apps/web/src/lib/qg.ts            server-only engine client (qgCall, qgJson, rounds API)
apps/web/src/lib/qgTypes.ts       Round, Task, Check, ... types shared by screens
apps/web/src/lib/qgSteps.ts       status -> label/stage/next-step (pure, unit-tested)
apps/web/src/lib/qgProxy.ts       QG_RULES allow-list + qgForward
apps/web/src/lib/qgUpload.ts      validate + store uploads, cleanup on failure
apps/web/src/app/api/quality-gate/[...path]/route.ts
apps/web/src/app/api/quality-gate/intake/route.ts          POST multipart: new round
apps/web/src/app/api/quality-gate/revisions/[id]/route.ts  POST multipart: revised files
apps/web/src/app/api/client/approve/[token]/route.ts       public: GET view, POST decision
apps/web/src/app/(shell)/quality-gate/page.tsx             home dashboard
apps/web/src/app/(shell)/quality-gate/new/page.tsx         intake form
apps/web/src/app/(shell)/quality-gate/rounds/[id]/page.tsx round workspace
apps/web/src/app/client/approve/[token]/page.tsx           public client portal
apps/web/src/components/qualitygate/*.tsx                  screens' parts
apps/web/prisma/migrations/20261212120000_quality_gate_permissions/migration.sql
```

---

### Task 1: Engine scaffold

**Files:**
- Create: `services/quality_gate/{run.py,requirements.txt,requirements-dev.txt,Dockerfile,.env.example,alembic.ini}`
- Create: `services/quality_gate/app/{__init__,config,service_auth,identity,db,filestore,main}.py`
- Create: `services/quality_gate/alembic/{env.py,versions/0001_quality_gate_schema.py}`
- Create: `services/quality_gate/tests/{conftest.py,test_health.py}`
- Create: `services/quality_gate/.env`, git-ignored and never committed. It holds the local values, copied from `services/designguard/.env`: the same DB URLs and token, and `QG_FILE_STORE` = the DG file store value.

**Interfaces:**
- Produces:
  - `service_auth.configured_token() -> str | None`, which reads `QG_SERVICE_TOKEN` and requires at least 32 characters. Also `token_matches(expected, supplied) -> bool` and `parse_acting_user(value) -> dict | None`. All are copied from DesignGuard with the env name changed.
  - `identity.check(user, perm)`, `identity.require(perm)` and `identity.actor(user)`, copied from DesignGuard, plus `identity.has_any(user, perms) -> bool`. `has_any` is True in standalone mode.
  - `db.SCHEMA = "quality_gate"` and the tables `rounds`, `documents`, `tasks`, `checks`, `time_entries`, `events`, `notifications`, `rdms_sync`, with columns as below.
  - `db.get_engine()`, `db.migrate(url=None)`, `db.assert_test_database(url)` and `db.truncate_all()`.
  - `filestore.path_for(key) -> Path`, using the DesignGuard job-key regex only (no standalone keys) and the root `QG_FILE_STORE`.
  - `GET /api/health -> {"ok": true, "service": "quality_gate", "version": "1.0.0"}`.
  - The test fixtures `platform_as(perms, name=..., uid=...)` and `platform_no_user`, plus the constant `ALL_QG_PERMS = ["jobs.view","jobs.delete","qg.view","qg.intake","qg.draft","qg.lead","qg.signoff"]`.
  - A `store_file(job_ref, data: bytes) -> str` fixture that writes into the temp `QG_FILE_STORE` and returns the key.

**Table columns.** Every id is a `Text` uuid4 hex, every timestamp is `DateTime(timezone=True)`, and every FK `round_id` has `ondelete=CASCADE`.

- **rounds:**
  - Identity: `id`, `job_ref`, `round_no` (Integer). Unique on (`job_ref`, `round_no`).
  - Details: `client`, `job_name`, `region`, `client_email`, `rdms_job_id`?, `due_date` (Date)?, `status`.
  - Flags: `ai_consent` (Bool), `reconciled` (Bool), `scan_mode` (default `RULES_ONLY`), `scanned_at`?.
  - Client approval: `token_hash`?, `token_expires_at`?, `client_decided_at`?, `client_comment`?.
  - Team Leader: `lead_by`?, `lead_by_id`?, `lead_at`?.
  - QA: `qa_by`?, `qa_by_id`?, `qa_at`?.
  - Audit: `created_by`, `created_by_id`?, `created_at`, `updated_at`, `closed_at`?.
- **documents:**
  - `id`, `round_id`, `kind` (`ORIGINAL` | `REVISED`), `filename`, `file_key`, `sha256`, `size` (Integer), `pages` (Integer)?, `superseded` (Bool, default false).
  - `uploaded_by`, `uploaded_at`.
- **tasks:**
  - `id`, `round_id`, `seq` (Integer), `source` (`scan` | `manual`), `source_file`, `page` (Integer), `description`, `evidence`, `confidence` (Float)?.
  - Completion: `done` (Bool), `done_note`?, `done_by`?, `done_at`?.
- **checks:**
  - `id`, `round_id`, `task_id`?, `kind`, `result`, `title`, `explanation`.
  - QA evidence: `qa_evidence`?, `qa_by`?, `qa_at`?.
- **time_entries:**
  - `id`, `round_id`, `task_id`, `user_id`?, `user_name`, `started_at`, `stopped_at`?, `minutes` (Integer)?.
- **events:**
  - `id` (BigInteger autoincrement), `round_id`?, `ts`, `actor_id`?, `actor_name`, `kind`.
  - `detail` (JSONB, default `{}`).
- **notifications:**
  - `id`, `round_id`, `kind` (`client_approval` | `client_completion`), `recipient`, `subject`, `body`.
  - `status` (`PREVIEW` | `SENT`), `sent_note`?, `sent_by`?, `sent_at`?, `created_at`.
- **rdms_sync:**
  - `id`, `round_id`, `time_entry_id`, `status` (`PENDING` | `EXPORTED`), `payload` (JSONB), `created_at`, `exported_at`?.

- [ ] **Step 1: Write the failing tests**

```python
def test_health_standalone(client):            # client = TestClient(app) with QG_SERVICE_TOKEN=""
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json() == {"ok": True, "service": "quality_gate", "version": "1.0.0"}

def test_platform_requires_token(monkeypatch):
    monkeypatch.setenv("QG_SERVICE_TOKEN", "p" * 40)
    assert TestClient(app).get("/api/health").status_code == 401

def test_bad_acting_user_is_400(platform_no_user):
    assert platform_no_user.get("/api/health", headers={"X-Acting-User": "%%%"}).status_code == 400

def test_schema_tables_exist():
    names = set(sa.inspect(db.get_engine()).get_table_names(schema="quality_gate"))
    assert {"rounds","documents","tasks","checks","time_entries","events","notifications","rdms_sync"} <= names

def test_filestore_rejects_escape():
    with pytest.raises(ValueError): filestore.path_for("jobs/../x")
```

- [ ] **Step 2: Run the tests to confirm they fail.** Run `cd services/quality_gate; python -m pytest -q`. Expected: import errors.
- [ ] **Step 3: Implement the scaffold.**
  - `conftest.py` mirrors DesignGuard's: it reads only `QG_TEST_DATABASE_URL` from `.env`, forces it to `QG_DATABASE_URL`, then `truncate_all` runs per test.
  - `run.py` migrates and then runs uvicorn on `QG_HOST:QG_PORT`.
  - The Dockerfile is python:3.12-slim, runs as a non-root user `engine` and exposes 8770.
  - `requirements.txt`: fastapi, uvicorn, pypdf, openpyxl, reportlab, sqlalchemy, alembic, psycopg[binary] and python-dotenv. The dev file adds pytest and httpx.
- [ ] **Step 4: Run the tests to confirm they pass.** Run `python -m pytest -q`. Expected: 5 passed.
- [ ] **Step 5: Commit** with the message `feat(quality-gate): engine scaffold, schema, service auth`.

### Task 2: Intake → client approval

**Files:**
- Create: `services/quality_gate/app/documents.py`
- Create: `services/quality_gate/app/rounds.py`
- Create: `services/quality_gate/rule_packs/{README.md,simonds_homes__vic.example.json}`, copied from v0.4.
- Modify: `services/quality_gate/app/main.py`
- Test: `tests/test_documents.py`, `tests/test_intake.py`

**Interfaces:**
- Produces:
  - `documents.validate(data: bytes, filename: str) -> dict`. It returns `{sha256, size, pages}`; `pages` is None for non-PDFs. It raises `ValueError` with the user message, using v0.4's exact limits.
  - `documents.scan_pdf(data: bytes, filename: str) -> list[dict]`. Each item is `{page, description, evidence, confidence}`. It uses pypdf: `/Annots` with `/Contents` gives confidence 0.9, and text lines matching the redline regex give 0.75.
  - `rounds.*` functions, which take `conn` and `user` and raise `rounds.Conflict(msg)` (409), `rounds.NotFound` (404) or `rounds.Gone(msg)` (410).
  - `main.py` maps those exceptions to HTTP errors with `{"detail": msg}`.

**Routes (all JSON):**

| Method + path | Permission | Body → response |
|---|---|---|
| GET `/api/rounds?job_ref=&status=` | qg.view | list `RoundSummary` (hidden statuses filtered, see Review Focus 1) |
| POST `/api/rounds` | qg.intake | `{job_ref, client, job_name, region, client_email, due_date?, rdms_job_id?, ai_consent, files:[{key, filename}]}` → `RoundDetail` (201). `round_no` = max+1 per job_ref. Each file validated by reading `filestore.path_for(key)`; any failure → 422 naming the file, nothing saved |
| GET `/api/rounds/{id}` | qg.view (+ visibility) | `RoundDetail` |
| POST `/api/rounds/{id}/scan` | qg.intake | → `RoundDetail`; replaces `scan` tasks, keeps `manual`; status must be INTAKE_REVIEW |
| POST `/api/rounds/{id}/tasks` | qg.intake | `{page 1–1000, description 3–2000, source_file?≤250, evidence?≤1500}` → `RoundDetail` |
| PATCH `/api/rounds/{id}/tasks/{tid}` | qg.intake when INTAKE_REVIEW (edit `description`/`page`); qg.draft when IN_PROGRESS (`{done, note}`) | → `RoundDetail` |
| DELETE `/api/rounds/{id}/tasks/{tid}` | qg.intake, INTAKE_REVIEW | → `RoundDetail` |
| POST `/api/rounds/{id}/request-approval` | qg.intake | `{reconciled: true, note?}` → `RoundDetail` + `approval_link` (shown once) and a `client_approval` notification (PREVIEW, v0.4 text, link = `QG_PUBLIC_BASE_URL/client/approve/{token}`) |
| GET `/api/client/rounds/{token}` | token only, no acting user | `{job_ref, round_no, client, job_name, region, due_date, tasks:[{seq,page,source_file,description}], state: "open"}`; 404 invalid, 410 expired, 409 decided |
| POST `/api/client/rounds/{token}/decision` | token only | `{approved: bool, comment ≤3000 (required ≥3 when not approved)}` → `{state: "approved"|"changes_requested"}`; approve → APPROVED_FOR_DRAFTING, else → INTAKE_REVIEW; token cleared |

**Response shapes:**
- `RoundSummary`: `{id, job_ref, round_no, client, job_name, region, status, due_date, task_count, done_count, created_at, updated_at}`.
- `RoundDetail` adds:
  - `client_email`, `rdms_job_id`, `ai_consent`, `scan_mode`, `scanned_at`, `reconciled`.
  - `documents[]` (no `file_key`), `tasks[]` with `running` (a timer is open), `checks[]`, `notifications[]`, `time_entries[]`, `events[]` (newest first, at most 100).
  - The `lead` and `qa` sign-offs, each `{by, at}` or null.
  - `checklist: [{key, label, done}]`. These are the gates for the current status, in v0.4's order. For example, INTAKE_REVIEW has `scanned` "Scan the markups", `tasks` "At least one change in the register" and `reconciled` "Every sheet reconciled".
- Every state change writes an `events` row whose kind names the action (`round_created`, `scanned`, `approval_requested`, `client_approved`, `client_changes_requested`, ...).

- [ ] **Step 1: Write the failing tests** in `test_documents.py`, covering:
  - The allowed and rejected extensions.
  - A 21 MB file is rejected with "larger than 20 MB".
  - An 81-page PDF is rejected.
  - An encrypted PDF is rejected.
  - `scan_pdf` on `samples/original_markup_DEMO.pdf` returns ≥ 1 task, and every task has `page ≥ 1`.
- [ ] **Step 2: Write the failing tests** in `test_intake.py`. Use `platform_as` and `store_file`.
  - `test_create_numbers_rounds_per_job`: R1, then R2 for the same `job_ref`, and R1 for another `job_ref`.
  - `test_create_rejects_duplicate_filenames_case_insensitive`: 422.
  - `test_create_rejects_bad_email`: 422.
  - `test_drafter_cannot_see_round_before_approval`: GET with `["qg.view","qg.draft"]` returns 404 and the list excludes the round. A user with `["qg.view","qg.lead"]` sees it.
  - `test_request_approval_requires_scan_tasks_and_reconciled`: three 409s, each with its own message.
  - `test_client_link_flow`: request → GET token is `open` → POST approve gives status APPROVED_FOR_DRAFTING → GET again 409 → POST again 409.
  - `test_client_link_expired`: set `token_expires_at` in the past, then GET returns 410.
  - `test_client_link_invalid`: GET `/api/client/rounds/xyz` returns 404.
  - `test_client_reject_needs_comment_and_returns_to_intake`.
  - `test_scan_keeps_manual_tasks`.
- [ ] **Step 3: Run the tests to confirm they fail.** Run `python -m pytest -q`.
- [ ] **Step 4: Implement** `documents.py`, `rounds.py` and the routes. Port v0.4's `validate_document`, `pdf_data`, the scan regex and `token_job`. The token is compared as a SHA-256 hash; it is never stored or logged in plain text.
- [ ] **Step 5: Run the tests to confirm they pass.** Run `python -m pytest -q`.
- [ ] **Step 6: Commit** with the message `feat(quality-gate): intake, change register, client approval`.

### Task 3: Drafting → close, reports, RDMS

**Files:**
- Modify: `services/quality_gate/app/{documents.py,rounds.py,main.py}`
- Create: `services/quality_gate/app/reports.py`
- Copy: `services/quality_gate/samples/*`, the four v0.4 sample files.
- Test: `tests/test_drafting.py`, `tests/test_signoff.py`

**Interfaces:**
- Consumes: Task 2's `rounds` exceptions, `RoundDetail` and `documents.validate`.
- Produces the routes below, plus:
  - `documents.checks(docs: list[dict], client: str, region: str) -> list[dict]`, where each item is `{kind, result, title, explanation}`. It ports v0.4 `rules()`, `spreadsheet_checks()` and `region_pack_checks()`. Rule packs are read from `rule_packs/` by slug, and only packs with `approved: true` apply. With none, the result is one REVIEW titled "No approved client/region rule pack".
  - `reports.csv_bytes(detail) -> bytes` and `reports.pdf_bytes(detail) -> bytes`.

**Routes:**

| Method + path | Permission | Rule |
|---|---|---|
| POST `/rounds/{id}/start` | qg.draft | APPROVED_FOR_DRAFTING → IN_PROGRESS |
| POST `/rounds/{id}/tasks/{tid}/clock/start` | qg.draft | IN_PROGRESS; one open timer per user id (409 names the running task) |
| POST `/rounds/{id}/tasks/{tid}/clock/stop` | qg.draft | closes caller's timer on that task; minutes = ceil; adds `rdms_sync` PENDING with `{rdms_job_id, job_ref, task_seq, user, minutes, started_at}` |
| PATCH task `{done:true, note}` | qg.draft | 409 while any timer on that task runs; note ≤2000 |
| POST `/rounds/{id}/revisions` | qg.draft | `{files:[{key, filename}]}`, IN_PROGRESS; previous REVISED → `superseded`; checks deleted |
| POST `/rounds/{id}/verify` | qg.draft | all tasks done, no open timers, ≥1 current REVISED doc; replaces checks with `documents.checks` + `unchanged_original` REVIEW per revised file whose sha256 equals an original + one `redline_verification` REVIEW per task (text from spec §3); → READY_FOR_LEAD |
| POST `/rounds/{id}/lead-decision` | qg.lead | `{approved, note}`; approve needs no FAIL → READY_FOR_QA, stores lead_by/_id/_at; return → IN_PROGRESS, clears lead |
| POST `/rounds/{id}/qa-decision` | qg.signoff | `{approved, note, review_evidence:{check_id: text}}`; approve: no FAIL, evidence for exactly every REVIEW id, each ≥12 chars, `user.id != lead_by_id` ("QA/QC must be independent of the Team Leader who approved this round") → READY_TO_NOTIFY and stores evidence on checks; return → IN_PROGRESS, clears lead + qa |
| POST `/rounds/{id}/notify-client` | qg.signoff or qg.lead | READY_TO_NOTIFY; creates `client_completion` PREVIEW (v0.4 text) |
| POST `/rounds/{id}/notifications/{nid}/sent` | qg.signoff or qg.lead | `{note ≥3 ≤500}`; marks SENT; if kind `client_completion` → CLOSED, `closed_at` |
| GET `/rounds/{id}/documents/{docid}` | qg.view (+visibility) | streams file, original filename, guessed content type |
| GET `/rounds/{id}/report.csv`, `/report.pdf` | qg.view | report of the round (any status) |
| GET `/api/rdms/export.csv` | qg.lead | all PENDING rows as CSV; marks them EXPORTED |
| GET `/api/metrics` | qg.view | `{active, awaiting_client, drafting, awaiting_signoff, closed_30d, minutes_captured, by_status:{...}}` (visibility rule applied to counts) |
| DELETE `/api/jobs/{job_ref}/rounds` | jobs.delete | deletes the job's rounds (cascade); returns `{deleted: n, file_keys: [...]}` so the web removes bytes |

- [ ] **Step 1: Write the failing tests** in `test_drafting.py`, covering:
  - Start.
  - The one-timer rule.
  - Ticking a task while its timer runs returns 409.
  - Stopping a timer queues RDMS.
  - Each verify precondition, as three 409s.
  - Verify output: ≥ 1 `redline_verification` REVIEW per task, and `unchanged_original` when the revised bytes equal the original's.
  - A new revision supersedes the old one and clears the checks.
- [ ] **Step 2: Write the failing tests** in `test_signoff.py`, covering:
  - FAIL blocks lead and QA.
  - QA evidence is missing, or shorter than 12 characters.
  - `test_qa_must_differ_from_team_leader` (Review Focus 5).
  - Return paths.
  - notify gives PREVIEW and the status stays READY_TO_NOTIFY.
  - record-sent gives CLOSED.
  - `report.pdf` starts with `%PDF` and contains the footer text (via pypdf).
  - `report.csv` has a header row.
  - The RDMS export marks rows EXPORTED, and a second export is empty.
  - metrics counts.
  - `test_delete_job_rounds_returns_file_keys` (Review Focus 4).
- [ ] **Step 3: Run the tests to confirm they fail.**
- [ ] **Step 4: Implement.**
  - The report PDF is A4 and built with reportlab. It shows, in order:
    - A header band with "Realcognita · RCN AI Quality Gate", job ref and round, client and region.
    - A KPI row: changes, checks, hours.
    - A change register table: no., sheet, change, completion note, done by.
    - A checks table: result, title, QA evidence.
    - A sign-off block: Team Leader name and date, QA/QC name and date.
    - The footer.
- [ ] **Step 5: Run the tests to confirm they pass.** Run `python -m pytest -q`. Expected: all pass.
- [ ] **Step 6: Commit** with the message `feat(quality-gate): drafting, quality check, sign-off, reports, RDMS export`.

### Task 4: Compose, remove the old copy, docs

**Files:**
- Modify: `docker-compose.yml`. Add a `quality_gate` service: build `./services/quality_gate`, env `QG_HOST: 0.0.0.0`, `QG_PORT: "8770"`, `QG_SERVICE_TOKEN`, `QG_DATABASE_URL`, `QG_FILE_STORE: /data/files` and `QG_PUBLIC_BASE_URL: http://127.0.0.1:3000`. Volume `files:/data/files:ro`. No ports. It depends on db being healthy. The web gets `QUALITY_GATE_URL: http://quality_gate:8770` and a `depends_on` entry.
- Modify: `services/designguard/app/main.py`. Remove the `/qg` mount block, around lines 988–996.
- Modify: `services/designguard/tests/conftest.py`. Fix the comments that mention quality_gate.
- Modify: `services/designguard/requirements.txt`. Drop pymupdf, httpx and pillow (keep httpx in dev) after `grep -rn "import fitz\|import httpx\|from PIL" services/designguard/app services/designguard/scripts` returns nothing. Keep openpyxl.
- Delete: `services/designguard/quality_gate/`, `services/designguard/tests/test_quality_gate.py` and `test_quality_gate_spreadsheets.py`.
- Modify: `CLAUDE.md` (Commands, Architecture: replace the old QG bullet), `apps/web/.env.example` (`QUALITY_GATE_URL=http://127.0.0.1:8770`), `.env.example` (no change unless needed), `services/quality_gate/README.md`.

- [ ] **Step 1:** Make the edits above.
- [ ] **Step 2: Test DesignGuard.** Run `cd services/designguard; python -m pytest -q`. Expected: green, with 2 fewer test files than before.
- [ ] **Step 3: Check compose.** Run `docker compose config -q`. Expected: no output.
- [ ] **Step 4: Commit** with the message `feat(quality-gate): compose service; remove old /qg copy from DesignGuard`.

### Task 5: Web foundation

**Files:**
- Modify: `apps/web/src/lib/permissions.ts`. Add `"qg.intake": "Run Quality Gate intake"`, `"qg.draft": "Draft Quality Gate changes"` and `"qg.lead": "Team Leader sign-off in Quality Gate"`.
- Modify: `apps/web/prisma/seed.ts`, applying the spec §5 roles. Add the role `intake-coordinator` "Intake Coordinator" and the user `intake@rcn.test` "Ivy Intake (training)".
- Create: `apps/web/prisma/migrations/20261212120000_quality_gate_permissions/migration.sql`. It is idempotent: the 3 permission rows plus the role grants (`reviewer` all three, `drafter` and `drafting-team` `qg.draft`, `design-manager` `qg.intake` and `qg.lead`).
- Create: `apps/web/src/lib/{qg.ts,qgTypes.ts,qgSteps.ts,qgProxy.ts,qgUpload.ts}`.
- Create: `apps/web/src/app/api/quality-gate/[...path]/route.ts`, `intake/route.ts`, `revisions/[id]/route.ts` and `apps/web/src/app/api/client/approve/[token]/route.ts`.
- Modify:
  - `apps/web/src/middleware.ts`: exclude `client/approve/` and `api/client/approve/`.
  - `apps/web/src/app/api/jobs/[ref]/route.ts` and `apps/web/scripts/clearJobs.ts`: call `deleteJobRounds` before the job rows are deleted. If the engine can't be reached, return 502 and delete nothing.
  - `apps/web/playwright.config.ts`: add a third webServer for the QG engine on 8771 and give the web `QUALITY_GATE_URL`.
  - `apps/web/e2e/global-setup.ts`: truncate the `quality_gate` tables when they exist.
- Test: `apps/web/tests/unit/{qgSteps,qgProxy,qgUpload}.test.ts`

**Interfaces:**
- Consumes: the Task 2 and 3 routes and shapes.
- Produces:
  - `qgCall(path, user: ActingUser | null, init?, timeoutMs?) -> Promise<Response>`. It throws `EngineError(503, "Quality Gate engine not reachable.")` or `EngineError(504, …)`. With `user` null, no `X-Acting-User` is sent.
  - `qgJson<T>(path, user, init?, timeoutMs?) -> Promise<T>`.
  - `listRounds(user, jobRef?)`, `getRound(user, id) -> RoundDetail | null`, `getMetrics(user)`, `deleteJobRounds(jobRef, user) -> string[]` (the file keys).
  - The types `RoundStatus`, `RoundSummary`, `RoundDetail`, `QgTask`, `QgCheck`, `QgDocument`, `QgNotification`, `QgTimeEntry`, `QgEvent` and `ChecklistItem`.
  - `qgSteps`:
    - `STATUS_LABEL: Record<RoundStatus, string>`, taken from spec §3.
    - `STAGES` (7 entries: `{key, label}`) and `stageIndex(status) -> 0..6`.
    - `nextStep(round, perms: string[]) -> {title, body, action?: QgAction}`.
    - `QgAction` is one of `"scan" | "request-approval" | "start" | "verify" | "lead-decision" | "qa-decision" | "notify-client"`.
  - `qgProxy`: `QG_RULES: ProxyRule[]`, relative to `/api/`, using `ProxyRule` and `matchRule` from `dgProxy.ts`. Also `qgForward(req, user, enginePath, rule)`.
    - The table must cover every Task 2 and 3 route except POST `rounds` (served by intake), POST `revisions` (served by revisions/[id]), the client routes and DELETE jobs rounds.
    - Binary rules: documents, report.csv, report.pdf and rdms export.
    - The rule's `perm` is the coarse web check (for example `qg.view` for GETs and the action's permission for POSTs); the engine still checks the fine rules.
    - Query strings: only `job_ref` and `status` are passed through to GET `rounds`.
  - `qgUpload`:
    - `checkUploads(files: File[]) -> string | null`, which mirrors the engine limits (count, size, extension, duplicate names) and returns the message.
    - `storeUploads(jobRef, files, userId) -> {key, filename, id}[]`, which writes `core.files` rows.
    - `discardUploads(stored)`.
  - Intake route: POST multipart with `job_ref`, `client_email`, `region`, `due_date`, `rdms_job_id`, `ai_consent` and `files[]`.
    - Guard: session, `qg.intake`, `jobs.view`, and the job exists.
    - `client` is the job's customer name and `job_name` is the job's title.
    - The engine is called with `LONG_MS`.
    - On an engine error other than 504, `discardUploads` runs.
    - Audit `qg.round.create`.
    - Returns `{id}`.
  - Client route: the token must match `^[A-Za-z0-9_-]{40,64}$` (else 404). GET and POST forward to `/api/client/rounds/{token}[/decision]` with `qgCall(…, null)`.

- [ ] **Step 1: Write the failing unit tests.**
  - `qgSteps`: every status maps to a label and a stage; `IN_PROGRESS` and `APPROVED_FOR_DRAFTING` map to stage 2; `nextStep` for INTAKE_REVIEW with no scan returns `action: "scan"`.
  - `qgProxy`:
    - `matchRule(QG_RULES,"GET",["rounds"])` is allowed.
    - POST `["rounds"]` gives `method_not_allowed`.
    - `["client","rounds","x"]` gives `not_found`.
    - `["rounds","<32hex>","report.pdf"]` is binary.
    - `["rounds","../x"]` gives `not_found`.
  - `qgUpload.checkUploads`: 13 files; a 21 MB file; a `.exe`; and `A.pdf` with `a.pdf` all return messages, and valid input returns null.
- [ ] **Step 2: Run the tests to confirm they fail.** Run `cd apps/web; npm test -- qg`.
- [ ] **Step 3: Implement** the lib, routes, migration, seed, middleware, job delete, clearJobs and e2e config.
- [ ] **Step 4: Verify.** Run `npm run typecheck; npm run lint; npm test`. Expected: all clean and green.
- [ ] **Step 5: Apply the migration and seed** to the dev database, then confirm `intake@rcn.test` can sign in. Run `npx prisma migrate deploy; npx prisma db seed`.
- [ ] **Step 6: Commit** with the message `feat(web): Quality Gate permissions, engine client, proxy and upload routes`.

### Task 6: Home dashboard, intake form, job card

**Files:**
- Modify: `apps/web/src/app/(shell)/quality-gate/page.tsx`, replacing the placeholder.
- Create: `apps/web/src/app/(shell)/quality-gate/new/page.tsx` and `apps/web/src/app/(shell)/quality-gate/loading.tsx`.
- Create: `apps/web/src/components/qualitygate/{QgHome.tsx,PipelineBoard.tsx,RoundCard.tsx,NewRoundForm.tsx,JobRoundsCard.tsx,QgStatusTag.tsx,AiNotConnected.tsx}`.
- Modify: `apps/web/src/app/(shell)/jobs/[ref]/page.tsx`, to add `JobRoundsCard` when the user can `qg.view`.

**Interfaces:**
- Consumes: from Task 5, `listRounds`, `getMetrics`, `STATUS_LABEL`, `STAGES` and `stageIndex`. From the existing UI, `PageHeader`, `SectionCard`, `KpiTile`, `FileDropZone`, `AppButton`, `EmptyState`, `fields.tsx` and `EngineStatusAlert` patterns.

**Design (premium, using the DesignGuard tokens):**
- **Home:**
  - `PageHeader` with the eyebrow "RCN AI QUALITY GATE", the title "Markup rounds" and the subtitle "Client redlines to signed-off drawings, with every gate on record."
  - A primary "New markup round" button for `qg.intake` holders.
  - Five KPI tiles. On a phone they show as a 2-column grid.
  - `PipelineBoard`: six lanes (Intake, Client approval, Drafting, Team Leader, QA/QC, Ready to notify), each with a count chip. Lanes scroll sideways inside the board on narrow screens, never the page.
  - Round cards show the job ref (mono), `R{n}`, the client, the job name, a progress bar (`done/total` tasks), the due date (red when past) and the age.
  - "Recently closed" list.
  - If the engine is unreachable, an alert in the same style as DesignGuard's `EngineStatusAlert`.
- **New round:**
  - A two-column form on desktop and one column on a phone.
  - Left column: job (prefilled from `?job=`, otherwise a searchable select over `listJobs`), client email, region (default: the job state), due date and RDMS job id.
  - Right column: the drop zone for markups, with accepted types and limits in the helper text. AI consent is a checkbox with `AiNotConnected` beneath it.
  - Submit posts multipart to `/api/quality-gate/intake` and redirects to the round. Errors are shown inline.
- **Job card:** the job's rounds as rows (R1, status tag, tasks, updated), plus "Start markup round" for `qg.intake`.

- [ ] **Step 1: Implement** the components and pages.
- [ ] **Step 2: Verify.** Run `npm run typecheck; npm run lint; npm test`. Expected: clean.
- [ ] **Step 3: Check visually.** Run `npm run dev` with both engines. Screenshot `/quality-gate`, `/quality-gate/new` and `/jobs/A1-0001-26` at 390, 1024, 1440 and 1870 px using the msedge script in the scratchpad. Expected: nothing clipped and no page-level sideways scroll.
- [ ] **Step 4: Commit** with the message `feat(web): Quality Gate home, new markup round, job card`.

### Task 7: Round workspace

**Files:**
- Create: `apps/web/src/app/(shell)/quality-gate/rounds/[id]/page.tsx`, plus `loading.tsx` and `not-found.tsx`.
- Create: `apps/web/src/components/qualitygate/{RoundWorkspace.tsx,RoundStepper.tsx,NextStepPanel.tsx,ChangeRegister.tsx,DocumentsPanel.tsx,ChecksPanel.tsx,SignoffPanel.tsx,MessagesPanel.tsx,TimePanel.tsx,ActivityPanel.tsx,useRoundAction.ts}`.

**Interfaces:**
- Consumes: `getRound`, `nextStep`, `STAGES` and `stageIndex`, plus the proxy paths `/api/quality-gate/rounds/{id}/…` and `/api/quality-gate/revisions/{id}`.
- Produces: `useRoundAction(id) -> {run(path, body?, method?) -> Promise<RoundDetail | null>, busy, error}`. It refreshes the page data (`router.refresh()`) after success.

**Design:**
- **Header:** the eyebrow is the job ref and round (`A1-0001-26 · R1`); the title is the job name; the subtitle is the client and region with a pin. On the right: the status tag, "Completion report (PDF)" and "CSV".
- **RoundStepper:** 7 stages with done, current and upcoming states. It collapses to "Stage 3 of 7 · Drafting" with a thin bar on a phone.
- **NextStepPanel:** the title and body from `nextStep`, the primary action button when the user has the permission, and the engine checklist as ticks. It is never a dead end: when blocked, it says who acts next (for example "Waiting on QA/QC").
- **Tabs:**
  - **Change register:** a table with no., sheet, source file, change, evidence, status and timer. Intake can add, edit and delete. Drafters get start/stop timer and a tick with a completion note. While a timer runs, a live elapsed time shows.
  - **Documents:** originals and revisions with pages, size and a download button; the revision upload drop zone (qg.draft, IN_PROGRESS); superseded files greyed.
  - **Quality check:** "Run quality check" (with its gates), and checks grouped FAIL → REVIEW → PASS with result tags.
  - **Sign-off:** the Team Leader decision card (approve or return, note) and the QA/QC card. The QA card has an evidence textarea per REVIEW check with a live count against the 12-character minimum, and the independence note.
  - **Client messages:** the outbox. For each notification it shows the subject, the recipient, the body in a mono block, "Copy text" and "Copy link" for approval, and "Record as sent" with a note. The approval link shows once, after the request.
  - **Time & RDMS:** entries by task and user, the total hours, and "Export RDMS CSV" for `qg.lead`.
  - **Activity:** a timeline of events.

- [ ] **Step 1: Implement** the components, keeping each file under about 250 lines.
- [ ] **Step 2: Verify.** Run `npm run typecheck; npm run lint; npm test`. Expected: clean.
- [ ] **Step 3: Walk the full flow by hand.** Act as `intake@`, then open the client link signed out, then `drafter@`, `manager@` and `qa@`. Take screenshots at the 4 widths, in light and dark.
- [ ] **Step 4: Commit** with the message `feat(web): Quality Gate round workspace`.

### Task 8: Client portal, e2e, roadmap

**Files:**
- Create: `apps/web/src/app/client/layout.tsx` (a minimal branded shell with no app nav) and `apps/web/src/app/client/approve/[token]/{page.tsx,ApproveForm.tsx}`.
- Create: `apps/web/e2e/quality-gate.spec.ts`.
- Modify: `apps/web/e2e/helpers.ts` (`signInAs` for the intake user, if needed).

**Design:** a centred card at most 760 px wide, with the Realcognita logo and "Change approval".
- The job facts in a `FactGrid`, then the numbered change list (sheet chip and text).
- A comment box, "Approve changes" (primary) and "Request changes" (outlined; a comment is required). Then the disclaimer copy from the Global Constraints.
- The states: done (a tick, "Thank you — your decision is recorded"), expired, already decided and invalid, each a calm full-card message with the contact line "Contact your Realcognita project lead."

- [ ] **Step 1: Write the e2e test** `quality-gate.spec.ts`, covering:
  - The intake user creates a round on a seeded job with `samples/original_markup_DEMO.pdf`, scans it, and asserts at least 1 change.
  - Request approval, then read the link from the outbox.
  - In a new context with no cookies, open the link, approve, and see the done state; reopening shows "already decided".
  - As drafter: start, a timer start and stop, tick every task, upload `revised_DEMO.pdf`, run the quality check, and see REVIEW checks.
  - As manager: approve. As QA: a short note is refused; the evidence is then filled and approved.
  - Notify, then record as sent, then see the status Closed. The report PDF download is 200.
- [ ] **Step 2: Run the test.** Run `npm run test:e2e -- quality-gate`. Expected: pass.
- [ ] **Step 3: Run the full checks.**
  - `npm run typecheck; npm run lint; npm test; npm run build`.
  - The engine tests for both services.
  - `docker compose up -d --build`, then a smoke test at `http://127.0.0.1:3000/quality-gate`.
- [ ] **Step 4: Update the Roadmap doc.** In the "AI Quality Gate Roadmap" tab, set the status rows and the date. In the "DesignGuard Roadmap" tab, set row 3 to "Quality Gate on the platform".
- [ ] **Step 5: Commit** with the message `feat(web): Quality Gate client approval portal; e2e happy path`.
