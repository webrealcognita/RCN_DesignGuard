# RCN AI Quality Gate on the RDMS Modules platform — design

Date: 2026-12-12. Build step 3 of `2026-12-03-rcn-platform-design.md`. Source: Bill's v0.4 pilot
(`docs/quality_gate/v04_reference/`, read-only reference) and the "AI Quality Gate Roadmap" tab of the RDMS Intelligent
Platform roadmap doc.

## 1. Goal

Quality Gate runs inside RDMS Modules: one sign-in, one menu, platform jobs, PostgreSQL, the shared file store and the
DesignGuard look. v0.4's workflow rules are kept exactly; its demo role picker, SQLite, local data folder, plain HTML
screens and direct OpenAI calls are replaced. The client-facing pieces (approval portal, completion message, completion
report) look premium enough to show a builder.

Out of scope (later steps): AI calls (AI gateway, step 4: needs the approved AI provider), real email (Microsoft 365),
the RDMS webhook (RDMS API not provided), knowledge base, CAD/Bluebeam connectors.

## 2. Words

- **Job**: the platform job (`core.jobs`, RDMS-format ref such as `A1-0001-26`).
- **Markup round** ("round"): one set of client markups for a job, taken through the gate. Numbered per job: R1, R2, ….
- **Change register**: the round's tasks (one per client redline).
- **Check**: a finding from the quality check: `PASS`, `FAIL` or `REVIEW`.

## 3. Workflow (kept from v0.4)

Statuses, exactly: `INTAKE_REVIEW → AWAITING_CLIENT_APPROVAL → APPROVED_FOR_DRAFTING → IN_PROGRESS → READY_FOR_LEAD →
READY_FOR_QA → READY_TO_NOTIFY → CLOSED`. Client rejection → `INTAKE_REVIEW`; Team Leader or QA return → `IN_PROGRESS`.

| Status | Label | Stage (stepper, 7) |
|---|---|---|
| INTAKE_REVIEW | Intake review | 1 Markup intake |
| AWAITING_CLIENT_APPROVAL | Awaiting client | 2 Client approval |
| APPROVED_FOR_DRAFTING | Approved for drafting | 3 Drafting |
| IN_PROGRESS | Drafting | 3 Drafting |
| READY_FOR_LEAD | Team Leader review | 5 Team Leader |
| READY_FOR_QA | QA/QC review | 6 QA/QC |
| READY_TO_NOTIFY | Ready to notify client | 7 Client notified |
| CLOSED | Closed | 7 Client notified (done) |

Stage 4 "Quality check" is the `verify` action that moves `IN_PROGRESS → READY_FOR_LEAD`; time capture runs inside
Drafting.

Gates, exactly as v0.4:
- Intake: 1–12 files per upload, each ≤ 20 MB; types `.pdf .png .jpg .jpeg .csv .xlsx`; PDF ≤ 80 pages, not
  password-protected; filenames unique (case-insensitive) within the upload; client email matches `[^@\s]+@[^@\s]+\.[^@\s]+`;
  client, job name, region 1–150 characters.
- Scan (rules only): PDF annotations with text, and lines matching
  `^\s*(?:REDLINE|REVISION REQUEST|CHANGE REQUEST|MARKUP)\s*[:\-]\s*(.+)` become tasks; duplicates
  (file, page, normalised text) dropped; a rescan keeps `manual` tasks.
- Request client approval: scan done, ≥ 1 task, intake attests every sheet was reconciled. Token: 36-byte URL-safe,
  stored as SHA-256, expires after 14 days, single use.
- Drafting is hidden from users without intake / lead / QA permission until the client approves.
- Timers: one running timer per user; a task with a running timer cannot be ticked; stopping a timer queues an RDMS
  time entry (`PENDING`).
- Quality check (`verify`): every task ticked, no running timers, revised files uploaded. Produces deterministic checks
  (revision/scale labels, BOQ quantity × rate, schedule dates, approved rule packs), `unchanged_original` REVIEW for a
  revised file byte-identical to an original, and one `redline_verification` REVIEW per task ("Automated visual
  comparison not run. Qualified checker must compare revised drawings with the original client redlines.").
- A new revision upload supersedes the previous revised set and clears checks.
- Team Leader approve: no FAIL. QA approve: no FAIL, and evidence ≥ 12 characters for every REVIEW check.
- **New:** independent QA — the QA approver must not be the Team Leader who approved the round (compare user ids).
- Completion: the message is created as a preview. **New:** with no mail server, a lead or QA user records how it was
  sent ("Record as sent", note ≥ 3 characters) and the round closes. Closure needs that record.

## 4. AI

No module calls an LLM (invariant 10). `ai_consent` ("Client approved AI processing") is recorded per round for later;
scan mode is always `RULES_ONLY`; the screens show "AI assist: not connected — waiting on the approved AI provider".
v0.4's prompts stay in the reference folder for the AI gateway step.

## 5. Permissions (read, never role names)

| Key | Label | Allows |
|---|---|---|
| `qg.view` (exists) | Open Quality Gate | See Quality Gate and rounds after client approval |
| `qg.intake` (new) | Run Quality Gate intake | Create rounds, scan, edit the register, request client approval, see rounds before approval |
| `qg.draft` (new) | Draft Quality Gate changes | Start drafting, timers, tick tasks, upload revisions, run the quality check |
| `qg.lead` (new) | Team Leader sign-off in Quality Gate | Team Leader decision, see rounds before approval, RDMS export, record client message as sent |
| `qg.signoff` (exists) | Sign off in Quality Gate | QA/QC decision, see rounds before approval, notify client, record as sent |

Roles: `reviewer` all; `drafter` + `qg.draft`; `drafting-team` + `qg.draft`; `design-manager` (Team Leader) +
`qg.intake`, `qg.lead`; `qa-reviewer` keeps `qg.signoff`; new role `intake-coordinator` ("Intake Coordinator":
`jobs.view`, `qg.view`, `qg.intake`) with training user `intake@rcn.test` "Ivy Intake (training)".

## 6. Architecture

- `services/quality_gate` — FastAPI engine, port 8770 (e2e 8771), schema `quality_gate` (SQLAlchemy Core + Alembic), service token +
  acting user exactly like DesignGuard, file store mounted read-only. Compose service `quality_gate`, no published port.
- The web app writes uploads to the file store (`jobs/{job_ref}/{uuid}`) and passes keys; the engine validates and
  reads them. The web passes job details (client = job customer, job name = job title); engines never read `core`.
- Client approval portal: public web page `/client/approve/[token]` (outside sign-in); the web server calls the engine
  with the service token and no acting user.
- Email: notifications are stored with status `PREVIEW`; the screens show an outbox with the full text and copy buttons.
  Client approval links use `QG_PUBLIC_BASE_URL` (`http://127.0.0.1:3000`).
- RDMS: pending time entries and a CSV export; no webhook.
- The old Quality Gate copy mounted at `/qg` in the DesignGuard engine is removed with its tests.

## 7. Screens (premium, DesignGuard tokens and components)

- **Quality Gate home** `/quality-gate`: header with "New markup round"; KPI row (active rounds, awaiting client, in
  drafting, awaiting sign-off, hours captured); pipeline board (one lane per stage, round cards with job ref, client, task
  count, due date, age); recent activity.
- **New markup round** `/quality-gate/new?job=REF`: job picker, client email, region (default: job state), due date,
  RDMS job id, AI consent (recorded; AI not connected), markup files (drop zone).
- **Round workspace** `/quality-gate/rounds/[id]`: stage stepper; "Next step" banner; "What's needed" checklist (from the
  engine's `checklist`); tabs: Change register, Documents, Quality check, Sign-off, Client messages, Time & RDMS,
  Activity.
- **Job page**: "Quality Gate" card listing the job's rounds and "Start markup round".
- **Client approval portal**: Realcognita-branded page: job, client, region, numbered changes with sheet numbers,
  comment, Approve / Request changes; clear done, expired and invalid states. Copy: "Approval authorises Realcognita to
  begin drafting. It is not a technical compliance certification."
- **Completion report (PDF)**: one A4 report per round: job, changes with completion evidence, checks with QA evidence,
  Team Leader and QA/QC sign-off (name, date), time per task. Footer: "Internal documentation-control record. Not a
  statutory certification."
- Layout fits 390 / 1024 / 1440 / 1870 px with no cut-off text and no page-level sideways scroll; light and dark.
