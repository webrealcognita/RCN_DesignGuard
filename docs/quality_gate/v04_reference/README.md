# RCN AI Quality Gate · Working local pilot v0.4

**Realcognita / Simonds Homes / Toll Brothers** · Realcognita green + black interface

A runnable application implementing client-redline intake, document checks, client scope approval, task management, per-task time capture, optional AI vision comparison, team leader and independent QA gates, notifications and a queued RDMS integration adapter.

> **This is a local, developer-testable pilot, NOT a production-deployable multiuser platform.** The demo role selector is not real authentication; there is no SSO, company tenant isolation, encryption at rest, immutable WORM audit, malware scanning, hardened network security, CAD/BIM parsers, qualified legal certification or approved code rules. Do not deploy to staff or customers, expose on the public internet, or upload confidential client drawings until these controls are implemented and customer permissions are verified.

## 1. Start the working application

Requires **Python 3.11+** and a modern web browser. macOS, Windows and Linux are supported for a *localhost demonstration*.

```bash
cd RCN_AI_Quality_Gate
python -m venv .venv
# macOS/Linux:
source .venv/bin/activate
# Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env       # Windows: copy .env.example .env
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open **http://127.0.0.1:8000** (REST documentation: **http://127.0.0.1:8000/docs**).

The application automatically loads `.env` if supplied. The default rules-only mode works **without an AI API key**, RDMS endpoint, email server, Microsoft account or other cloud configuration. All content is stored locally in `./data/`. This folder is automatically created; do not put client material into it until production security review.

## 2. Run the full demo in the browser

Use the files in `sample_files/`. They contain synthetic, non-construction drawing data.

1. **Intake Coordinator**: Register the project (`Simonds Homes`, `SIM-001`, `VIC`) and upload `original_markup_DEMO.pdf`. PDF text/annotations are screened automatically. Review all sheets, correct the register as needed, and attest that **every sheet** has been reconciled before requesting client approval. The demo has **three separate changes**.
2. **Intake Coordinator**: Choose **Send redlines for client approval**. Without SMTP it records an *email preview*, not a sent message. Open the client approval link from the response banner or stored email preview. Confirm the three changes in the client approval portal.
3. **Draftsperson**: Change the role selector to Draftsperson, open the newly approved job, and choose **Start drafting**. Before client approval, the job is hidden from this role.
4. **Draftsperson**: For each instruction use Start/Stop timer, supply completion evidence (for example `A101 Rev B — W03 amended`), tick the item and upload `revised_DEMO.pdf`. Each revision upload replaces the complete current set; earlier versions are retained as superseded.
5. **Draftsperson**: Choose **Run human-review checks** (works without AI). AI-assisted comparison can also run when consent and a valid key are configured. The application creates a completion report, automatic rule findings and a Team Leader email record.
6. **Team Leader**: Review redlines versus revised drawings, then sign off or return to drafter for corrections.
7. **QA/QC**: Independently review all `REVIEW` findings, enter separate evidence for each finding in the AI / QA verification panel, approve release or return to production. Any `FAIL` cannot be signed off.
8. **QA/QC**: Choose **Send completion to client**. Without SMTP the message stays in preview and the job correctly remains `READY_TO_NOTIFY`. With a configured and working SMTP service, successful delivery closes the job.
9. Download each job's **CSV task register** and the central **pending RDMS CSV**. The JSON report includes all tasks, actions, clock entries and verification findings.

## 3. Optional AI engine

Set in `.env`:

```ini
OPENAI_API_KEY=YOUR_PROJECT_API_KEY
RCN_AI_MODEL=gpt-6.2-astra
RCN_AI_MAX_PAGES=12
```

Only use **synthetic documents** until the client has explicitly approved third-party AI processing. To use AI for a job, tick the separate `AI processing approved` box during intake. If an API key and consent exist, original document image pages are visually screened automatically (up to the configured cap per file). The intake reviewer must reconcile **every page** against the original regardless of AI findings.

For revised drawings, the LLM receives the original marked-up page plus selected current revised pages and context pages. A second skeptical model call reviews the first assessment and validates original/revised reference IDs. The most conservative outcome wins. The model produces structured `PASS / FAIL / REVIEW` findings with evidence and model name. Low-confidence extractions are **never automatically passed**. Claims of verified building-code compliance are prohibited; QA staff remain accountable. The app uses OpenAI's current **Responses API** with structured JSON schema and `store=false`. AI usage incurs usage charges and data handling obligations; configure the provider and terms before live use.

**Current limitations:** AI output may miss handwriting/redlines and misinterpret geometry, especially on dense sheets; a page limit may omit relevant sheets. This is a suggested review, not architectural, structural, engineering or statutory certification.

### v0.4 LLM intelligence layer

- The model is configurable; the default is `gpt-6.2-astra`. Confirm vision and structured-output access with a company project key. Select a compatible approved model in `.env` if necessary. No live model invocation was performed during package testing.
- Intake automatically attempts a task plan with action, discipline, measurable acceptance criteria, risk, dependencies and clarification questions after visual scanning. The intake user can regenerate the plan after edits. This is advisory and never silently changes the client-approved scope.
- The evidence engine matches unique original filenames, passes original/current drawing page IDs, and requires two-sided citations. Missing evidence, invented reference IDs, low-confidence source text or uncertainty cannot produce an automatic PASS. Two model calls are not independent professional checks and can both be wrong.
- The model synthesizes team-leader handover notes and actions only when every unresolved check is referenced. It cannot approve work, modify records directly, send email or override deterministic failures.
- Approved exact client/region packs can supply references and text rules to planning and critique. Missing packs do not produce invented compliance conclusions. Full document retrieval/RAG and CAD/BIM geometry are not yet implemented.
- Prompt version, model, structured plan/handover and page evidence references appear in the report. Individual QA review evidence is recorded in the audit events.
- Tests: `python -m pytest -q` (12 offline tests; mocked model outputs). Live testing must use synthetic cases, including omitted, ambiguous, conflicting and illegible redlines, before client files are permitted.
- Existing v0.3 databases: start with fresh synthetic jobs for v0.4; old data is not automatically migrated to the new revision semantics. Back up the data directory before upgrading. Do not use an old in-flight job to validate v0.4.

## 4. Regional standards and client rules

A rules layer is built in and reports these independently from AI:

- PDF readability, basic revision identifier presence and scale-label presence;
- CSV/XLSX estimating or BOQ files with `Quantity`, `Rate`, `Amount`: quantity × rate reconciliation with explicit mismatches;
- CSV/XLSX schedules with mapped `Start` and `Finish`: reversed date ranges;
- approved client/region metadata text-presence rules from `rule_packs/`;
- always a `REVIEW` finding where a verified regional compliance ruleset is missing.

Only client-approved, versioned regional packs may be used. A text match does not establish technical compliance. See `rule_packs/README.md` for the JSON schema and `simonds_homes__vic.example.json` as a **draft, unapproved** example. Real NCC/state legislation, developer controls, Toll division-specific requirements and US state/local codes need specialist rule design and technical validation against a controlled source set.

The pilot accepts **PDF, PNG, JPG, CSV, XLSX** inputs. Native DWG, RVT, IFC, RFA, Tekla, AutoCAD and Revit content are *not* parsed; export to supported formats for pilot use. A production edition should provide licensed viewer/interchange adapters and geometry-based checks.

## 5. RDMS — Realcognita Document Management System

Task timers create individual start/end records (actor, client, job reference, optional RDMS job ID, task, duration). Stopped timers enter an **idempotent sync queue**. There is **no live RDMS connection unless an actual compatible endpoint is provided by Realcognita IT**.

Choose the appropriate approach:

- **Immediate pilot:** Download `GET /api/rdms/export.csv`. It contains queued time entries with `event_id` for safe reconciliation to RDMS.
- **RDMS webhook adapter:** Configure `RDMS_WEBHOOK_URL` and `RDMS_API_TOKEN`; entries are sent as JSON with an `Idempotency-Key` header. The destination service must be implemented and the field mapping agreed. Failed writes remain `PENDING` and can be retried through `POST /api/rdms/retry`.

Confirm with the RDMS developer: job ID and employee ID mappings, authenticated webhook endpoint, UTC timestamps, billing vs productive time, idle handling, project stage mapping, retry strategy and duplicate prevention. An RDMS production connector **has not been tested** because its API specification was not provided.

## 6. Email and client portal

All mail is **preview-only by default** (visible on the job page, with approval links) and cannot silently pretend to have sent. To enable SMTP, configure:

```ini
SMTP_HOST=your-company-approved-smtp-host
SMTP_PORT=587
SMTP_USER=your-service-account
SMTP_PASSWORD=your-secret
SMTP_FROM=qualitygate@your-approved-domain.example
RCN_TEAM_LEAD_EMAIL=your-designated-team-lead@approved-domain.example
RCN_BASE_URL=https://your-authorised-internal-host
```

Client approval links use a random high-entropy bearer token stored only as a SHA-256 digest, expire after 14 days and are invalidated when used. For production, require authenticated designated customer contacts or verified-signature approval plus secure tenant segmentation, a stronger message service (e.g., Microsoft Graph), audited delivery receipts and protection against link leakage. SMTP credentials must live in a secret store rather than an `.env` file on a shared machine.

## 7. Test

```bash
python -m pytest -q
```

Automated tests cover client approval blocking, hiding unapproved work from draftspeople, role restrictions, task timers, clock-stop requirement, missing revised drawing requirement, team leader and QA sign-off, unsent email state, RDMS pending exports, estimate arithmetic errors and schedule date errors.

## 8. Production requirements before company-wide rollout

| Workstream | Required before Realcognita staff or client documents use the platform |
|---|---|
| Identity & tenants | Microsoft Entra ID SSO, MFA, role + client + division/region access control, external contact verification |
| Hosting & storage | RCN-approved cloud environment; PostgreSQL; Blob/SharePoint versioned storage; malware scanning; encryption in transit/at rest; retention schedules; backups |
| Secure operations | API gateway; audit with tamper-evidence; monitoring; secrets vault; change management; error/incident process; penetration test |
| RDMS | Verified read/write APIs, identity mapping, job stages, time reconciliation, utilisation/cost reports and bidirectional recovery |
| Communications | Microsoft Graph mail or approved gateway; delivery status, approval signatures, escalation/overdue SLAs; no default personal email |
| File integrations | Bluebeam annotation APIs and PDF markups; CAD/BIM connectors for Revit/AutoCAD/IFC with sheet/element associations; schedule/BOQ import profiles |
| Quality rules | Separate, approved, versioned rule sets by client, US state/locality, AU state/council/estate, document type and discipline |
| AI safety & quality | Document permission gates; model and prompt/version logs; evaluated extraction recall; false-positive/false-negative audits; human technical review |
| Delivery readiness | UAT with representative Simonds and Toll teams; sign-off by operations, QA, IT security and each client; documented support and change process |

Suggested deployment progression: (1) single team with synthetic/pseudonymised samples and approved client pilot; (2) controlled actual document pilot with security and SSO, RDMS time sync and mail; (3) broader rollout only after measured detection quality and repeatable QA outcomes.

## 9. Product behaviour and API

**Finite-state lifecycle:**

`INTAKE_REVIEW → AWAITING_CLIENT_APPROVAL → APPROVED_FOR_DRAFTING → IN_PROGRESS → READY_FOR_LEAD → READY_FOR_QA → READY_TO_NOTIFY → CLOSED`

The client may reject scope (back to intake); team leader or QA may reject work (back to drafting). All client-approved tasks must be ticked, no timers can remain open, revised documents must be present, FAIL findings block release, and manually reviewed findings require explicit QA sign-off. Closure occurs only after successful client email send.

Browse `/docs` for detailed APIs. Key routes include:

- `POST /api/jobs` (multipart intake + automatic screening)
- `POST /api/jobs/{id}/scan` (AI/rules screening)
- `POST /api/jobs/{id}/tasks` (correct missed redlines *before* approval)
- `POST /api/jobs/{id}/request-approval` and external approval portal
- `POST /api/jobs/{id}/start`, `PATCH /api/jobs/{id}/tasks/{task_id}`
- `POST /api/jobs/{id}/tasks/{task_id}/clock/start` and `/stop`
- `POST /api/jobs/{id}/revisions`, `/verify`
- `POST /api/jobs/{id}/lead-decision`, `/qa-decision`, `/notify-client`
- `GET /api/jobs/{id}/report`, `/report.csv`, `/api/rdms/export.csv`, `/api/metrics`

Source code is editable. The UI is HTML/CSS/vanilla JavaScript (no build step), backend is Python/FastAPI, data is local SQLite. Start with `app/main.py` for the workflow and `app/ai_engine.py` for prompts/model logic.

## 10. Alternate quick launch

macOS / Linux: run `./run_mac_linux.sh`. Windows: run `run_windows.bat`. Both install Python packages in a new virtual environment and start a **localhost-only** server. Alternatively, with Docker installed, `docker compose up --build` starts a container with **port 8000 bound to localhost only**. This does not turn the pilot into a secure multiuser service.

The sample workbook `sample_files/estimate_BOQ_DEMO.xlsx` and programme `sample_files/schedule_DEMO.csv` demonstrate basic structured-file checks. Upload them as revised outputs alongside the revised PDF if you want to exercise those rules.
