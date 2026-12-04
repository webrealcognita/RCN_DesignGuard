# RCN Platform: one combined module system (before RDMS) — design

Date: 2026-12-03 · Status: draft for approval · Owner: Paul Carreon

## 1. Intent

Bill's direction (email, 2026-12-03): DesignGuard, RCN AI Quality Gate, AI Estimating, AI Rapid Estimate and the AI
Intelligence Engine are modules of one platform with RDMS at the core and an LLM as the central intelligence. Staff
should work in one environment, not several standalone systems.

The development team's decision: build the modules first as **one combined system outside RDMS**, then transfer it into
RDMS. RDMS v2 (see "RDMS v2 System Overview", Ralph Lawrence Olaguer, 2026-12-03) is Next.js 14 + React 18 + MUI 5 +
Tailwind + PostgreSQL 17/Prisma, with no external API, no SSO and no document storage. Modules can only sit inside its
screens if they are built in the same stack.

Success means: one sign-in and one menu for every module; DesignGuard and Quality Gate running inside it on shared data;
and the later transfer into RDMS is a copy of screens plus a data mapping, not a rewrite.

## 2. Goals, non-goals, anti-goals

Goals
- One web application (shell) for all modules: one sign-in, one sidebar, permission-based access.
- Screens built in RDMS's stack so they transfer as-is.
- Keep DesignGuard's current look and behaviour (Paul: "I like that very much").
- Python engines keep the logic (rules, PDF/DXF reading, guides, AI) behind APIs.
- Shared data: jobs, customers/clients, users, permissions, files, audit, events.

Non-goals (this phase)
- Building Estimating, Rapid Estimate or the Intelligence Engine features (slots in the menu only).
- Connecting to RDMS (it has no API yet).
- New compliance features beyond moving what exists.

Anti-goals (failure even if it works)
- A third standalone system with its own sign-in and data next to DesignGuard and Quality Gate.
- Business logic in the screens (blocks the transfer).
- Any module calling an LLM directly.
- Losing the DesignGuard look, or breaking the CLAUDE.md invariants (never "compliant", FAIL only on validated rules,
  VERIFY on missing evidence, AI never validates, named human reviewer).

## 3. Constraints

- Hosting: AWS (approved; waiting for IT to provision). ECS Fargate, RDS PostgreSQL 17, S3, Secrets Manager,
  internal ALB reachable over VPN only. Until then everything runs locally.
- Versions match RDMS: Node.js 24, Next.js 14.2 (App Router), React 18.3, MUI 5, Tailwind CSS 3.4, Prisma 7,
  PostgreSQL 17. Engines: Python 3.11+, FastAPI.
- Sample or sanitised data only until Bill approves client data in the platform.

## 4. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Screens in Next.js + React + MUI; Python engines behind APIs | Screens transfer to RDMS as-is; Python PDF/DXF/AI tools kept. Current screens rebuilt once, now. |
| B | Keep the plain-JS screens, rebuild at transfer | Faster this month; every screen built now is rebuilt later. |
| C | Rewrite everything in TypeScript | One language, but loses pdfplumber/ezdxf/PyMuPDF and re-does tested logic. |

## 5. Architecture

```
Browser ─► apps/web (Next.js 14, MUI, Tailwind)        one sign-in · one menu · permissions
             │  server-side only (route handlers / server actions)
             │  HTTP + service token + acting user
             ▼
           services/designguard  (FastAPI)   services/quality_gate  (FastAPI)   services/ai_gateway (step 4)
             │                                  │                                  │ only holder of LLM keys
             ▼                                  ▼                                  ▼
           PostgreSQL 17: schema core (Prisma, RDMS-shaped) · schema designguard · schema quality_gate
           File store: S3 (AWS) / local folder (dev), keys jobs/{job_ref}/{file_id}
```

### 5.1 Repository
Same repository, reorganised: `apps/web` (Next.js), `services/designguard` (today's `app/`, `rules/`, `samples/`),
`services/quality_gate`, later `services/ai_gateway`. `docker compose` runs PostgreSQL 17 and the services for
development. Existing tests move with their service and must stay green.

### 5.2 Requests
Browsers talk only to `apps/web`. The web server checks the session and permission, then calls an engine with an
`X-Service-Token` header (from Secrets Manager / `.env`) and the acting user (id, name, permissions). Engines reject
calls without a valid token and are reachable only on the internal network (127.0.0.1 locally). This is the same
pattern RDMS will use after the transfer.

### 5.3 Sign-in and permissions
`apps/web` owns sign-in. Target: Microsoft Entra ID (SSO) once IT provides the app registration. Until then, and for
local development: email + password like RDMS (bcrypt, signed JWT in an HttpOnly cookie, 8 hours). Access checks read
**permissions, never role names** (e.g. `designguard.view`, `designguard.guide.verify`, `designguard.guide.publish`,
`designguard.assess`, `qg.signoff`). The named reviewer on every decision is the signed-in user; typed reviewer names
go away. Engines record user id and display name.

### 5.4 Data
- `core` schema (Prisma, in `apps/web`), shaped like RDMS so the transfer is a mapping: users, roles, permissions,
  role_permissions, customers (builder, e.g. Simonds, Toll), clients (person at the customer), jobs (job_ref in RDMS
  format `A1-0001-26`, customer, client, address, revision_of, revision_kind amendment/correction/continuation with
  `-AV1`/`-C1`/`-CT1`), files, audit_log, events.
- Module schemas `designguard` and `quality_gate`, owned by each engine (SQLAlchemy + Alembic). Every module record
  carries `job_ref`. Engines do not join across schemas; the web layer passes the job details they need.
- DesignGuard's JSON project files and Quality Gate's SQLite are replaced. Only sample data exists, so nothing is
  migrated; the R-Codes reference library and guide rules are re-seeded.
- The combined system issues RDMS-format job refs until the transfer; at transfer they map to RDMS jobs.
- Seed data is fictional and labelled "(training)": customers, clients, users and jobs. No real builder names.

### 5.5 Files
Uploads go through `apps/web` into the file store (S3 in AWS, a local folder in development) under
`jobs/{job_ref}/{file_id}`, with a row in `core.files`. Engines read files through the same storage adapter by key.

### 5.6 Module events (step 4)
`core.events` outbox: type (e.g. `designguard.finding.fail`, `designguard.assessment.completed`,
`qg.revision.issued`), job_ref, payload, created_at, handled_by. Modules poll and mark handled. Example: a
DesignGuard FAIL creates a Quality Gate item; a new revision triggers a DesignGuard re-check.

### 5.7 AI gateway (step 4)
One service holds LLM credentials, logs every call (module, user, job, purpose, cost), is off unless configured, and
only returns drafts: anything it proposes is stored `validated: false` with a citation (invariant 4). Quality Gate's
direct OpenAI calls move behind it.

### 5.8 Screens: keep the DesignGuard look
- Port DesignGuard's ~70 design tokens (`static/styles.css` `:root` and dark theme: colours, sidebar, hero, status
  PASS/FAIL/REVIEW/VERIFY, borders, shadows, easing) into an MUI theme (palette, typography, shape, shadows,
  component overrides) with light and dark modes, plus matching CSS variables for Tailwind.
- Rebuild the shared components in React: app shell (collapsible sidebar with module groups, top bar with search
  palette, Activity bell, theme toggle), page header, KPI tiles, project stepper, status tags, finding card, confirm/ask
  dialogs, toasts, tables, the Compliance guides screens.
- Sidebar entries are tied to permissions, like RDMS.
- Visual parity check: screenshot each current screen and its React version side by side at 1440 and 390 widths,
  light and dark.
- At transfer, RDMS uses the Materio theme. Either RDMS adopts this theme or module pages keep it inside RDMS's layout;
  both are possible because both are MUI themes. Decision for Bill and Ralph at transfer time.

## 6. Build order

1. **Platform base:** Next.js app with the DesignGuard theme and shell, local sign-in, permissions, `core` schema with
   sample seed data, job list and job page, docker compose. DesignGuard engine unchanged, called with the service
   token.
2. **DesignGuard on the platform:** engine storage to the `designguard` schema; projects become jobs; reviewer = signed-in
   user; DesignGuard screens rebuilt (assessment stepper, measurements, results, actions, rule library, compliance guides).
3. **Quality Gate on the platform:** its SQLite and sign-in removed; screens rebuilt in the shell.
4. **Connect:** events outbox, AI gateway, shared audit log.
5. **AWS:** containers on ECS Fargate, RDS, S3, Secrets Manager, VPN-only ALB, once IT provides the account.

Later: new modules in the same pattern; then the transfer into RDMS (screens copied into RDMS's app folder, `core`
mapped to RDMS tables, sign-in switches to RDMS's session, engines unchanged).

## 7. Left to the builder
Component internals, exact Prisma field names beyond those listed, test tooling for the web app (e.g. Vitest +
Playwright), folder names inside `apps/web`, and the polling interval for events.

## 8. Calls made by Claude (please check)
- Same repository, reorganised as a monorepo, rather than a new one.
- Entra ID as the target sign-in, with RDMS-style email + password for local development.
- `core` tables in Prisma (they move into RDMS's Prisma); module tables in Alembic (they move with the engines).
- Browsers never call engines directly.
- The combined system issues RDMS-format job refs until the transfer.
- Events and the AI gateway come in step 4, after both modules are on the platform.

## 9. Open items
- AWS account and access from IT (blocks step 5 only).
- Entra ID app registration from IT (local sign-in until then).
- Theme at transfer: RDMS adopts the DesignGuard theme, or modules keep it inside RDMS (Bill and Ralph).
- AI data policy: may the AI gateway send job data to an external LLM provider (Bill).
