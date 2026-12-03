# RCN DesignGuard — agent context

Realcognita residential drawing compliance & QA platform. Prototype v0.1: Python 3.11+, FastAPI, vanilla JS UI.
Reviews drawing packages against layered rules (national → state → council → estate → client) and reports
issue, rule/clause, design value, location on drawing and corrective action.

## Commands
Run all commands from `services/designguard/`.
- Run: `python run.py` (http://127.0.0.1:8765), dev: `python run.py --reload`
- Test: `pytest -q` (must stay green)
- Regenerate samples: `python scripts/make_samples.py`

## Architecture
- `services/designguard/app/engine.py` — resolve evidence (drawing vs manual, conflicts) → applicability → evaluate → findings/outcome
- `services/designguard/app/extraction.py` — pdfplumber `page.search` (keeps page + bbox) and ezdxf TEXT/MTEXT (keeps insert point)
- `services/designguard/app/measures.py` — measurement catalogue (regex, units, aggregate) + derived ratios
- `services/designguard/app/rules.py` + `rules/**/*.json` — layered rule libraries; `app/exprs.py` safe formula evaluator
- `services/designguard/app/reporting.py` (PDF/CSV), `app/annotate.py` (redline PDF), `app/storage.py` (JSON per project)
- `services/designguard/static/` — no build step; `app.js` talks to `/api/*`
- `services/designguard/quality_gate/` — RCN AI Quality Gate (sister product: client redlines → change register → drafting → AI check →
  Team Leader/QA sign-off). Mounted at `/qg` in `app/main.py`; own SQLite in `data/quality_gate/`; its UI calls `/qg/api/*`.
  AI (OpenAI) is off unless `OPENAI_API_KEY` is set AND the job opts in. Tests: `tests/test_quality_gate*.py`.

## Non-negotiable invariants
1. Never output "compliant". Best outcome text: "No breaches found against the configured rules".
2. FAIL only when `rule.validated` is true AND evidence is consistent. Draft rule breach → REVIEW.
3. Missing, undetectable or conflicting evidence → VERIFY, never PASS.
4. AI/LLM features may only create rules with `validated: false` and a source citation. Validation requires a named
   human reviewer (`validated_by`, `validated_on`). AI never approves or invents regulatory requirements.
5. Manual measurement overrides drawing value, but any difference is flagged (SYS-CONFLICT).
6. Server binds to 127.0.0.1. Sample/sanitised data only. No secrets or client data in the repo.
7. Every finding must carry: rule_id, clause, requirement, actual, location (or "Not located"), explanation, action.

## Conventions
- Rule IDs are stable and unique; clause reference required. Training/fictional libraries are labelled "(fictional)".
- Add a measure: `MEASURES` in measures.py (pattern + unit + aggregate) → test in tests/test_engine.py.
- Add a rule: JSON in the right layer folder; add a case to samples/test_cases.json.
- Keep functions small, typed where useful; no new heavy dependencies without a reason.

## Backlog (priority order)
1. Auth (Microsoft Entra ID SSO), roles (drafter / reviewer / admin), audit log
2. AWS (decided 2026-12-01): RDS PostgreSQL + Alembic; S3 for files; ECS Fargate (internal ALB, VPN-only); Secrets Manager; tenant/client separation
3. Rule governance UI: draft → reviewed → validated → superseded, versioned libraries, effective dates
4. Victorian pilot library (selected councils + estates), validated by a qualified reviewer
5. Geometry extraction (PDF vectors, DXF dimensions/polylines), OCR for scans, revision comparison
6. AI: guideline PDF → candidate draft rules with citations; plain-language explanations; cross-document checks
7. Workflow: finding → tracked action (owner, status, resolution, sign-off); webhooks to job tracking / Planner
