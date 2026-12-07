# DesignGuard MVP (Step 2b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working DesignGuard MVP inside RDMS Modules (job assessment in five steps, tracked actions with reviewer sign-off, rule library, compliance guides, DesignGuard home, demo pack) for next week's team demo.

**Architecture:** Next.js shell pages (server components read the engine through `engineJson`; client components write through web API routes). Two allow-listed proxy routes forward to existing engine routes with the service token and acting user; job-scoped routes resolve the engine project id from the job ref server-side, so the browser never supplies it. The engine stays as is apart from small gaps a screen needs.

**Tech Stack:** Next.js 14 app router, MUI (CssVars theme, DesignGuard tokens), Prisma 7 / PostgreSQL, Vitest, Playwright (msedge); FastAPI engine, pytest.

**Spec:** `docs/superpowers/specs/2026-12-04-designguard-mvp-design.md` (short design) and `docs/superpowers/specs/2026-12-03-rcn-platform-design.md` §5.8, §6 item 2. Bill's brief (sections 1, 2, 4, 5) is the source both argue from. Engine routes, request/response shapes and permissions: `services/designguard/app/main.py` (authoritative). The look and flow to reproduce: the standalone UI `services/designguard/static/app.js` + `index.html`.

## Global Constraints

- Never output "compliant". Best outcome text: "No breaches found against the configured rules". Outcome labels: `ACTION_REQUIRED` → "Action required", `REVIEW_REQUIRED` → "Review required", `NO_BREACHES` → "No breaches found".
- FAIL only on validated rules with consistent evidence; draft rule breach → REVIEW; missing/conflicting evidence → VERIFY. The UI shows these as the engine returns them and never re-grades.
- Every finding shown carries: rule_id, clause, requirement, actual, location (or "Not located"), explanation, corrective action.
- Browsers never call the engine. Web routes call it server-side with `X-Service-Token` and `X-Acting-User` (`engineFetch`).
- Access checks read permissions, never role names. Keys: `jobs.view`, `designguard.view`, `designguard.assess`, `designguard.guide.verify`, `designguard.guide.publish`, `designguard.action.signoff`.
- Reviewer = signed-in user. No screen asks for a typed reviewer name; bodies that the engine requires `by` in send `by: ""` (platform mode ignores it).
- AI features are not built. One labelled roadmap card only ("AI-assisted guideline reading — next stage, needs the AI gateway").
- Rule libraries are fictional/training and labelled; new demo rules carry "(fictional)" and `validated: false` unless a test needs a validated fictional rule (then `validated_by` "Training reviewer (fictional)").
- Look: DesignGuard tokens (`src/theme/tokens.ts`, CSS vars `--fail`, `--fail-bg`, `--verify`, `--verify-bg`, `--review`, `--review-bg`, `--pass`, `--pass-bg`, `--teal`, …), light and dark, 1440 and 390 widths usable.
- No controls that do nothing: a control is either working or not rendered.
- **Premium quality, responsive (Paul, 2026-12-04).** Every new or touched screen:
  - Spacing on the MUI 8px scale; page content in a consistent max-width column (1280px) with 24–32px gutters desktop, 16px phone; sections are cards (`--surface`, `--border`, 14px radius, `--shadow`) with 20–24px padding and a clear title row (title left, actions right, baseline-aligned).
  - Typography hierarchy from the theme (Plus Jakarta Sans): page title, section title, label (12–13px, `--muted`, 600), value (15px, `--text`); numbers tabular.
  - Buttons sentence case (never all caps), consistent heights (36 small / 44 primary), primary = teal gradient like the sign-in button, secondary = outlined; icons inline SVG like `SignInForm.tsx`.
  - No raw native controls: file inputs are a styled drop zone ("Drop PDF or DXF here, or browse"); selects/inputs are MUI outlined fields matching the sign-in fields.
  - Fact rows are a responsive grid (auto-fit, min 160px) that wraps cleanly; tables scroll horizontally inside their card on phones or collapse to stacked rows; steppers become a compact horizontal scroller on phones.
  - Empty, loading (skeletons) and error states designed, not plain text.
  - Checked at 1440, 1180, 860 and 390 widths, light and dark: no overflow, no clipped text, aligned edges.
- Sample/sanitised data only; no secrets or client data in the repo; never commit `.env`. Servers bind 127.0.0.1.
- Never run `docker compose down -v` or `prisma migrate reset`; don't touch other Docker containers.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Suites stay green: engine `python -m pytest -q`; web `npm test`, `npm run test:db`, `npm run test:e2e`, `npm run typecheck`, `npm run lint`, `npm run build`.

## Review Focus

1. Drafter (has `designguard.assess`, not `designguard.action.signoff`) moving an action to Closed → option not offered; a forced request gets the engine's 403 shown as a readable message, never a crash.
2. Engine down or slow mid-workflow → each screen shows an error alert with what to do, never an empty "no data" state or a blank page.
3. Job with no DesignGuard project or no assessment yet → later steps explain what to do first ("Upload a drawing first", "Not run yet"); report buttons absent until results exist.
4. Details or measurements changed after an assessment → engine clears results; Results and Report steps show "Re-run the assessment", never stale findings.
5. Proxy given an unknown path, `..`, an encoded slash, a wrong method, or `/demo` → 404/405 from the web route, nothing forwarded to the engine.
6. Phone width (390) and dark mode on every new screen → no horizontal page scroll, readable status colours, usable stepper and tables. Each UI task's e2e saves screenshots (1440 light, 1440 dark, 390 light) to `apps/web/test-results/screens/<task>/` for the reviewer to inspect.

---

### Task 1: Engine proxy foundation and shared types

**Files:**
- Create: `apps/web/src/lib/dgTypes.ts` (client-safe types), `apps/web/src/lib/dgProxy.ts` (allow-list + forwarder, server-only)
- Create: `apps/web/src/app/api/jobs/[ref]/designguard/[...rest]/route.ts`, `apps/web/src/app/api/designguard/[...path]/route.ts`
- Modify: `apps/web/src/lib/designguard.ts` (export `engineJson`, widen `ensureJobProject`, add `saveJobDetails`), `apps/web/src/app/api/jobs/[ref]/designguard/route.ts` (add `PUT`)
- Test: `apps/web/tests/unit/dgProxy.test.ts`, `apps/web/tests/db/designguardProxy.test.ts`

**Interfaces:**
- Consumes: `engineFetch(path, user, init?, timeoutMs?)`, `actingUser(session)` (`src/lib/engine.ts`); `guard(refParam, perm)`, `err`, `engineErr` (`src/lib/dgRoute.ts`); `EngineError`, `ENGINE_TIMEOUT`, `getJobProject`, `ensureJobProject` (`src/lib/designguard.ts`); `can`, `getSession`.
- Produces:
  - `dgTypes.ts`: `Outcome`, `Status = "FAIL"|"REVIEW"|"VERIFY"|"PASS"`, `DgMeta`, `DgLibrary {id,name,status,rule_count}`, `DgProject` (all ProjectIn fields + `id, job_ref, created, files: DgFile[], manual, results: DgResults|null, actions: DgAction[]`), `DgFile {id,name,key,type,pages,measures,warnings,uploaded}`, `DgResults` (full: `assessed_at, outcome, outcome_text, summary, rules_applied, rules_validated, rules_draft, not_applicable, findings, measures`), `DgFinding` (all engine finding fields), `DgMeasurement` (base and derived entry), `DgRuleRow` (`/rules` project shape), `DgLibraryRule` (`/api/rules` shape), `DgAction`, `ACTION_STAGES = ["Open","In progress","Re-check","Sign-off","Closed"] as const`, `DgActivity`, `DgGuideSummary`, `DgGuide`, `DgGuideRow`, `DgReference`, `OUTCOME_LABEL: Record<Outcome,string>`.
  - `designguard.ts`: `engineJson<T>(path: string, user: ActingUser, init?: RequestInit, timeoutMs?: number): Promise<T>` (same error mapping as `call`/`fail`); `saveJobDetails(job: JobLike, details: DgDetailsIn, user): Promise<DgProject>` = `ensureJobProject` then `PUT /api/projects/{pid}`; `DgDetailsIn = {council, estate, client, zone, overlays, density_code, drafter, revision}`. Name/state/address/suburb/lot always come from the RDMS job (read-only in DesignGuard).
  - `dgProxy.ts`: `type ProxyRule = {method, pattern: RegExp, perm: Permission, kind: "json"|"binary"|"multipart"}`; `JOB_RULES: ProxyRule[]` (patterns relative to `/api/projects/{pid}/`), `GLOBAL_RULES: ProxyRule[]` (relative to `/api/`); `matchRule(rules, method, segments: string[]): ProxyRule | "not_found" | "method_not_allowed"`; `forward(req: Request, user: ActingUser, enginePath: string, rule: ProxyRule): Promise<Response>` (JSON → `NextResponse.json`; binary → stream body with engine `content-type` and `content-disposition`; multipart → pass the FormData through; engine `{detail}` → `{error}` with engine status; 503/504 as `EngineError`).
  - Job route: `GET|POST|PUT|DELETE /api/jobs/[ref]/designguard/[...rest]` → `guard(ref, rule.perm)` → project from `getJobProject` (404 "No DesignGuard project for this job yet." if none) → forward to `/api/projects/{pid}/{rest}`.
  - Global route: `GET|POST|PUT|PATCH|DELETE /api/designguard/[...path]` → session (401 "Sign in required") → `can(s, rule.perm)` (403 "No access") → forward to `/api/{path}`.
  - `PUT /api/jobs/[ref]/designguard` body `DgDetailsIn` → `saveJobDetails` → `{project}`; perm `designguard.assess`.

Allow-list (exact; segment patterns: `FID = [0-9a-f]{8}|UUID`, `AID = [0-9a-f]{8}`, `PID = \d{14}-[0-9a-f]{6}`, `GID = [a-z0-9-]+`):

| Route | Method | Path | Perm | Kind |
|---|---|---|---|---|
| job | GET | `rules` | designguard.view | json |
| job | GET, PUT | `measurements` | view / assess | json |
| job | GET | `files/{FID}` | designguard.view | binary |
| job | DELETE | `files/{FID}` | designguard.assess | json |
| job | GET | `report.pdf`, `report.csv` | designguard.view | binary |
| job | GET | `annotated/{FID}.pdf` | designguard.view | binary |
| job | POST | `actions` | designguard.assess | json |
| job | PUT | `actions/{AID}` | designguard.assess | json |
| global | GET | `meta`, `rules`, `actions`, `activity`, `projects` | designguard.view | json |
| global | PUT | `projects/{PID}/actions/{AID}` | designguard.assess | json |
| global | GET | `guides`, `guides/{GID}` | designguard.view | json |
| global | GET | `guides/{GID}/file` | designguard.view | binary |
| global | POST | `guides` | designguard.guide.verify | multipart |
| global | PATCH, DELETE | `guides/{GID}` | designguard.guide.verify | json |
| global | PUT | `guides/{GID}/rows`, `guides/{GID}/review` | designguard.guide.verify | json |
| global | POST | `guides/{GID}/compare` | designguard.guide.verify | json |
| global | POST | `guides/{GID}/publish` | designguard.guide.publish | json |
| global | GET | `reference/wa-rcodes` | designguard.view | json |
| global | POST | `reference/wa-rcodes/verify` | designguard.guide.verify | json |

`activity` forwards the `limit` query param only. Long calls (`POST guides`, `compare`, `publish`, binary reports) use a 120000 ms timeout; others the 5000 ms default.

- [ ] **Step 1: Write failing unit tests** in `tests/unit/dgProxy.test.ts`:
  - `every allow-list row matches its own path and method` (table-driven over the rows above; asserts `rule.perm` and `rule.kind`).
  - `unknown paths are not_found`: `["demo"]`, `["projects"]` with POST, `["..","meta"]`, `["files","..%2Fx"]`, `["files","not-a-uuid"]`, `["guides","Bad_ID"]`, `[]`.
  - `wrong method is method_not_allowed`: DELETE `measurements`, POST `rules`.
  - `forward streams binary with engine content-type and disposition` (fetch mock returns `application/pdf` + `inline; filename="x.pdf"`).
  - `forward maps engine detail to error with same status` (409 `{detail:"Run the assessment first."}` → 409 `{error:"Run the assessment first."}`), and 422 list detail → first `msg`.
  - `forward passes multipart FormData unchanged` (asserts fetch received a FormData with `file` and `name`).
- [ ] **Step 2: Run** `cd apps/web; npx vitest run tests/unit/dgProxy.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `dgTypes.ts`, `dgProxy.ts`, `engineJson`, `saveJobDetails`, the two catch-all routes and `PUT` on the job designguard route. Confirm Next.js resolves `/api/jobs/X/designguard/files/{FID}` to the catch-all while `POST .../files` still hits `files/route.ts` (the db test below pins it).
- [ ] **Step 4: Run unit tests** — Expected: PASS.
- [ ] **Step 5: Write failing db tests** in `tests/db/designguardProxy.test.ts` (pattern of `tests/db/designguardRoutes.test.ts`: mocked session via `sessionFor(email)`, stubbed fetch):
  - `job proxy resolves project id server-side` — GET `measurements` for `A1-0002-26` calls engine `/api/projects/<pid>/measurements` where `<pid>` came from the stubbed `/api/jobs/A1-0002-26/project`.
  - `job proxy 404 when the job has no project` — error "No DesignGuard project for this job yet.", engine measurements never called.
  - `estimator gets 403 before any engine call` (job and global routes).
  - `drafter cannot publish a guide` — POST `guides/x-1/publish` → 403, no fetch.
  - `PUT details sends job fields from RDMS, not the body` — body tries `state:"NSW"`; engine receives the job's state `VIC`.
  - `GET files/{uuid} reaches the catch-all; POST files still uploads` — both routes resolve.
- [ ] **Step 6: Run** `npm run test:db` — Expected: new tests FAIL then, after any fixes, all PASS. Run `npm test`, `npm run typecheck`, `npm run lint` — PASS.
- [ ] **Step 7: Commit** `feat(web): allow-listed DesignGuard engine proxy and shared types`.

### Task 2: Job DesignGuard workspace — stepper, Property & rules, Drawings

**Files:**
- Create: `apps/web/src/components/ui/{SectionCard.tsx, FactGrid.tsx, FileDropZone.tsx, EmptyState.tsx, KpiTile.tsx, AppButton.tsx}` (shared premium UI kit, used by every later task), `apps/web/src/app/(shell)/jobs/[ref]/designguard/page.tsx`, `apps/web/src/components/designguard/{Workspace.tsx, Stepper.tsx, DetailsStep.tsx, DrawingsStep.tsx, StatusTag.tsx, OutcomeBanner.tsx}`
- Modify: `apps/web/src/components/designguard/DesignGuardPanel.tsx` (job page card becomes a summary + "Open DesignGuard" link), `apps/web/src/app/(shell)/jobs/[ref]/page.tsx` (redesigned: header, fact grid card, revisions card, DesignGuard summary card — today it is unstyled text, a raw "Choose File" input and an all-caps grey button), `apps/web/src/components/PageHeader.tsx` if needed for alignment; restyle `apps/web/src/app/(shell)/jobs/page.tsx` (jobs list) and `apps/web/src/app/(shell)/page.tsx` (start page) with the same kit so the whole shell matches
- Test: `apps/web/tests/unit/dgStepper.test.ts`, `apps/web/e2e/designguard.spec.ts` (extend)

**Interfaces:**
- Consumes: Task 1 types, `engineJson`, job routes (`PUT /api/jobs/[ref]/designguard`, `POST .../files`, `DELETE .../files/{fid}`, `GET .../files/{fid}`), `getJob`, `designguardStatus`.
- Produces: UI kit — `SectionCard({title, subtitle?, actions?, children})`, `FactGrid({items: {label, value}[]})`, `FileDropZone({accept, multiple, disabled?, onFiles(files: File[])})` (keyboard and click accessible, label "Drop PDF or DXF here, or browse"), `EmptyState({icon?, title, body?, action?})`, `KpiTile({label, value, hint?, tone?: Status|"neutral"})`, `AppButton` (MUI Button wrapper: `variant="primary"|"secondary"|"danger"`, sentence case); `StatusTag({status: Status, count?: number})`, `OutcomeBanner({results: DgResults})` (used by Tasks 3–5); `stepState(project: DgProject|null): {step: StepKey, done: Record<StepKey, boolean>, sub: Record<StepKey,string>}` with `StepKey = "details"|"drawings"|"measurements"|"results"|"report"`; page URL `?step=<StepKey>`.

Behaviour:
- Page: `requireSession`, `jobs.view` and `designguard.view` (else `NoAccess`); loads job, `designguardStatus`, project (may be null), and in parallel `GET /api/projects/{pid}/rules` when a project exists. Engine down → `EngineStatusAlert` and no steps; project load error → error Alert "Could not load DesignGuard data. Try again shortly."
- Header: PageHeader eyebrow job ref, title "DesignGuard assessment", subtitle address; fact row Project, State, Council, Estate, Client (library names from `meta.libraries`, "Not set" when empty); outcome banner when results exist.
- Stepper (five steps, number or tick, sub-label): Property & rules ("Saved" / "Set council, estate, client"), Drawings ("N files" / "Upload drawings"), Measurements ("Check values" / "After upload"), Results (outcome label / "Not run yet"), Report ("Ready" / "After assessment"). Default step: results if assessed, else measurements if files, else drawings if project, else details.
- Property & rules: read-only Name/State/Address/Suburb/Lot from the job with note "Edit these on the job"; selects Council (`libraries.councils[state]`), Estate (`libraries.estates[state]`), Client (`libraries.clients`), each option suffixed "(draft)"/"(training)" by status; Zone select (`meta.zones`); Overlays checkboxes (`meta.overlays`); Density code only when state is WA; Drafter; Revision. Warning when `states_configured` lacks the job's state. "Save details" (hidden without `designguard.assess`) → `PUT /api/jobs/[ref]/designguard` → toast + `router.refresh()`. Below: "Rules that will be checked" table (Rule id, Title + clause, Layer, Status tag validated/draft) with hint "N rules apply (v validated, d draft)"; not-applicable rules collapsed.
- Drawings: drop zone + file input (label "Upload drawings (PDF or DXF)", multiple) → sequential `POST .../files`; per-file progress and error message; table File (link to original via job proxy), Pages, Values found (count of measure keys), Warnings, Remove (confirm dialog; `designguard.assess` only). "Review measurements" button → `?step=measurements`.
- Job page panel: files count, outcome banner/summary tags if assessed, "Open DesignGuard" button → `/jobs/[ref]/designguard`. Keep the existing upload control removed from the job page (upload lives in the workspace).

- [ ] **Step 1: Write failing unit test** `tests/unit/dgStepper.test.ts`: `stepState(null)` → step `details`; project without files → `drawings`; with files no results → `measurements`; with results → `results`, `sub.results === "Action required"` for `ACTION_REQUIRED`; `StatusTag` markup contains `var(--fail)` for FAIL.
- [ ] **Step 2: Run** `npx vitest run tests/unit/dgStepper.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the page and components.
- [ ] **Step 4: Run unit tests** — PASS.
- [ ] **Step 5: Extend e2e** `e2e/designguard.spec.ts` (update the existing panel tests to the new link): `reviewer sets council, estate and client on a VIC job and sees the rules preview` (job `A1-0002-26`, choose "Sample City Council", "Riverbend Estate", demo builder; table lists at least one estate rule); `reviewer uploads the training PDF in the workspace and sees it listed with pages`; `estimator cannot open the workspace` (NoAccess); `drafter can upload a drawing` (drafter has `designguard.assess`).
- [ ] **Step 6: Run** `npm run test:e2e` (and `npm test`, typecheck, lint) — PASS.
- [ ] **Step 7: Commit** `feat(web): DesignGuard job workspace with details and drawings steps`.

### Task 3: Measurements, Results and Report steps

**Files:**
- Create: `apps/web/src/components/designguard/{MeasurementsStep.tsx, ResultsStep.tsx, FindingCard.tsx, ReportStep.tsx}`
- Modify: `Workspace.tsx`, the workspace page (load measurements when files exist)
- Test: `apps/web/tests/unit/dgFindingCard.test.ts`, `apps/web/e2e/designguard.spec.ts`

**Interfaces:**
- Consumes: Task 1 job routes (`GET|PUT measurements`, `POST .../assess` existing route, `POST actions`, binary report routes), Task 2 `StatusTag`, `OutcomeBanner`, `stepState`.
- Produces: `FindingCard({finding: DgFinding, tracked: boolean, canAssess: boolean, onTrack(fid, owner)})`; `filterFindings(findings, filter: "attention"|Status|"all"): DgFinding[]`.

Behaviour:
- Measurements: table Measure, From drawings (value + unit + "file p.N"; several values listed), Manual entry (number input, unit adornment, empty = not set), Used (value + tag: "conflict" VERIFY colour, "differs from drawing" REVIEW colour, "missing" VERIFY colour, "manual"/"drawing"). Derived section "Calculated" (value or "Needs: <missing inputs>", "from A ÷ B"). Buttons "Save measurements" and "Save and run assessment" (assess perm only). Validation errors from the engine (negative, unknown) shown inline/toast. Save clears results → stepper updates after refresh.
- Results: no results → "Not run yet" + "Run assessment" (needs files; else link to Drawings). With results: OutcomeBanner (`outcome_text`, "N rules checked (v validated, d draft) · assessed <local time>"), "Re-run assessment"; filter chips "Needs attention (n)" (default, non-PASS), FAIL, REVIEW, VERIFY, PASS with counts, "All (n)". FindingCard: header status tag, "F-001 Title", "layer · rule_id", "Draft rule" tag when `!validated`; facts grid Required (`requirement`), Design (`actual`), Location (`location` or "Not located"), Clause; "Why it was flagged" (`explanation`), "Corrective action" (`corrective_action`); evidence list (source, page) collapsed. Non-PASS cards: "Create tracked action" (assess perm) → small dialog Owner (free text, suggestions Drafting team / Design manager / Reviewer) → `POST actions {fid, owner}`; tracked findings show "Tracked on Actions board". 409 "Finding not found. Re-run the assessment first." shown as message.
- Report: no results → "Run the assessment first." With results: "Open PDF report" (new tab, job proxy `report.pdf`), "Download CSV", one "Marked-up <file name>" per PDF file (`annotated/{fid}.pdf`), summary tags, and the not-applicable rules list.

- [ ] **Step 1: Write failing unit tests** `tests/unit/dgFindingCard.test.ts`: card markup contains requirement, actual, clause, explanation, corrective action and "Not located" when `location` empty; PASS card has no "Create tracked action"; draft finding shows "Draft rule"; `filterFindings(..., "attention")` excludes PASS; no rendered text matches `/\bcompliant\b/i`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Extend e2e:** `reviewer runs the training assessment and reads a FAIL finding with clause and corrective action`; `manual measurement that differs is flagged and re-run shows it`; `report PDF and marked-up drawing download with application/pdf` (assert response content-type via `page.request`); `changing details clears results and Results says Not run yet`.
- [ ] **Step 6: Run** all web suites — PASS.
- [ ] **Step 7: Commit** `feat(web): measurements, results and report steps`.

### Task 4: Tracked actions

**Files:**
- Create: `apps/web/src/app/(shell)/designguard/actions/page.tsx`, `apps/web/src/components/designguard/{ActionsBoard.tsx, ActionCard.tsx}`
- Modify: `ResultsStep.tsx` (job actions summary strip with link), `Workspace.tsx`
- Test: `apps/web/tests/unit/dgActions.test.ts`, `apps/web/e2e/designguard-actions.spec.ts`

**Interfaces:**
- Consumes: global proxy `GET actions`, `PUT projects/{PID}/actions/{AID}`; job proxy `PUT actions/{AID}`; `ACTION_STAGES`, `StatusTag`.
- Produces: `stagesFor(canSignoff: boolean): Stage[]` (Closed only when true); `ActionCard({action, canAssess, canSignoff, onMove})`.

Behaviour:
- Board page `/designguard/actions` (`designguard.view`): KPIs Open (not Closed), Awaiting sign-off (`Sign-off`), Closed; five stage columns with counts; card: finding status tag, rule_id (mono), title, job link (project `job_ref` → `/jobs/<ref>/designguard?step=results`), corrective action, "Owner: X", "Signed off by Y" when set, Stage select (assess perm; Closed option only with `designguard.action.signoff`), Owner edit (inline text, save on blur). Moving to Closed records the signed-in user (engine sets it; no name prompt). Empty state: "No tracked actions yet. Create one from a finding on a job's Results step."
- Engine 403/422 shown as a toast with the engine message; card stays in its column.

- [ ] **Step 1: Failing unit tests:** `stagesFor(false)` excludes "Closed"; `stagesFor(true)` equals `ACTION_STAGES`; ActionCard markup shows "Signed off by Riley Reviewer (training)" when set.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: e2e** `designguard-actions.spec.ts`: reviewer creates an action from a FAIL finding, moves it Open → Sign-off → Closed, card shows "Signed off by Riley Reviewer (training)"; drafter sees no Closed option; estimator gets NoAccess on `/designguard/actions`.
- [ ] **Step 6: Run** all web suites — PASS. **Step 7: Commit** `feat(web): DesignGuard actions board with reviewer sign-off`.

### Task 5: DesignGuard home, rule library and section navigation

**Files:**
- Create: `apps/web/src/app/(shell)/designguard/layout.tsx` (section tabs), `apps/web/src/app/(shell)/designguard/rules/page.tsx`, `apps/web/src/components/designguard/{SectionTabs.tsx, GradingLegend.tsx}` (KPI tiles use the Task 2 `KpiTile`)
- Modify: `apps/web/src/app/(shell)/designguard/page.tsx` (replace the status table stub)
- Test: `apps/web/tests/unit/dgHome.test.ts`, `apps/web/e2e/designguard-home.spec.ts`

**Interfaces:**
- Consumes: `engineJson` for `/api/projects`, `/api/actions`, `/api/activity?limit=8`, `/api/rules`, `/api/meta`; `StatusTag`, `OUTCOME_LABEL`.
- Produces: `homeTotals(projects, actions): {assessed, notAssessed, fail, verify, review, openActions}`; `SectionTabs` tabs: Overview `/designguard`, Actions `/designguard/actions`, Rule library `/designguard/rules`, Compliance guides `/designguard/guides` (guides tab only renders once Task 6 lands — Task 5 renders it from a list so Task 6 adds one entry).

Behaviour:
- Home: hero "Compliance overview" (subtitle: drawings checked against layered national → state → council → estate → client rules); KPI tiles Jobs assessed ("N not assessed yet"), FAIL "Breaches of validated rules", VERIFY "Missing or conflicting evidence", REVIEW "Draft-rule breaches for a reviewer", Open actions; "Recent assessments" table (Job ref link → workspace, name/address, State, F/R/V/P tags, outcome label, assessed date) with segments All / With issues / No breaches found; right column: Recent activity (engine activity, 8 items, actor + text + time), "How findings are graded" legend (FAIL/REVIEW/VERIFY/PASS one line each, matching invariants), roadmap card "AI-assisted guideline reading — next stage, needs the AI gateway" (no button). Projects without `job_ref` (standalone) are excluded.
- Rule library: KPIs Rules loaded, Validated, "Draft · awaiting reviewer"; note "Draft rules can only raise REVIEW, never FAIL."; segments All / Draft / Validated; layer filter; table Rule (id + title), Clause / source, Layer, Library (name, status, version), Status (validated by/on, or Draft). Libraries panel: per state councils/estates/clients with status and rule counts (from `meta.libraries`).
- Engine down → `EngineStatusAlert` and no tiles.

- [ ] **Step 1: Failing unit tests:** `homeTotals` counts FAIL/VERIFY/REVIEW across projects' summaries, open actions exclude Closed, `notAssessed` counts `outcome == null`; legend markup has no `/\bcompliant\b/i`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: e2e** `designguard-home.spec.ts`: after an assessment (reuse helper from Task 3 spec), home shows the job in Recent assessments with its outcome label and the FAIL tile > 0; rule library "Draft" segment shows only draft rows; tabs navigate.
- [ ] **Step 6: Run** all web suites — PASS. **Step 7: Commit** `feat(web): DesignGuard home and rule library`.

### Task 6: Compliance guides

**Files:**
- Create: `apps/web/src/app/(shell)/designguard/guides/page.tsx`, `apps/web/src/app/(shell)/designguard/guides/[gid]/page.tsx`, `apps/web/src/app/(shell)/designguard/guides/reference/page.tsx`, `apps/web/src/components/designguard/guides/{GuideUpload.tsx, GuidesTable.tsx, GuideHeader.tsx, RowsTab.tsx, ResultsTab.tsx, DecidePanel.tsx, PublishTab.tsx, ReferenceTable.tsx}`
- Modify: `SectionTabs.tsx` (add Compliance guides)
- Test: `apps/web/tests/unit/dgGuides.test.ts`, `apps/web/e2e/designguard-guides.spec.ts`

**Interfaces:**
- Consumes: global proxy guide and reference routes (Task 1 table), `DgGuide*`, `DgReference`, `StatusTag`.
- Produces: `guideStatus(g: DgGuideSummary): "Text not readable"|"Published <date>"|"In review"|"Not checked"`; `RESULT_LABEL` (`match` "Matches R-Codes", `mismatch` "Differs from R-Codes", `source_needed` "Source needed", `needs_judgement` "Needs judgement", `not_in_reference` "Not in reference").

Behaviour (WA R-Codes workflow as the engine implements it; no typed names anywhere — send `by: ""`):
- List: header + "Upload guide" (guide.verify only) → form Name, Authority (council / estate / state-wide), Short name (slug, `[a-z0-9-]+` validated client-side), State, Links (one "label | url" per line → JSON list), PDF → multipart POST. 3-step explainer "1 · DesignGuard checks", "2 · Results", "3 · Human verification". R-Codes reference card (Verified/Not verified + "View reference values"). Table Guide, Rows, Matches, Differs, Source needed, Judgement, Decided d/c, Status, Open.
- Reference page: density-code select; table Item, Value, Applies, Source (table, page, clause); "Verify reference library" (guide.verify) → confirm dialog naming the signed-in user → POST verify.
- Guide page: header with "Edit details" (name/links always; authority/slug/state locked after publish) and "Delete guide" (confirm); warning when the reference is unverified; KPI row; tabs Rows / Check results / Publish; "Check against R-Codes" (POST compare).
  - Rows tab: guide PDF in an `<iframe>` from the global proxy `guides/{gid}/file` beside an editable table (item, sub, R-Codes figure key select, one column per code, reference); "Confirm rows" → PUT rows then POST compare.
  - Check results tab: filters attention / Differs / Source needed / Needs judgement / Undecided / All; table Item, Code, Guide, R-Codes, Source, Result chip, Guide's own status, Decision; "Decide"/"Change" → DecidePanel radios accept / correct / not_applicable, corrected value (single figure with unit), citation (required when accepting a mismatch or source_needed), note → PUT review. Engine 422 messages shown inline.
  - Publish tab: KPIs Decided / Undecided, list of undecided cells, "Publish verified rules" (guide.publish only) → confirm dialog naming the signed-in user → POST publish → toast "N rules published".
- Drafter (view only) sees lists and guides without any write control.

- [ ] **Step 1: Failing unit tests:** `guideStatus` for unreadable, published, decided>0, none; `RESULT_LABEL` complete for the five engine statuses; links parser turns `"Council site | https://example.org"` into `[{label:"Council site", url:"https://example.org"}]` and drops blank lines.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: e2e** `designguard-guides.spec.ts` using the engine test guide fixture PDF (see `services/designguard/tests/guide_fixtures.py` for how a readable guide PDF is produced; generate one into the test's temp dir or add a small fictional `samples/guides/fictional-guide.pdf` via `scripts/make_samples.py`): reviewer uploads a guide, sees rows, confirms rows, runs the check, verifies the reference, decides a cell, publishes; drafter sees no Upload/Publish controls.
- [ ] **Step 6: Run** all web suites and engine pytest — PASS. **Step 7: Commit** `feat(web): compliance guides in the shell`.

### Task 7: Demo pack — fictional Victorian jobs, loader, full-flow test, demo script

**Files:**
- Modify: `services/designguard/scripts/make_samples.py` (add demo drawings), `services/designguard/samples/test_cases.json`, `apps/web/prisma/seed.ts` (demo jobs), `apps/web/package.json` (script `demo:load`), `README.md`
- Create: `services/designguard/samples/demo/*.pdf` (generated), `apps/web/scripts/demoLoad.ts`, `apps/web/e2e/designguard-demo.spec.ts`, `docs/demo/designguard-demo-script.md`
- Possibly modify (only if a case has no rule): `services/designguard/rules/{states/VIC.json, councils/VIC/sample-city-council.json, estates/VIC/riverbend-estate.json, clients/demo-builder.json}`
- Test: `services/designguard/tests/test_engine.py` (demo case assertions), the new e2e

**Interfaces:**
- Consumes: everything above; `ensureJobProject`, `saveJobDetails`, `writeStoredFile`, `jobFileKey`, `addStoredDrawing`, `runAssessment`, `db`.
- Produces: seeded VIC jobs (all "(training)"), demo PDFs, `npm run demo:load`.

Demo jobs (VIC, council `sample-city-council`, estate `riverbend-estate`, client `demo-builder`; refs follow `JOB_REF_RE`, e.g. `A1-0101-26` … `A1-0106-26`), one per Bill §4B case, each with one drawing PDF whose text values produce the named outcome:
1. Setback infringement → front setback below the estate minimum → FAIL (validated rule) or REVIEW (draft) — whichever the library says; the script states which and why.
2. Excessive building height → height above the maximum.
3. Site coverage → footprint/site area above the coverage limit (derived `site_coverage_pct`).
4. Missing measurements/documentation → no building height on the drawing → VERIFY.
5. Conflicting drawing information → two different site areas on two sheets → VERIFY + SYS-CONFLICT.
6. Incorrect/missing design details → client `demo-builder` required item absent (`required`/`text_present` rule) → finding with corrective action.
Plus `A1-0107-26` "clean" job → "No breaches found against the configured rules".

- [ ] **Step 1: Failing engine test** in `tests/test_engine.py`: `test_demo_cases_produce_expected_statuses` — for each generated demo PDF, extract + assess with the case's project settings and assert the expected rule status per case (table in the test); assert the clean case outcome text equals "No breaches found against the configured rules". Add matching entries to `samples/test_cases.json`.
- [ ] **Step 2: Run** `cd services/designguard; python -m pytest -q tests/test_engine.py -k demo` — FAIL (files missing).
- [ ] **Step 3: Generate** demo PDFs in `make_samples.py` (`python scripts/make_samples.py`); add fictional rules only where a case lacks one (each with clause, "(fictional)" source, and a `test_cases.json` case).
- [ ] **Step 4: Run** engine pytest — PASS.
- [ ] **Step 5: Seed + loader:** add the seven jobs to `seed.ts` (seed db test updated for counts); `scripts/demoLoad.ts` (run with `npm run demo:load`, needs the stack up and `DATABASE_URL`, `FILE_STORE_DIR`, `DESIGNGUARD_URL`, `ENGINE_SERVICE_TOKEN` from `.env`): for jobs 0101–0106, set details, store the drawing (core `File` row + bytes), register it, run the assessment, as the reviewer acting user; leave `A1-0107-26` unloaded for the live upload in the demo. Idempotent (skips a job that already has files).
- [ ] **Step 6: e2e** `designguard-demo.spec.ts`: full drafter flow on `A1-0107-26` — sign in as drafter, open job, set details, upload the clean PDF, check measurements, run assessment, see "No breaches found against the configured rules", open PDF report; then reviewer creates/closes an action on setback job `A1-0101-26` after loading it through the UI.
- [ ] **Step 7: Demo script** `docs/demo/designguard-demo-script.md` (~1 page, for the presenter): setup commands (`docker compose up -d --build`, seed, `npm run demo:load`), sign-in accounts (password = `SEED_PASSWORD`), the 10-minute walk-through mapped to Bill's brief sections (1 workflow, 2 layered/validated rules, 4B cases, 5 actions + AI roadmap), and "what is not real yet" (fictional rules, no AI, local sign-in).
- [ ] **Step 8: Run** all suites (engine, web unit/db/e2e, typecheck, lint, build) — PASS. Rebuild the Docker stack (`docker compose up -d --build`, never `-v`), run `npm run demo:load` against it, and screenshot home, a results page and the actions board at 1440 light/dark into the scratchpad for the final report.
- [ ] **Step 9: Commit** `feat: DesignGuard demo pack (fictional VIC jobs, loader, script)`.
