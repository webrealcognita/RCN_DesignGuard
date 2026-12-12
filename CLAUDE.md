# RDMS Modules — agent context

The module workspace for RDMS (DesignGuard, RCN AI Quality Gate, AI Estimating, AI Rapid Estimate, AI Intelligence Engine), built outside RDMS first and moved into it later: a Next.js web app (`apps/web`) in front of Python engines (`services/`).
First engine: DesignGuard, residential drawing compliance & QA (Python 3.11+, FastAPI, vanilla JS UI).
DesignGuard reviews drawing packages against layered rules (national → state → council → estate → client) and reports
issue, rule/clause, design value, location on drawing and corrective action.

## Commands
- Web: `cd apps/web; npm run dev` (http://127.0.0.1:3000) | `npm test` | `npm run test:db` | `npm run test:e2e`; also `npm run typecheck`, `npm run lint`, `npm run build`.
- Engine: needs `docker compose up -d db`. `cd services/designguard; python run.py` (needs `DG_DATABASE_URL`; http://127.0.0.1:8765; `--reload` for dev); `python -m pytest -q` (needs `DG_TEST_DATABASE_URL`; must stay green); regenerate samples: `python scripts/make_samples.py`.
- Quality Gate engine: needs `docker compose up -d db`. `cd services/quality_gate; python run.py` (needs `QG_DATABASE_URL`; http://127.0.0.1:8770; `--reload` for dev); `python -m pytest -q` (needs `QG_TEST_DATABASE_URL`; must stay green). Web env `QUALITY_GATE_URL`.
- AI gateway: `cd services/ai_gateway; python run.py` (needs `AI_DATABASE_URL`; http://127.0.0.1:8780); `python -m pytest -q` (needs `AI_TEST_DATABASE_URL`; must stay green). Local model: `docker compose --profile ai-local up -d`, then `docker compose --profile ai-local exec ollama ollama pull qwen3-vl:4b-instruct`, set `AI_PROVIDER=local`; check it with `python scripts/smoke_read.py`. Default `AI_PROVIDER=off`.
- Clear every job (engine projects, files, activity; keeps users/customers/guides/rules): `cd apps/web; npx tsx --conditions=react-server scripts/clearJobs.ts --yes` (refuses without `--yes`). Docker: `docker compose --profile demo build demo`, then `docker compose --profile demo run --rm demo sh -c "npx tsx --conditions=react-server scripts/clearJobs.ts --yes"`. Jobs are created in the web app (Jobs → New job, permission `jobs.create`) until they come from RDMS.
- Stack: `docker compose up -d --build` (db on 127.0.0.1:5433, web on 127.0.0.1:3000, engines internal only).

## Architecture
- `apps/web/` — Next.js 14 app (MUI, Prisma 7 on PostgreSQL). Owns sign-in, sessions, permissions, jobs and the module shell; the `core` schema holds users, roles, permissions, jobs and activity. It calls engines server-side with the shared service token (`X-Service-Token`).
- `docker-compose.yml` — `db`, `designguard`, `quality_gate` and `ai_gateway` (no published ports; profile `ai-local` adds `ollama` on 127.0.0.1:11434) and `web`. Shared drawing file store: `data/files` in dev, the `files` volume at `/data/files` in Docker (web writes, engines mount read-only). Web env `FILE_STORE_DIR`; engine `.env` keys `DG_DATABASE_URL`, `DG_TEST_DATABASE_URL`, `DG_FILE_STORE`, `DG_SERVICE_TOKEN` (Quality Gate: the same with `QG_`, plus `QG_PUBLIC_BASE_URL`).
- `services/designguard/app/engine.py` — resolve evidence (drawing vs manual, conflicts) → applicability → evaluate → findings/outcome
- `services/designguard/app/extraction.py` — pdfplumber `page.search` (keeps page + bbox) and ezdxf TEXT/MTEXT (keeps insert point)
- `services/designguard/app/dxf_geometry.py` — DXF geometry: linear/aligned DIMENSIONs whose text or layer names the measure ("FRONT SETBACK <>", layer SIDE-SETBACK) and closed outlines on named layers (LOT-BOUNDARY → site area, BUILDING-FOOTPRINT, LANDSCAPE, PERMEABLE, POS); units from `$INSUNITS`. A drawn value >1% off the stated text is kept → conflict → VERIFY
- `services/designguard/app/pdf_geometry.py` — areas from closed outlines on named PDF layers (optional content; CAD exports keep them) at the sheet's single stated scale ("SCALE 1:200 @ A3"; none / several / wrong paper size → not measured, warning). Values carry `pdf_geometry: True`. `app/geometry.py` holds the shared layer → area names, outline totals and the 1% merge with stated figures
- `services/designguard/app/ocr.py` — local OCR (RapidOCR/ONNX, pages never leave the machine) for pages with no text layer: scanned drawings and cid-font guides. OCR values carry `ocr: True`. A value resting only on OCR or PDF linework is `unconfirmed` (engine `UNCONFIRMED`): its checks are always VERIFY until the text layer, exact DXF geometry or a manual measurement confirms it. Tests fake OCR (`tests/conftest.py` turns it off)
- `services/designguard/app/measures.py` — measurement catalogue (regex, units, aggregate) + derived ratios
- `services/designguard/app/rules.py` + `services/designguard/rules/**/*.json` — layered rule libraries; `services/designguard/app/exprs.py` safe formula evaluator
- `services/designguard/app/reporting.py` (PDF/CSV), `services/designguard/app/annotate.py` (redline PDF), `services/designguard/app/storage.py` (projects in PostgreSQL, schema `designguard`, Alembic migrations run at engine start; project = one JSONB doc, page text in its own table; doc writes go through `storage.update`, a row-locked read-modify-write)
- `services/designguard/app/db.py` (SQLAlchemy engine, Alembic migrate), `app/filestore.py` (shared file store keys `jobs/<ref>/<id>`, `standalone/<pid>/<fid>`), `app/identity.py` (acting user + permission checks)
- `services/designguard/app/rule_versions.py` — rule review: versions of a rule's editable fields (draft → reviewed → validated/superseded; validator ≠ author; `fields` = full snapshot of overrides, `before` = what that version changed), overlaid on the library JSON by `rules.load_all`/`_load`; table `designguard.rule_versions`; also new rules (`create_rule`), archive, re-verify (`verify`), `value_by`, `applies_when`
- `services/designguard/app/sources.py` — source register (official documents: edition, current/superseded, checked); table `designguard.sources`, seeded from `rules/sources.json`; rules cite `source_id`, a superseded/unverified source makes a validated rule stale (= draft, breach → REVIEW). `app/rule_fields.py` — validation of editable rule fields and new-rule definitions, `value_by`/`applies_when` matching. File-only rule options: `on_breach: "VERIFY"`, `pass_note`
- Web pages for these: Rule library (`/designguard/rules`, filters, New rule), rule page (source panel, edit form, Re-verify), Sources (`/designguard/sources`); logic in `apps/web/src/lib/dgRules.ts`; job Details carry `building_class`/`building_type`
- `services/designguard/app/gate.py` + `services/designguard/samples/demo/expected.json` — Gate 2 accuracy runs (test cases + demo drawings; false passes, missed and errors block the gate)
- `services/designguard/app/guide_pdf.py` — a compliance guide printed back in the compliance team's own format (their tables, headings, merged cells, Review Status boxes; ≤3 pages) with DesignGuard's check under each figure; layout comes from `guides.extract` (`layout`, `doc_title`). `GET /api/guides/{gid}/report.pdf` (designguard.view); web button "Download report (PDF)" on the guide header and Results tab, via the proxy allow-list
- Guide reading (`guides.extract`): density-code, lot-type (code range), text, side-by-side (one row per estate) and zone/instrument columns (`column_id`: GRZ, SLHC, Clause 54); `app/guide_grid.py` re-reads tables whose ruled grid is broken (Victoria) by text position. Only WA guides are compared with a reference (R-Codes); other states' figures all need a reviewer's call
- `services/designguard/app/guide_report.py` — the long comparison PDF for a guide (`report.pdf?format=detailed`); web button "Detailed check (PDF)" on the Results tab
- `services/designguard/app/value_table.py` — limit tables: a min/max rule's limit by drawing values (lot area, lot width, building height); rows of measure ranges (`from`/`over`/`upto`), value = number or formula; row `on_breach: "VERIFY"` + `firm` for clauses with exceptions. Editable through rule versions (`value_table`). Used by the NSW Housing Code rules (`rules/states/NSW.json`)
- `services/designguard/app/state_guide.py` — State guides: one compliance guide per state/territory generated from `rules/states/<STATE>.json` + national rules (`GET /api/state-guides[/{state}[/guide.pdf]]`, designguard.view); web `/designguard/state-guides`. Corrections go through rule versions, never a separate guide copy
- `services/designguard/app/revisions.py` — drawing revisions (`start`, `current_label`, `compare`); `storage._with_revisions` makes `revision` always the effective label
- `services/designguard/static/` — no build step; `app.js` talks to `/api/*`
- `services/ai_gateway/` — AI gateway (FastAPI, port 8780, schema `ai_gateway`, Alembic; service token like the engines; reads the file store, never writes it). The only place a model is called. Providers `off` (default) | `local` (Ollama, `qwen3-vl:4b-instruct`) | `claude` (API or Bedrock, needs EXTERNAL consent). Jobs `read-redlines` and `check-change`; output is validated and only ever a suggestion or opinion, never PASS/approval. Per-job consent scope (LOCAL / EXTERNAL) is checked on every call, every call is logged (call log, no page content), and a monthly spend cap (`AI_MONTHLY_CAP_USD`) applies to paid providers. Env `AI_*`; settings in `app/config.py`.
- `services/quality_gate/` — RCN AI Quality Gate engine (FastAPI, port 8770, schema `quality_gate`, Alembic; service token + `X-Acting-User` like DesignGuard; reads the file store, never writes it). Markup round per job (R1, R2…): intake → rules-only scan → client approval link → drafting with timers → quality check → Team Leader → independent QA/QC → completion message → closed. Statuses `INTAKE_REVIEW`, `AWAITING_CLIENT_APPROVAL`, `APPROVED_FOR_DRAFTING`, `IN_PROGRESS`, `READY_FOR_LEAD`, `READY_FOR_QA`, `READY_TO_NOTIFY`, `CLOSED`. `app/rounds.py` holds every workflow rule (no FastAPI), `app/documents.py` upload limits/scan/checks (pypdf, openpyxl, `rule_packs/` approved packs only), `app/reports.py` CSV + A4 PDF. Routes: `/api/rounds` (list/create/detail; scan, tasks, request-approval, start, clock, revisions, verify, lead-decision, qa-decision, notify-client, notifications/{nid}/sent, documents, report.csv/.pdf), `/api/client/rounds/{token}` (token only, no acting user), `/api/rdms/export.csv`, `/api/metrics`, `DELETE /api/jobs/{ref}/rounds`. Rounds before client approval are hidden (404) without `qg.intake`/`qg.lead`/`qg.signoff`. AI through the gateway only (`QG_AI_GATEWAY_URL`): suggestions and opinions, decided by people; scan mode `RULES_ONLY` or `RULES_AND_AI`; notifications are outbox previews recorded as sent by a person. Tests: `cd services/quality_gate; python -m pytest -q` (needs `QG_TEST_DATABASE_URL`)

## Non-negotiable invariants
1. Never output "compliant". Best outcome text: "No breaches found against the configured rules".
2. FAIL only when `rule.validated` is true AND evidence is consistent. Draft rule breach → REVIEW.
3. Missing, undetectable or conflicting evidence → VERIFY, never PASS.
4. AI/LLM features may only create rules with `validated: false` and a source citation. Validation requires a named
   human reviewer (`validated_by`, `validated_on`). AI never approves or invents regulatory requirements.
5. Manual measurement overrides drawing value, but any difference is flagged (SYS-CONFLICT).
6. Servers bind to 127.0.0.1 (in Docker the engine binds 0.0.0.0 but publishes no port; web publishes 127.0.0.1 only). Sample/sanitised data only. No secrets or client data in the repo.
7. Every finding must carry: rule_id, clause, requirement, actual, location (or "Not located"), explanation, action.
8. Browsers never call engines; engines require `X-Service-Token` when `DG_SERVICE_TOKEN` is set.
9. Access checks read permissions, never role names.
10. No module calls an LLM directly (AI gateway, step 4).

## Conventions
- Rule IDs are stable and unique; clause reference required. Training/fictional libraries are labelled "(fictional)".
- Add a measure: `MEASURES` in `services/designguard/app/measures.py` (pattern + unit + aggregate) → test in `services/designguard/tests/test_engine.py`.
- Add a rule: JSON in the right layer folder; add a case to `services/designguard/samples/test_cases.json`.
- Change a rule's value/title/clause/etc. through rule versions (web: Rules → rule page), never by editing a validated library file; review actions send `expected_log` so stale pages get a 409.
- Gate 2: new demo drawings need an entry in `samples/demo/expected.json`; the accuracy page must stay at zero false passes.
- Keep functions small, typed where useful; no new heavy dependencies without a reason.

## Backlog (priority order)
1. Auth (Microsoft Entra ID SSO), roles (drafter / reviewer / admin), audit log
2. AWS (decided 2026-12-01): RDS PostgreSQL + Alembic; S3 for files; ECS Fargate (internal ALB, VPN-only); Secrets Manager; tenant/client separation
3. Rule governance UI: draft → reviewed → validated → superseded, versioned libraries, effective dates
4. Victorian pilot library (selected councils + estates), validated by a qualified reviewer
5. Geometry extraction: done for DXF dimensions/outlines, PDF layer outlines and OCR; still open: setbacks measured from geometry (needs the street edge), PDFs without layers
6. AI: guideline PDF → candidate draft rules with citations; plain-language explanations; cross-document checks
7. Workflow: finding → tracked action (owner, status, resolution, sign-off); webhooks to job tracking / Planner
