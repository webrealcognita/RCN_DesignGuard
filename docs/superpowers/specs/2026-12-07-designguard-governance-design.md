# DesignGuard: rule review and approval, Gate 2 accuracy report, drawing revisions

Date: 2026-12-07. Owner: Paul (development lead). Status: approved approach ("fix and approve, go with your picks").

## Why

The roadmap's Phase 2 needs these features, and none of them waits on RDMS, AWS, Microsoft sign-in or an LLM:

- **Rule review and approval.** Phase 3, the Victorian pilot, runs on rules a named, qualified reviewer has validated. That reviewer needs a place to correct a rule and sign it off. Editing JSON files in git is not that place.
- **Gate 2 accuracy report.** Phase 2 ends at the gate "passes the fictional test set with no false passes". Bill needs a dated report showing that result, and the report has to reflect the rules as they stand at the time.
- **Drawing revisions.** Drafters issue Rev B after fixing findings. Today a second upload sits beside Rev A, and their values clash as conflicting evidence. The team needs Rev B to replace Rev A, and needs to see what changed: values, new issues and resolved issues.

Sign-in stays as test sign-in (local users) until IT approves Microsoft sign-in and AWS.

## Goals

1. A user with permission to edit rules can correct a rule's values. The correction becomes a new **draft** version, with a required note. A different user who holds the validate permission can then **validate** it, and their name and date are recorded. Older versions become **superseded**. The full history is kept and visible.
2. The engine uses the right version of each rule:
   - the newest validated version that is in effect today;
   - if a rule has no validated version, its newest draft, which is treated as unvalidated, so a breach raises REVIEW, never FAIL.
3. A user can run the Gate 2 accuracy check against the current rules. It shows the following, with a clear GATE MET / GATE NOT MET result:
   - false passes, which must be 0;
   - catch rate;
   - false alarms;
   - per-case detail.

   Runs are kept as dated history.
4. On a job, a user can start a new drawing revision (Rev A, B, C...). Earlier revisions are kept read-only with their files and last results. The user can compare any earlier revision with the current one: measurement changes, new findings, resolved findings and status changes.

## Non-goals

- Creating brand-new rules or changing a rule's logic (`measure`, `type`, `patterns`, `applies_when`) in the UI. New rules still come from library JSON files or the compliance-guide publish flow.
- Microsoft sign-in, the RDMS link, AWS and AI features.
- Visual (pixel or vector) drawing overlay or diff. Comparison works on extracted values and findings. Geometry diff stays on the backlog.
- Exporting the accuracy report as PDF. The page is print-friendly instead.

## Anti-goals (failure even if it "works")

- Any path that lets a rule become validated without a named human validator and a date (invariant 4).
- The person who made an edit validating that same edit.
- The engine using an unvalidated edit as if it were validated, so that a FAIL comes from a draft.
- A report that says the gate is met while any expected issue came back PASS.
- A new revision that silently mixes Rev A and Rev B evidence.

## Constraints

- CLAUDE.md invariants 1 to 10 apply. In particular:
  - never output "compliant";
  - FAIL only on a validated rule with consistent evidence;
  - missing or conflicting evidence gives VERIFY;
  - access checks read permissions, never role names;
  - browsers never call the engine.
- Engine: PostgreSQL, schema `designguard`, Alembic migrations. Web: the Next.js shell, which reaches the engine only through the proxy allow-lists in `apps/web/src/lib/dgProxy.ts`.
- The existing look applies: MUI tokens, `SectionCard`, `KpiTile`, `Tag`, `TableScroll`. Layouts must fit 390, 1024, 1440 and 1870 px with no cut-off text and no sideways page scroll.
- Sample or fictional data only.

## Approaches considered

**Rule storage**
- **A. Overlay (chosen).** Library JSON files stay the baseline definitions. A new table holds versions that override fields of a file rule, keyed by library id and rule id. The loader applies the right version over the file rule.
  - This keeps files reviewable in git and keeps the guide publish flow untouched.
  - The engine change is one step in the loader.
- **B. Move everything into the database.** Cleaner long term, but it needs a full import and changes to the publish flow and its tests. It can be done later from the version table without losing anything.
- **C. Write edits back into the JSON files.** Rejected: the running engine would edit repo files, history would live in git, and there would be no per-user audit trail.

**Accuracy test set**
- **Chosen:** the existing `samples/test_cases.json` (manual measurements), plus drawing-based cases for the seven fictional demo jobs in `samples/demo/` (new file `samples/demo/expected.json`). The drawing cases are what test extraction, which is the real false-pass risk.
- **Rejected:** a separate test framework.

**Revisions**
- **Chosen:** revisions are a job-level list inside the project document. "Start new revision" snapshots the current files, manual values and results into the history, then clears the current files and results.
- **Rejected:** per-file "replace". A revision is a set of sheets, not one file.

## Design

### 1. Rule versions (engine)

New table `designguard.rule_versions`:
- `id`, `library_id`, `rule_id`, `version` (int, per rule, starting at 1);
- `fields` (JSONB, editable fields only);
- `status`: `draft` | `reviewed` | `validated` | `superseded`;
- `effective_from` (date, nullable = immediately);
- `note` (required);
- `created_by`, `created_at`;
- `reviewed_by`, `reviewed_at`;
- `validated_by`, `validated_on`.

Unique key: (`library_id`, `rule_id`, `version`).

**Editable fields:** `title`, `value` (number; only for rules whose type uses a value), `clause`, `source`, `corrective_action`, `severity` (`high` | `medium` | `low`).

**Flow:**
- **Edit:** creates version n+1 as `draft`, starting from the rule's current effective fields plus the change.
  - Only one open draft or reviewed version is allowed per rule. Editing again updates that open version, keeping its creator and adding to its note history.
- **Submit:** `draft` → `reviewed`. Done by the editor or anyone with edit permission; records `reviewed_by`.
- **Validate:** `reviewed` → `validated`.
  - Needs the validate permission.
  - The validator must differ from `created_by`.
  - Records the validator and today's date.
  - Any earlier validated version of that rule becomes `superseded`.
- **Reject:** `draft` or `reviewed` → back to `draft`, with a note. Needs the validate permission.

**Effective rule for the engine**, per rule:
1. Take the newest `validated` version whose `effective_from` is on or before today.
2. Otherwise, if the file rule itself is validated (library status validated or training, or an explicit `validated: true`) and no validated version exists, use the file rule.
3. If there is an open draft and no validated version or validated file rule, use the draft's fields with `validated: false`.

Overridden rules carry `rule_version` and `validated_by` / `validated_on` from the version, so findings show which version applied.

**Engine routes** (permissions are read from the acting user):
- `GET /api/rules/{library_id}/{rule_id}`: the rule, its effective version and full version history.
- `POST /api/rules/{library_id}/{rule_id}/versions`: needs `designguard.rules.edit`.
- `POST /api/rules/{library_id}/{rule_id}/versions/{n}/submit`: needs `designguard.rules.edit`.
- `POST /api/rules/{library_id}/{rule_id}/versions/{n}/validate`: needs `designguard.rules.validate`.
- `POST /api/rules/{library_id}/{rule_id}/versions/{n}/reject`: needs `designguard.rules.validate`.
- `GET /api/rules`: now also returns each rule's effective version number and whether an open draft or reviewed version exists.

Every action writes an activity entry.

### 2. Accuracy report (engine + web)

- **Run:** `POST /api/accuracy/runs` (needs `designguard.view`) runs every case in `samples/test_cases.json` and `samples/demo/expected.json` through the engine with the **current effective rules**. Demo cases use real extraction of the demo PDFs, with no manual values.
- **Classification** of each expected rule status:
  - **false pass:** expected FAIL, REVIEW or VERIFY, got PASS;
  - **missed:** the expected rule did not run;
  - **false alarm:** expected PASS, got FAIL or REVIEW;
  - **downgraded:** expected FAIL, got REVIEW or VERIFY;
  - **match**.
- **`expect_no_fail` cases:** any FAIL counts as a false alarm.
- **Summary:**
  - cases;
  - checks;
  - matches;
  - false passes;
  - false alarms;
  - downgraded;
  - catch rate = expected non-PASS checks flagged as non-PASS ÷ expected non-PASS checks.
- **Gate:** **met** when false passes = 0 and missed = 0.
- **Stored** in `designguard.accuracy_runs`: `id`, `run_at`, `run_by`, `summary` (JSONB), `cases` (JSONB), `rules_fingerprint` (a hash of the effective rule versions). Routes: `GET /api/accuracy/runs` (list), `GET /api/accuracy/runs/{id}`.
- **Web page** `/designguard/accuracy`, a new section tab "Accuracy":
  - a gate banner (GATE MET in the pass tone, GATE NOT MET in the fail tone);
  - KPI tiles;
  - a per-case table with expected vs actual, where false passes are listed first;
  - run history;
  - a "Run accuracy check" button.

### 3. Drawing revisions (engine + web)

**Project document additions:**
- `revision` (current label, starts "A");
- `revisions`: earlier revisions as `{label, started_at, closed_at, closed_by, files, manual, results}`.

Existing projects read as Rev A with no history.

**Routes:**
- `POST /api/projects/{pid}/revisions` (needs `designguard.assess`; body `{note?}`):
  - Under the project lock: snapshot `files`, `manual` and `results` into `revisions`.
  - Set the next label (A→B…Z, then AA).
  - Clear `files` and `results`. Manual values carry over into the new revision, because they are job measurements, not drawing values.
  - Refused (409) when the current revision has no files.
- `GET /api/projects/{pid}/compare?from=A&to=current`: compares the two revisions' results and returns:
  - measurement rows (measure, from value, to value, change);
  - finding rows: new (non-PASS in "to", absent or PASS in "from"), resolved (non-PASS in "from", PASS or absent in "to"), changed status, unchanged non-PASS.
  - If either revision has no results, the reply says which one, and the UI asks the user to run the assessment.

Old revision files stay downloadable. The job proxy allow-list in `dgProxy.ts` gains these routes.

**Web:**
- **Job workspace, Drawings step:** shows "Revision B (current)", a "Start new revision" button with a confirm dialog that explains what happens, and a collapsible list of earlier revisions and their files.
- **Results step:** when earlier revisions exist, shows a "Changes since Rev X" card with:
  - a revision picker;
  - tiles for new, resolved and changed findings;
  - a measurement change table.

### 4. Permissions and seed

New permissions: `designguard.rules.edit` ("Edit DesignGuard rules") and `designguard.rules.validate` ("Validate DesignGuard rules"). Seed:
- reviewer@rcn.test: both;
- drafter@rcn.test: `designguard.rules.edit` only.

That gives the demo two people: the drafter fixes a rule, and the reviewer validates it.

### 5. Rule library UI

- Each rule row opens a rule page: `/designguard/rules/[library]/[rule]`. It shows:
  - the current effective version (status tag, validated by and on, effective date);
  - an edit form for the editable fields, with a required change note;
  - Submit / Validate / Reject actions, shown according to permission;
  - the version history, newest first, with each field change shown as "old → new".
- The list gains status filters: "Has open change", Draft, Validated.
- Copy states plainly that draft rules can only raise REVIEW.

## Left to the builder

- Exact component split, and naming within existing conventions.
- Migration numbering.
- How the compare view lays out on phones, within the layout rules above.
- Whether rule-page actions use dialogs or inline buttons.

## Calls I made (Paul to check)

- The validator must be a different person from the editor (four-eyes).
- Only one open change per rule at a time.
- Manual measurements carry over into a new revision.
- Gate met = zero false passes and zero missed. Downgrades and false alarms are reported but don't fail the gate.
- The demo PDFs' expected statuses are set from the brief's intended errors and checked against the current engine. Where the two disagree, that's a finding to fix, not something to paper over.
- The builder check was skipped to save time; a final whole-branch review covers the risk.
