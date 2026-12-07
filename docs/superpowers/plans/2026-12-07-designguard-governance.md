# DesignGuard Governance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rule review and approval (fix → draft → reviewed → validated → superseded), a Gate 2 accuracy report, and drawing revisions with comparison, in the engine and the RDMS Modules web shell.

**Architecture:** Engine: rule versions overlay the library JSON files (new table, applied in the rule loader); gate runs and revision history are new engine modules with routes. Web: new pages and cards in the existing DesignGuard section, reached only through the proxy allow-lists.

**Tech Stack:** Python 3.11+ FastAPI, SQLAlchemy + Alembic on PostgreSQL (schema `designguard`), pytest; Next.js 14 app router, MUI, Prisma 7, Vitest, Playwright (msedge).

**Spec:** `docs/superpowers/specs/2026-12-07-designguard-governance-design.md`

## Global Constraints

- CLAUDE.md invariants 1–10. Never output "compliant"; best outcome text stays "No breaches found against the configured rules".
- FAIL only when the rule is validated and the evidence is consistent; a draft rule breach is REVIEW; missing or conflicting evidence is VERIFY.
- A rule becomes validated only with a named human validator and a date (`validated_by`, `validated_on`). The validator must not be the version's `created_by` (compare user ids; in standalone mode compare names).
- Access checks read permissions, never role names. New permissions: `designguard.rules.edit` ("Edit DesignGuard rules"), `designguard.rules.validate` ("Validate DesignGuard rules").
- Browsers never call the engine; every new engine route the web uses is added to `apps/web/src/lib/dgProxy.ts` allow-lists.
- Editable rule fields, exactly: `title`, `value`, `clause`, `source`, `corrective_action`, `severity` (`high` | `medium` | `low`). `value` only for rules that already have a numeric `value`.
- Version statuses, exactly: `draft`, `reviewed`, `validated`, `superseded`.
- Gate met ⇔ `false_passes == 0 and missed == 0 and errors == 0`.
- Revision labels: A, B, … Z, AA, AB, …; existing projects read as revision "A" with no history.
- UI: existing tokens and components (`SectionCard`, `KpiTile`, `Tag`, `StatusTag`, `TableScroll`, `Segments`, `AppButton`, `fields.tsx`); fits 390 / 1024 / 1440 / 1870 px with no cut-off text and no page-level sideways scroll.
- Sample/fictional data only. Engine tests need `DG_TEST_DATABASE_URL`; `python -m pytest -q` must stay green. Web: `npm test`, `npm run test:db`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:e2e`.
- Never run `prisma migrate reset` or `docker compose down -v`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A validated version with `effective_from` in the future: the engine keeps using the previous validated version (or the file rule) until that date; the rule page says "Takes effect on <date>". (Test in Task 1.)
2. Validating or submitting a version that is no longer the open one (someone edited or it was already validated): 409, nothing changes. (Test in Task 2.)
3. Editing `value` on a rule with no numeric value (e.g. `text_present`), or an unknown field, or an empty note: 422, no version written. (Test in Task 2.)
4. A demo PDF missing or unreadable during a gate run: that case records an `error`, the gate is NOT MET, the run still completes. (Test in Task 3.)
5. Starting a new revision on a job with tracked actions: actions stay (matched by `rule_id`), old-revision files remain downloadable, and deleting a file of an old revision is refused. (Test in Task 4.)

---

### Task 1: Rule versions store and effective-rule overlay (engine)

**Files:**
- Create: `services/designguard/alembic/versions/0002_rule_versions_and_gate.py`
- Create: `services/designguard/app/rule_versions.py`
- Modify: `services/designguard/app/rules.py` (`_load`, `load_for_project`, `load_all`)
- Modify: `services/designguard/app/db.py` (`truncate_all` also truncates the two new tables)
- Modify: `apps/web/e2e/global-setup.ts` (`resetEngineTables` also truncates them)
- Test: `services/designguard/tests/test_rule_versions.py`

**Interfaces:**
- Produces (migration `0002`, `down_revision = "0001"`):
  - `designguard.rule_versions`: `id` serial PK, `library_id` text, `rule_id` text, `version` int, `fields` JSONB, `status` text, `effective_from` date null, `note` text, `log` JSONB (list of `{at, by, action, note}`), `created_by` text, `created_by_id` text null, `created_at` timestamptz, `reviewed_by` text null, `reviewed_at` timestamptz null, `validated_by` text null, `validated_by_id` text null, `validated_on` date null; unique (`library_id`, `rule_id`, `version`).
  - `designguard.accuracy_runs` (used by Task 3): `id` serial PK, `run_at` timestamptz, `run_by` text, `rules_fingerprint` text, `summary` JSONB, `cases` JSONB.
- Produces in `app/rule_versions.py` (`by` is `{"id": str | None, "name": str}`; errors: `ValueError` → 422, `LookupError` → 404, `StateError(Exception)` → 409, `PermissionError` → 403):
  - `EDITABLE: tuple[str, ...]`
  - `history(library_id: str, rule_id: str) -> list[dict]` newest first; each dict has every column, dates as ISO strings.
  - `propose(library_id: str, rule_id: str, base: dict, changes: dict, note: str, by: dict, effective_from: str | None = None) -> dict` — creates version n+1 as `draft` from `base` (the current effective rule) plus `changes`; if an open (`draft`/`reviewed`) version exists, updates it in place, resets it to `draft`, appends to `log`.
  - `submit(library_id, rule_id, version: int, by: dict) -> dict` — `draft` → `reviewed`.
  - `validate(library_id, rule_id, version: int, by: dict, today: date | None = None) -> dict` — `reviewed` → `validated`; earlier `validated` versions → `superseded`.
  - `reject(library_id, rule_id, version: int, by: dict, note: str) -> dict` — `draft`/`reviewed` → `draft`, logs the note.
  - `overlay(rule: dict, library_id: str, today: date) -> dict` — returns the rule the engine must use (spec §1 "Effective rule for the engine"), adding `rule_version` (int | None), `open_version` (int | None) and, when a validated version applies, `validated: True`, `validated_by`, `validated_on`.
- Produces in `app/rules.py`: every loaded rule carries `library_id` (the library's `id`); `_load(files, today: date | None = None)` applies `rule_versions.overlay` to each rule (`today` defaults to `date.today()`). All rule rows are fetched in one query per `_load` call, not one per rule.

- [ ] **Step 1: Write failing tests** in `tests/test_rule_versions.py`:
  - `test_propose_creates_draft_and_overlay_makes_rule_unvalidated`: propose `value` 8.5 on `sample-city-council`/`SCC-H-01` (file value 9.0, training library → validated) → `rules.load_all()` row for `SCC-H-01` still has `value == 9.0`, `validated is True` (file rule wins while only a draft exists), `open_version == 1`.
  - `test_draft_only_rule_uses_draft_fields_unvalidated`: a rule from a `draft`-status library (e.g. `VIC-A5` in `rules/states/VIC.json`) with a proposed `value` → loaded rule has the new value and `validated is False`.
  - `test_validate_supersedes_and_engine_fails_on_new_value`: propose 8.5 (by A), submit, validate (by B) → loaded `SCC-H-01` has `value == 8.5`, `validated_by == "B"`, `rule_version == 1`; assess a VIC project with manual `building_height_m: 8.8` → `SCC-H-01` status `FAIL`. Propose 8.0, submit, validate → version 1 status `superseded`.
  - `test_same_person_cannot_validate_own_edit`: propose and submit by `{"id": "u-1", ...}`, validate by same id → `PermissionError`.
  - `test_future_effective_from_keeps_previous_version` (Review Focus 1): validate 8.5 with `effective_from` tomorrow → `_load(..., today=date.today())` still 9.0; with `today=tomorrow` → 8.5.
  - `test_open_version_is_single`: propose twice → `history` has one version, status `draft`, `log` has two `propose` entries.
- [ ] **Step 2:** `python -m pytest tests/test_rule_versions.py -q` → FAIL (module not found).
- [ ] **Step 3:** Write migration `0002`, `app/rule_versions.py`, the loader changes, and the two truncate changes. Use SQLAlchemy core with `db.get_engine()`; `validate` and `propose` run in one transaction with `SELECT … FOR UPDATE` on the rule's rows.
- [ ] **Step 4:** `python -m pytest -q` → all pass (existing tests unchanged).
- [ ] **Step 5: Commit** `feat(designguard): rule versions overlay with draft, review and validation`

### Task 2: Rule versions API (engine)

**Files:**
- Modify: `services/designguard/app/main.py`
- Test: `services/designguard/tests/test_rule_versions_api.py`

**Interfaces:**
- Consumes: Task 1 `rule_versions.*`, `rules.load_all()`.
- Produces (bodies JSON; acting user from `identity.require`; `by` = `{"id": user["id"], "name": user["name"]}` in platform mode, `{"id": None, "name": body.by}` in standalone mode via `identity.reviewer_name`):
  - `GET /api/rules/{library_id}/{rule_id}` (`designguard.view`) → `{"rule": <effective rule>, "file_rule": <rule as in JSON>, "versions": history(...), "editable": [<fields editable for this rule>]}`; 404 unknown.
  - `POST /api/rules/{library_id}/{rule_id}/versions` (`designguard.rules.edit`), body `{"changes": {...}, "note": str (1–500), "effective_from": "YYYY-MM-DD" | null, "by"?: str}` → the version.
  - `POST …/versions/{n}/submit` (`designguard.rules.edit`), body `{"by"?: str}`.
  - `POST …/versions/{n}/validate` (`designguard.rules.validate`), body `{"by"?: str}`.
  - `POST …/versions/{n}/reject` (`designguard.rules.validate`), body `{"note": str (1–500), "by"?: str}`.
  - `GET /api/rules` rows now include `library_id`, `rule_version`, `open_version`.
  - Each POST writes `activity.record("rule_change", "<name> <proposed|submitted|validated|rejected> <rule_id> v<n>", actor=actor(user))`.

- [ ] **Step 1: Write failing tests** (use the `platform_as` fixture from `tests/conftest.py`):
  - `test_edit_submit_validate_flow`: drafter perms `["designguard.view","designguard.rules.edit"]` proposes + submits; reviewer perms incl. `designguard.rules.validate` (different uid) validates → 200 and `GET /api/rules/sample-city-council/SCC-H-01` shows `rule.value == 8.5`, `versions[0].status == "validated"`.
  - `test_permissions`: view-only user → 403 on propose; edit-only user → 403 on validate.
  - `test_bad_edits_rejected` (Review Focus 3): `value` on `SCC-D-01` (`text_present`) → 422; `changes: {"measure": "x"}` → 422; empty note → 422; `severity: "urgent"` → 422; no version written in any case.
  - `test_stale_version_conflicts` (Review Focus 2): validate v1, then submit v1 again → 409; validate v2 when v2 doesn't exist → 404.
  - `test_activity_written`: a validate call adds a `rule_change` activity entry naming the validator.
- [ ] **Step 2:** run → FAIL (404 routes).
- [ ] **Step 3:** Add Pydantic models and routes; map the Task 1 exceptions to 422/404/409/403.
- [ ] **Step 4:** `python -m pytest -q` → all pass.
- [ ] **Step 5: Commit** `feat(designguard): rule review and validation API`

### Task 3: Gate 2 accuracy runs (engine)

**Files:**
- Create: `services/designguard/samples/demo/expected.json`
- Create: `services/designguard/app/gate.py`
- Modify: `services/designguard/app/main.py`
- Test: `services/designguard/tests/test_gate.py`

**Interfaces:**
- Consumes: `samples/test_cases.json` (format already used by `tests/test_engine.py`), `engine.assess`, `extraction.extract`, `rules` loader (with Task 1 overlay), table `accuracy_runs`.
- Produces `samples/demo/expected.json`: list of `{"name", "pdf": "<file in samples/demo>", "project": {state, council, zone, overlays, estate, client}, "expect": {rule_id: status}, "expect_no_fail": bool}` for A1-0101-26 … A1-0107-26. Project fields copy those in `apps/web/scripts/demoLoad.ts`. Expected statuses come from the brief case each job demonstrates (setback, height, coverage, missing measurements, conflicting information, missing design details, clean); list in the task report every place where the current engine disagrees with the intended case instead of editing the expectation to match.
- Produces in `app/gate.py`:
  - `classify(expected: str, actual: str | None) -> str` — one of `match`, `false_pass`, `missed`, `false_alarm`, `downgraded` (spec §2; `actual is None` → `missed`).
  - `run(by: str, cases_path: Path | None = None, demo_path: Path | None = None) -> dict` — runs both sets, stores and returns the run `{"id", "run_at", "run_by", "rules_fingerprint", "summary", "cases"}`. `summary` keys exactly: `cases`, `checks`, `matches`, `false_passes`, `missed`, `false_alarms`, `downgraded`, `errors`, `catch_rate` (float 0–1 or null), `gate_met` (bool). Each case: `{"name", "kind": "manual" | "drawing", "checks": [{"rule_id", "expected", "actual", "verdict"}], "error": str | None}`; an `expect_no_fail` case adds a `false_alarm` check for every unexpected FAIL.
  - `list_runs(limit: int = 20) -> list[dict]` (no `cases`), `get_run(run_id: int) -> dict`.
- Produces routes: `POST /api/accuracy/runs` (`designguard.view`) → run; `GET /api/accuracy/runs` → list; `GET /api/accuracy/runs/{id}` → run or 404. POST writes `activity.record("accuracy_run", "<name> ran the accuracy check: gate met|not met, <n> false passes")`.

- [ ] **Step 1: Write failing tests:**
  - `test_classify_table`: (`FAIL`,`PASS`)→`false_pass`; (`VERIFY`,`PASS`)→`false_pass`; (`PASS`,`FAIL`)→`false_alarm`; (`FAIL`,`REVIEW`)→`downgraded`; (`FAIL`,None)→`missed`; (`REVIEW`,`REVIEW`)→`match`.
  - `test_run_on_shipped_sets_meets_gate`: `gate.run("Tester")` → `summary["gate_met"] is True`, `false_passes == 0`, `cases >= 13` (6+ manual, 7 drawing), run listed by `list_runs()`.
  - `test_missing_pdf_records_error` (Review Focus 4): a temp `expected.json` naming a missing PDF → that case has `error`, `summary["errors"] == 1`, `gate_met is False`, run stored.
  - `test_draft_edit_shows_as_downgrade`: propose (draft only) on a library-`draft` rule an expected case relies on so it would change status → reflected in the next run (proves the overlay is used); keep it deterministic.
  - `test_api_run_and_fetch`: POST then GET by id via the platform client → same summary.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement `gate.py`, `expected.json`, routes. Fingerprint = sha256 of sorted `(library_id, rule_id, rule_version)` of all loaded rules.
- [ ] **Step 4:** `python -m pytest -q` → all pass.
- [ ] **Step 5: Commit** `feat(designguard): Gate 2 accuracy runs over the fictional test set`

### Task 4: Drawing revisions and comparison (engine)

**Files:**
- Create: `services/designguard/app/revisions.py`
- Modify: `services/designguard/app/main.py` (routes; `GET /api/projects/{pid}/files/{fid}` also finds files in `revisions[*].files`; `DELETE` of a file that is only in an old revision → 409)
- Test: `services/designguard/tests/test_revisions.py`

**Interfaces:**
- Consumes: `storage.update(pid, mutate)`, `engine.resolve(p)`, project `results["findings"]`.
- Produces in `app/revisions.py`:
  - `next_label(label: str) -> str` — `"A"→"B"`, `"Z"→"AA"`, `"AZ"→"BA"`.
  - `start(doc: dict, by: str, note: str | None) -> dict` — mutator for `storage.update`: 409 (`HTTPException`) when `doc["files"]` is empty; appends `{"label", "started_at", "closed_at", "closed_by", "note", "files", "manual", "results"}` to `doc["revisions"]`, sets `doc["revision"] = next_label(...)`, `doc["revision_started_at"]`, clears `files` and `results`, keeps `manual`; returns the new current label.
  - `compare(p: dict, frm: str, to: str) -> dict` — `frm`/`to` are labels or `"current"`; 404 unknown label. Returns `{"from", "to", "missing_results": [labels without results], "measures": [{"key", "label", "unit", "from", "to", "changed": bool}], "findings": {"new": [...], "resolved": [...], "changed": [...], "unchanged": [...]}}`; finding rows `{"rule_id", "title", "from_status", "to_status"}` (status `None` when absent). Measures come from `engine.resolve` on each revision's `files` + `manual` (works without results). Finding buckets per spec §3.
- Produces routes (job-scoped through the web; engine paths): `POST /api/projects/{pid}/revisions` (`designguard.assess`, body `{"note"?: str ≤ 300}`) → project; `GET /api/projects/{pid}/compare/{frm}/{to}` (`designguard.view`). Project JSON now always has `revision` (default `"A"`) and `revisions` (default `[]`). Start writes `activity.record("revision", "<name> started revision <label>", project)`.

- [ ] **Step 1: Write failing tests:**
  - `test_next_label` (the three cases above).
  - `test_start_revision_snapshots_and_clears`: project with one file and results → POST → `revision == "B"`, `files == []`, `results is None`, `revisions[0]["label"] == "A"` with the file and results, `manual` unchanged.
  - `test_start_without_files_409`.
  - `test_compare_new_resolved_changed`: build revision A results with `SCC-H-01` FAIL and `RB-2.4` PASS, current with `SCC-H-01` PASS and `RB-2.4` FAIL → `resolved` has `SCC-H-01`, `new` has `RB-2.4`; a measure that differs has `changed: True`; current without results → `missing_results == ["B"]`.
  - `test_old_revision_files_and_actions` (Review Focus 5): after a new revision, `GET files/{old fid}` → 200; `DELETE files/{old fid}` → 409; an action created before the revision is still listed by `GET /api/actions`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `python -m pytest -q` → all pass.
- [ ] **Step 5: Commit** `feat(designguard): drawing revisions with comparison`

### Task 5: Rule review and approval screens (web)

**Files:**
- Modify: `apps/web/src/lib/permissions.ts` (two new keys + labels), `apps/web/prisma/seed.ts` (drafter gets `designguard.rules.edit`; reviewer already gets all keys)
- Modify: `apps/web/src/lib/dgProxy.ts` (`GLOBAL_RULES`: `GET rules/{LIB}/{RID}` view; `POST rules/{LIB}/{RID}/versions` edit; `POST …/versions/{N}/submit` edit; `…/validate` and `…/reject` validate — id patterns `[A-Za-z0-9._-]{1,80}`, `N` `\d{1,4}`)
- Modify: `apps/web/src/lib/dgTypes.ts` (`DgRuleVersion`, `DgRuleDetail`; `DgLibraryRule` gains `library_id`, `rule_version`, `open_version`)
- Modify: `apps/web/src/components/designguard/RuleLibrary.tsx` (rule id/title link to the rule page; segment "Open change" = rules with `open_version`; open-change rows show a `Tag tone="review"` "Change pending")
- Create: `apps/web/src/app/(shell)/designguard/rules/[library]/[rule]/page.tsx` + `loading.tsx`
- Create: `apps/web/src/components/designguard/RuleDetail.tsx` (client: effective-rule facts, edit form, actions, history)
- Test: `apps/web/tests/unit/dgProxy.test.ts` (extend), `apps/web/e2e/designguard-rules.spec.ts`

**Interfaces:**
- Consumes: Task 2 routes and shapes.
- Rule page content: header (rule id mono, title, status tag Validated / Draft, "Validated by X on D", "Takes effect on D" when a validated version's `effective_from` is in the future, library + layer); edit form (shown with `designguard.rules.edit`) for the fields in `editable`, `effective_from` date, required "Reason for change" note; buttons by permission and open-version status: Save change (edit), Submit for validation (edit, open `draft`), Validate (validate, open `reviewed`, hidden with a plain note "You made this change, so another reviewer must validate it." when the current user created it), Send back (validate; needs a note); history list newest first, each with status tag, who/when, note and `field: old → new` lines. Copy: "Draft rules can only raise REVIEW, never FAIL." Errors from the engine show as an `Alert` with the engine's detail.

- [ ] **Step 1: Failing tests:** proxy unit cases (edit perm allowed for versions, view-only denied, validate needs validate perm, bad ids rejected); e2e `drafter proposes a value change, reviewer validates it, library shows the new value`: drafter@rcn.test edits `SCC-H-01` value to 8.5 with a note and submits; drafter sees no Validate button; reviewer@rcn.test validates; rule page shows "Validated by Riley Reviewer (training)", history shows `value: 9 → 8.5`; library row shows 8.5's rule without "Change pending". Screenshot the rule page at 1440 and 390 into `test-results/screens/governance/`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement. Reseed note: `npm run test:db`/e2e reseed automatically; local Docker needs `npx prisma db seed` (document in the report).
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run lint`, `npx playwright test designguard-rules designguard-home` → pass.
- [ ] **Step 5: Commit** `feat(web): rule review and approval pages`

### Task 6: Accuracy report page (web)

**Files:**
- Modify: `apps/web/src/components/designguard/SectionTabs.tsx` (tab `{ label: "Accuracy", href: "/designguard/accuracy" }` after "Rule library"; phones: the pill grid becomes 3+2 or wraps cleanly with no cut-off label)
- Modify: `apps/web/src/lib/dgProxy.ts` (`GET accuracy/runs`, `GET accuracy/runs/{N}` view; `POST accuracy/runs` view; long timeout for `/accuracy/runs` POST), `apps/web/src/lib/dgTypes.ts` (`DgGateRun`, `DgGateSummary`, `DgGateCase`)
- Create: `apps/web/src/app/(shell)/designguard/accuracy/page.tsx` + `loading.tsx`, `apps/web/src/components/designguard/AccuracyReport.tsx`
- Test: `apps/web/e2e/designguard-accuracy.spec.ts`, proxy unit cases

**Interfaces:**
- Consumes: Task 3 routes and shapes.
- Page: header "Accuracy (Gate 2)" + subtitle "Runs the fictional test set against the current rules. The gate needs zero false passes."; "Run accuracy check" button (shows progress; disables while running); latest run banner: GATE MET (pass tone) / GATE NOT MET (fail tone) with run time, who, rules fingerprint short (8 chars); KPI tiles: Checks, False passes (fail tone when > 0), Catch rate (%), False alarms, Downgraded; per-case table (case name, kind, checks with expected → actual `StatusTag`s, verdict tag), cases with false passes or errors first; history list (time, who, gate tag) — selecting one shows it. Empty state before any run. Print-friendly (`@media print` hides shell chrome is out of scope; just ensure the page prints legibly).

- [ ] **Step 1: Failing tests:** e2e `reviewer runs the accuracy check and sees GATE MET with zero false passes` (asserts banner text, "False passes" tile shows 0, a drawing case named for A1-0102-26 is listed, history has one entry); proxy unit cases; screenshots 1440/390.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run lint`, `npx playwright test designguard-accuracy designguard-home` → pass.
- [ ] **Step 5: Commit** `feat(web): Gate 2 accuracy report page`

### Task 7: Revisions in the job workspace (web)

**Files:**
- Modify: `apps/web/src/lib/dgProxy.ts` (`JOB_RULES`: `POST revisions` assess; `GET compare/{REV}/{REV}` view with `REV` = `([A-Z]{1,3}|current)`), `apps/web/src/lib/dgTypes.ts` (`DgProject` gains `revision`, `revisions`; `DgCompare`)
- Modify: `apps/web/src/components/designguard/DrawingsStep.tsx` (revision header "Revision B · current", "Start new revision" button with confirm dialog: "Revision A keeps its drawings and last results for comparison. The new revision starts with no drawings; manual measurements carry over." ; collapsible "Earlier revisions" list with each file's open/download link)
- Create: `apps/web/src/components/designguard/RevisionCompare.tsx`; Modify: `apps/web/src/components/designguard/ResultsStep.tsx` (render it when `revisions.length > 0`)
- Test: `apps/web/e2e/designguard-revisions.spec.ts`, proxy unit cases

**Interfaces:**
- Consumes: Task 4 routes and shapes.
- Compare card "Changes since Rev X": revision picker (`Segments` or select of earlier labels, default the latest earlier one); tiles New issues (fail tone if > 0), Resolved (pass tone), Status changed; finding lists with `StatusTag` from → to; measurement table showing only changed rows (toggle "Show all"); `missing_results` → an inline note "Run the assessment on Rev B to compare findings." Phones: lists stack, table uses `TableScroll` with `{ xs: 0, sm: 560 }` stacking like `RecentAssessments`.

- [ ] **Step 1: Failing tests:** e2e `drafter starts revision B, uploads a revised drawing and sees resolved and new issues`: on A1-0102-26 (seeded via the demo flow or API like `designguard-demo.spec.ts` does), run assessment, start new revision, upload `A1-0107-26.pdf` (the clean drawing) as Rev B, run → compare card shows `SCC-H-01` (or the job's FAIL rule) under Resolved; earlier revision lists the original file. Proxy unit cases. Screenshots 1440/390.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npx playwright test designguard-revisions designguard` → pass.
- [ ] **Step 5: Commit** `feat(web): drawing revisions and comparison in the job workspace`
