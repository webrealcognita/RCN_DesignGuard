# Quality Gate: AI task plan, Team Leader handover, RDMS webhook — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the remaining gaps between Bill's v0.4 prototype and the platform Quality Gate:
1. AI task plan: drafting instructions, acceptance tests, cross-discipline knock-on changes, risks and scope questions.
2. AI Team Leader handover.
3. Approved client/region rule pack as AI context.
4. RDMS webhook with retry.

**Architecture:**
- Two new text-only gateway jobs (`plan-tasks`, `handover`) beside `read-redlines` / `check-change`.
- The Quality Gate engine runs them through its existing AI run machinery (`ai_runs`, `ai_worker`, consent, stop, recover) and stores the result as an advisory note per round.
- The web shows the notes in the round workspace.
- RDMS sync gets an optional webhook sender with an idempotency key and retry; CSV export stays.

**Tech Stack:**
- `services/ai_gateway`: FastAPI, pydantic, providers `off|local|claude`.
- `services/quality_gate`: FastAPI, SQLAlchemy, Alembic, httpx.
- `apps/web`: Next.js 14, MUI, Vitest, Playwright.

**Spec:**
- Bill's v0.4 `app/brain.py` (`plan`, `summary`, `approved_pack`) and README §3–5, in `docs/quality_gate/RCN AI Quality Gate/RCN_Quality_Gate_v04_Source.txt` (lines 115–160 and 411–495).
- `docs/superpowers/specs/2026-12-12-ai-gateway-design.md` for the gateway rules.
- No separate spec: rulings in the ledger are provisional.

## Global Constraints
- Only the AI gateway calls a model (CLAUDE.md invariant 10). Quality Gate reaches it through `QG_AI_GATEWAY_URL` only.
- AI output is a suggestion or opinion. It never changes tasks, approved scope, check results, round status or approvals.
- No output may contain the word "compliant" (invariant 1). The gateway treats any model string matching `\bcompliant\b` (case-insensitive) as invalid output.
- Consent scope (`NONE` / `LOCAL` / `EXTERNAL`) is checked on every gateway call exactly as for the existing jobs. A `claude` provider needs `EXTERNAL`. Every call is logged without page or task text. The spend cap applies.
- Access checks read permissions, never role names. Browsers never call engines (web proxy allow-list).
- Secrets come from env only. `QG_RDMS_API_TOKEN` is never logged, stored, returned or put in an error message.
- No new dependencies. `httpx` is already a Quality Gate dependency.
- UI copy is plain and short:
  - AI panels carry "AI suggestion — a person decides."
  - The plan panel adds "It never changes the client-approved scope."
- Suites must stay green:
  - gateway `python -m pytest -q` (needs `AI_TEST_DATABASE_URL`);
  - QG `python -m pytest -q` (needs `QG_TEST_DATABASE_URL`);
  - web `npm test`, `npm run typecheck`, `npm run lint`, `npm run test:e2e` (from PowerShell).
- Stage files explicitly; never `git commit -a`. Leave the unstaged `docs/*.pdf`/`.xlsx` deletions alone. Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. A model plan that skips a task, repeats one, invents an id, or depends on itself is rejected as invalid, not partly saved.
2. A handover that leaves out any FAIL or REVIEW check is rejected.
3. The plan goes stale when the change list changes; the handover goes stale when checks run again. Stale notes are shown as out of date, never silently as current.
4. When the RDMS webhook is down, entries stay PENDING with an attempt count. Clock stop still succeeds, and a retry sends each entry once (same Idempotency-Key).
5. A round whose client allowed only local AI never reaches an external provider through the new jobs.

---

### Task 1: Gateway jobs `plan-tasks` and `handover`

**Files:**
- Modify: `services/ai_gateway/app/jobs.py`, `services/ai_gateway/app/prompts.py`, `services/ai_gateway/app/validate.py`, `services/ai_gateway/app/main.py`.
- Test: the gateway test folder; follow the existing job tests and the fake provider.

**Interfaces — Produces:**
- `prompts.PROMPT_VERSION = "rcn-qg-ai-1.0"`, returned by all four jobs as `prompt_version`.
- `POST /api/jobs/plan-tasks`. Request = `_Base` + the fields below. Response: `{tasks:[{task_id, discipline, action, acceptance, dependencies:[str], clarification, risk}], scope_questions:[str], prompt_version, provider, model}`.
  - `context: {client: str ≤200, region: str ≤200}`.
  - `pack`: an object as `documents.approved_pack` returns it, opaque; reject if its JSON is over 20 000 chars.
  - `tasks: [{id: str ≤100, seq: int ≥1, page: int ≥1, source_file: str|None, description: str 1..2000}]`, 1..200 items.
- `POST /api/jobs/handover`. Request = `_Base` + the fields below. Response: `{summary, risks:[{check_ref, action}], handover:[str], prompt_version, provider, model}`.
  - `context`.
  - `checks: [{ref: str ≤10, description: str ≤2000, result: "PASS"|"FAIL"|"REVIEW", explanation: str ≤2000}]`, 1..300 items, refs unique.
- Both jobs are text only (no images, `pages_n=0`) and go through `_run`'s guards, call log, cost and refusal handling unchanged.

- [ ] **Step 1: Write the failing tests** (fake provider returns the given JSON):
  - `test_plan_tasks_happy_path`: two tasks; the response keeps one plan per id plus `prompt_version == "rcn-qg-ai-1.0"`.
  - `test_plan_rejects_missing_or_duplicate_task`: invalid output (the existing invalid-output status and log outcome).
  - `test_plan_rejects_unknown_or_self_dependency`: invalid output.
  - `test_plan_rejects_blank_action_or_acceptance`.
  - `test_plan_caps_and_trims_text`: discipline ≤60, action/acceptance/clarification ≤1000, ≤20 scope questions of ≤500, dependencies deduped; `risk` outside `LOW|MEDIUM|HIGH` → invalid.
  - `test_handover_requires_every_open_check`: a FAIL or REVIEW ref missing from `risks` → invalid; an unknown `check_ref` → invalid.
  - `test_ai_text_with_compliant_is_invalid`, for both jobs.
  - `test_new_jobs_check_consent`: `NONE` refused; `LOCAL` with a claude provider refused; the call is logged with no task text.
- [ ] **Step 2: Run them and see them fail.** Command: `python -m pytest -q`.
- [ ] **Step 3: Implement.**
  - `validate.clean_plan(data, ids)` and `validate.clean_handover(data, refs, open_refs)` raise the module's existing invalid-output error.
  - Prompts follow v0.4 `brain.plan` and `brain.summary` wording:
    - Translate each explicit redline into a work instruction and an observable acceptance test.
    - Name cross-discipline knock-on changes (plans, elevations, sections, schedules, structural interfaces, BOQ) in `action` or `clarification`.
    - Suggestions are not new client instructions.
    - Never infer dimensions, standards or approvals.
    - Flag missing information instead of guessing.
    - Use the pack only when `status == "APPROVED_PACK"`; otherwise state no requirement as a standard.
    - Handover: a concise internal Team Leader note. Every FAIL and REVIEW is unresolved. Never change a result, claim a check was done, or approve.
- [ ] **Step 4: Run the gateway suite. All green.**
- [ ] **Step 5: Commit** `feat(ai-gateway): plan-tasks and handover jobs`.

### Task 2: Quality Gate engine — notes, runs, rule pack, reports, RDMS webhook

**Files:**
- Create: `services/quality_gate/alembic/versions/0004_ai_notes_rdms_webhook.py`.
- Modify: `app/db.py`, `app/ai.py` (or a new `app/ai_notes.py` if `ai.py` would pass ~500 lines), `app/ai_client.py`, `app/documents.py`, `app/rounds.py`, `app/main.py`, `app/reports.py`, `app/config.py`, `.env.example`, `CLAUDE.md` (one line in the Quality Gate entry).
- Create: `app/rdms.py`.
- Tests: the QG tests folder.

**Interfaces — Consumes:** Task 1 endpoints and shapes.

**Interfaces — Produces (for Task 3):**
- Table `ai_notes`:
  - columns `id` text pk, `round_id` (fk, cascade), `kind` `PLAN|HANDOVER`, `status` `READY|STALE`, `payload` JSONB, `provider`, `model`, `prompt_version`, `created_by_id`, `created_by_name`, `created_at`;
  - one row per (round, kind); regenerating replaces it.
- `ai_runs.kind` gains `PLAN` and `HANDOVER`, one step each, run by `ai_worker` like `READ`/`CHECK`. `start/stop/recover/close_pending` cover them. `STOP_PERMS[PLAN] = ("qg.intake","qg.lead")` and `STOP_PERMS[HANDOVER] = ("qg.lead",)`.
- `POST /api/rounds/{rid}/ai/plan`:
  - permission `qg.intake` or `qg.lead`;
  - status `INTAKE_REVIEW|AWAITING_CLIENT_APPROVAL|APPROVED_FOR_DRAFTING|IN_PROGRESS`;
  - ≥1 task, else 409 "There are no changes to plan.";
  - consent and gateway readiness use the existing `_blocked` messages;
  - sends every live task plus `context` and `pack = documents.approved_pack(client, region)`.
- `POST /api/rounds/{rid}/ai/handover`:
  - permission `qg.lead`; status `READY_FOR_LEAD`;
  - sends the round's checks as `C1..Cn`, in the order the report lists them, with description, result and explanation;
  - no checks → 409 "There are no checks to hand over.".
- Stale rules:
  - The PLAN note → `STALE` when a task is added, edited or deleted, or an AI suggestion is added.
  - The HANDOVER note → `STALE` when checks are written again (verify or an AI check run ending).
- Round detail JSON gains `ai.notes = {plan: Note|null, handover: Note|null}`. `Note = {status, payload, provider, model, prompt_version, created_at, created_by_name}`. Running PLAN/HANDOVER runs show like the existing kinds.
- Events: `ai_plan_ready`, `ai_handover_ready`.
- `documents.approved_pack(client, region) -> dict` reuses the existing approved-pack loader. It returns either:
  - `{"status":"NO_APPROVED_PACK"}`, or
  - `{"status":"APPROVED_PACK","version","sha256","references"[:30],"text_checks"[:30]}`.
- `ai_client.Gateway.plan_tasks(body)` / `.handover(body)`, with timeouts `plan` 600 s and `handover` 600 s.
- Reports:
  - PDF gets sections "AI task plan (advisory)" and "AI Team Leader handover (advisory)". Each shows its model, prompt version and date, and "out of date" when stale.
  - CSV gets rows `ai_plan` / `ai_handover`.
- RDMS webhook:
  - Config:
    - `QG_RDMS_WEBHOOK_URL` must be `https://` or `http://` to `localhost`/`127.0.0.1`; otherwise it is ignored and one warning is logged.
    - `QG_RDMS_API_TOKEN`.
  - Migration adds `rdms_sync.attempts int default 0`, `last_error text`, `sent_at TS`.
  - `rdms.push_pending(conn, limit=100) -> {"sent": int, "failed": int}`:
    - POSTs each `PENDING` entry's payload plus `event_id` (the entry id), with headers `Authorization: Bearer <token>` and `Idempotency-Key: <entry id>`, timeout 10 s;
    - 2xx → `SENT` + `sent_at`;
    - otherwise it stays `PENDING`, with `attempts+1` and `last_error` set to the status code or exception class name (never the token or the response body).
  - `push_pending` runs after a clock stop commits (best effort; a failure never fails the stop) and from `POST /api/rdms/retry` (permission `qg.lead`). With no webhook, retry returns 409 "RDMS webhook is not set up; use the CSV export."
  - `GET /api/rdms/status` (any `qg.*` permission) → `{mode: "webhook"|"csv", pending: int, failing: int}`; `failing` = PENDING entries with attempts > 0.
  - CSV export is unchanged.

- [ ] **Step 1: Write the failing tests** (fake gateway client; SYNC worker):
  - plan run stores a READY note;
  - plan permissions and status gates;
  - no tasks → 409;
  - consent NONE blocked;
  - local-only consent with an external gateway blocked;
  - task add/edit/delete and suggestion add → plan STALE;
  - handover only at `READY_FOR_LEAD` by `qg.lead`;
  - handover STALE after verify;
  - stop and recover cover the new kinds;
  - `approved_pack` for no pack, an unapproved pack and an approved pack;
  - report PDF/CSV include the notes;
  - webhook:
    - success → SENT with the idempotency header;
    - 500 → PENDING, attempts=1, last_error "500";
    - token absent from the row, the log and the response;
    - retry permission;
    - retry without a webhook → 409;
    - status counts;
    - clock stop succeeds when the webhook is down.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the QG suite (all green) and the gateway suite.**
- [ ] **Step 5: Commit** `feat(quality-gate): AI task plan, Team Leader handover, rule pack context, RDMS webhook`.

### Task 3: Web — plan and handover panels, RDMS sync card

**Files:**
- `apps/web`: the Quality Gate round workspace components, `qgAi.ts` helpers, `useAiPolling`, the proxy allow-list for the QG engine, the QG home page, unit tests, and `e2e` (the Quality Gate spec).

**Interfaces — Consumes:** Task 2 routes and `ai.notes`.

- [ ] **Step 1: Write the failing unit tests** for the new helpers:
  - risk label and colour;
  - stale text;
  - dependency seq lookup (`task_id` → `#seq`);
  - which buttons show for which permissions and statuses.
- [ ] **Step 2: Implement.**
  - Proxy allow-list: `/ai/plan`, `/ai/handover`, `/api/rdms/retry`, `/api/rdms/status`.
  - **AI task plan panel** (Intake and Drafting stages):
    - Generate / Regenerate only with the permission, an allowed status, AI ready and consent;
    - progress and Stop through the existing polling;
    - a stale badge "Out of date: the change list changed. Regenerate.";
    - a table per change: `#`, change, discipline, instruction, done when, depends on (`#seq`), risk chip, question;
    - a "Questions for the client or Team Leader" list;
    - drafters see it read-only;
    - copy: "AI suggestion — a person decides. It never changes the client-approved scope."
  - **AI handover panel** (Team Leader stage): Generate (`qg.lead`), summary, one line per open check (`C#` + check name + action), handover bullets, and a stale badge.
  - **RDMS sync card** on the QG home page:
    - mode "Webhook" / "CSV export", pending and failing counts;
    - Retry button (`qg.lead`, webhook mode) with a result message;
    - the existing CSV export link stays.
  - Match the existing Quality Gate design (MUI, the same card/panel styles); no new libraries.
- [ ] **Step 3: e2e.** Extend the Quality Gate spec:
  - the RDMS card shows "CSV export";
  - with AI off, the plan panel shows the existing AI-off notice and no Generate button.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run test:e2e` all green (from PowerShell; the Docker db must be up).
- [ ] **Step 5: Commit** `feat(web): Quality Gate AI task plan, handover and RDMS sync`.
