# RCN Platform Step 1 (Platform base) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One web app (`apps/web`) with the DesignGuard look, one sign-in, a permission-based menu for every module, an RDMS-shaped `core` database with training data, a job list and job page, and server-to-server calls to the unchanged DesignGuard engine using a service token.

**Architecture:** Monorepo. `apps/web` is Next.js 14.2 App Router + MUI 5 + Tailwind 3.4 + Prisma 7 on PostgreSQL 17 (schema `core`). `services/designguard` is today's FastAPI app, moved without logic changes, plus a service-token guard. Browsers talk only to `apps/web`; its server code calls the engine with `X-Service-Token` and `X-Acting-User`. `docker compose` runs PostgreSQL, the engine (internal only) and the web app.

**Tech Stack:** Node.js 24, Next.js 14.2, React 18.3, MUI 5 (+ `@mui/material-nextjs` v5, Emotion 11), Tailwind 3.4, Prisma 7 (+ `@prisma/adapter-pg`, `pg`), jose, bcryptjs, zod, tsx, Vitest, Playwright (installed Edge, no browser download); Python 3.11+, FastAPI, pytest; Docker Compose, PostgreSQL 17.

**Spec:** `docs/superpowers/specs/2026-12-03-rcn-platform-design.md`, build order step 1 (section 6). Requirement source: Bill's email of 2026-12-03 (see Traceability).

## Traceability to Bill's requirements

| Bill's requirement | How Step 1 meets it | Tasks |
|---|---|---|
| One integrated environment, not standalone systems | One web app, one sign-in, one menu listing every module (live or coming) | 3, 5, 7 |
| RDMS at the core | Same stack and versions as RDMS v2; `core` tables shaped like RDMS (jobs with `A1-0001-26` refs and `-AV1/-C1/-CT1` revisions, customers, clients, users/roles/permissions, audit log); permission-based access like RDMS | 3, 4, 5 |
| Modules run independently for development and testing | Engine still runs alone (`python run.py`, own tests, old UI) when no service token is set | 1, 2 |
| Modules communicate and share data | Shared `core` data keyed by job ref; web passes job details and the acting user to the engine | 4, 6 |
| APIs | Engine contract: service token + acting-user header, the pattern RDMS will use after transfer | 2, 6 |
| Database structures | `core` schema in Prisma (moves into RDMS's Prisma); `events` table ready for module messages | 4 |
| Authentication | One sign-in; checks read permissions, never role names; one session per person like RDMS; Entra ID later | 5 |
| Shared intelligence (LLM as central brain) | Not built in Step 1 (AI gateway is step 4). Step 1 adds the AI Intelligence Engine menu slot and the `core.events` table; no new code calls an LLM | 4, 7 |
| Interoperability | RDMS-format job refs; module-namespaced permission keys (`designguard.*`, `qg.*`); one header fixture tested in Python and TypeScript | 2, 4, 6 |
| Keep the DesignGuard look (Paul) | Design tokens ported 1:1 and pinned by a test against `styles.css`; shell behaviour copied; parity screenshots | 3, 7, 8 |

## Global Constraints

- Versions: Node.js 24 (`"engines": {"node": ">=24"}`; Node 26 on the dev PC is acceptable — if Next 14.2 fails on it, install Node 24), Next.js 14.2 App Router, React 18.3, MUI 5, Tailwind CSS 3.4, Prisma 7, PostgreSQL 17. Engine: Python 3.11+, FastAPI.
- Browsers never call engines directly. No business logic in screens. No module calls an LLM directly.
- Access checks read permissions, never role names (role name is display only).
- Every published port binds to 127.0.0.1 (`next dev -H 127.0.0.1`, compose `"127.0.0.1:<host>:<container>"`). Compose does not publish the engine port.
- Sample data only. Every seeded customer, client, user and job title ends with `(training)`; no real builder or person names; emails use `.test`. Never read `docs/drawings/` or `docs/wa_compliance/`.
- Secrets only in gitignored `.env` files; `.env.example` files hold placeholders. `SESSION_SECRET` and the service token are at least 32 characters.
- CLAUDE.md invariants unchanged (never "compliant", FAIL only on validated rules, VERIFY on missing evidence, AI never validates, named reviewer).
- Engine logic unchanged: Python edits only in Task 1 (paths) and Task 2 (guard, host/port, `.env`).
- `cd services/designguard; python -m pytest -q` stays green (75 tests at plan time, plus Task 2's).
- Database names: tables and columns snake_case via `@@map`/`@map`; Prisma fields camelCase.
- Next 14 specifics: `params` is a plain object; `cookies()` is synchronous; forms use `useFormState` from `react-dom` (React 18.3 has no `useActionState`).
- Every commit message ends with a blank line then `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Engine down, slow or token mismatch → job page still shows the job and a warning; never an error page. (Task 6: `designguardStatus` unreachable/timeout/rejected tests)
2. Role permissions changed or user deactivated while signed in → the next request uses current permissions or signs out; permissions are never frozen into the JWT. (Task 5: "permissions are read live", "deactivated user is signed out")
3. `/signin?next=` pointing off-site (`https://…`, `//evil`, `/\evil`) → lands on `/jobs`. (Task 5 `safeNext` test, Task 7 e2e)
4. Job ref in the URL lowercase, padded or malformed (`a1-0001-26`, `A1-1-26`, `../x`) → lowercase/padded opens the job; malformed gives the "No job with that reference." page, no DB error. (Task 4 `jobRef` test, Task 7 e2e)
5. Non-ASCII names (`Zoë`) in the acting-user header → the engine decodes exactly what the web encoded. (Task 2 and Task 6 share `ACTING_USER_FIXTURE`)

## Not in this step

Job creation and ref issuing, file storage adapter, `designguard` schema/Alembic, reviewer = signed-in user inside DesignGuard (step 2) · Quality Gate move (step 3) · events producer/consumer, AI gateway (step 4) · AWS (step 5) · Entra ID, sign-in lockout/rate limiting, user management screen.

## Calls made in this plan (Paul to check)

1. Quality Gate moves with the engine to `services/designguard/quality_gate/` (it is mounted inside DesignGuard's process today). It moves to `services/quality_gate/` in step 3.
2. Standalone mode: with no `DG_SERVICE_TOKEN`, the engine and its old screens work exactly as today on 127.0.0.1. With a token, the old screens' API calls are refused; the platform screens replace them in steps 2–3.
3. Inside Docker only, the engine listens on 0.0.0.0 (`DG_HOST`) but its port is not published, so only the web app reaches it. Local default stays 127.0.0.1.
4. `bcryptjs` (pure JavaScript, no native build on Windows); same `$2a/$2b` hash format as RDMS's bcrypt.
5. Seed roles: Reviewer, Drafter, Estimator (no admin until a user management screen exists).
6. Test databases `rcn_test` and `rcn_e2e` live in the same PostgreSQL container (host port 5433).

## File structure

```
.gitignore  .env.example  docker-compose.yml  README.md  CLAUDE.md  AGENTS.md
infra/db/init.sql                        creates rcn_test, rcn_e2e
services/designguard/                    moved: app/ rules/ samples/ scripts/ static/ tests/ quality_gate/
                                         data/ reports/ run.py requirements*.txt start.bat start.sh README.md
  .gitignore .env.example Dockerfile     new
  app/service_auth.py                    service token + acting-user header contract
  tests/test_service_auth.py
apps/web/
  package.json next.config.mjs tsconfig.json tailwind.config.ts postcss.config.mjs .env.example Dockerfile
  vitest.config.ts vitest.db.config.ts playwright.config.ts prisma.config.ts
  prisma/schema.prisma prisma/migrations/ prisma/seed.ts     public/brand/ (copied from engine static/brand)
  src/theme/      tokens.ts tokensCss.ts muiTheme.ts ThemeRegistry.tsx
  src/lib/        db.ts jobRef.ts permissions.ts audit.ts jobs.ts engine.ts nav.ts
  src/lib/auth/   password.ts token.ts session.ts safeNext.ts
  src/middleware.ts
  src/app/        layout.tsx  signin/{page.tsx,actions.ts}  api/auth/signout/route.ts  api/search/route.ts
                  api/activity/route.ts  (shell)/{layout.tsx,page.tsx,jobs/page.tsx,jobs/[ref]/page.tsx,
                  jobs/[ref]/not-found.tsx,designguard/page.tsx,quality-gate/page.tsx}
  src/components/ PageHeader.tsx NoAccess.tsx shell/{Sidebar,TopBar,SearchPalette,ActivityBell,ThemeToggle}.tsx
  tests/unit/ tests/db/ tests/setup/ e2e/
```

---

## Before Task 1 (current branch, main working tree)

The move depends on uncommitted DesignGuard work. Commit it first, without client material.

- [ ] Stop the running DesignGuard server (port 8765); moving locked files fails on Windows.
- [ ] Append to `.gitignore`: `desktop.ini`, `docs/drawings/`, `docs/wa_compliance/`.
- [ ] `git add .gitignore app static quality_gate tests rules docs/superpowers` and commit `feat: WA compliance guides, R-Codes reference and activity log`. Leave other `docs/` folders, `screenshots/` and the deleted `docs/*.pdf` unstaged for Paul.
- [ ] Expected: `git status --short app static quality_gate tests rules` prints nothing.
- [ ] Create branch `feature/platform-step1` from this commit (superpowers:using-git-worktrees).

---

### Task 1: Move the Python engine into `services/designguard`

**Files:**
- Move (`git mv`): `app rules samples scripts static tests quality_gate run.py requirements.txt requirements-dev.txt start.bat start.sh README.md data/projects/.gitkeep` → `services/designguard/`. Plain move for gitignored `data/` contents and `reports/`.
- Create: `services/designguard/.gitignore` (the root's Python/data lines, re-anchored: `data/projects/*`, `!data/projects/.gitkeep`, `data/quality_gate/`, `data/guides/`, `data/rules/`, `data/activity.jsonl`, `reports/`, `quality_gate/.env`, `.env`); root `README.md` (what the platform is, folder layout, link to `services/designguard/README.md`).
- Modify: root `.gitignore` (keep general lines; add `node_modules/`, `.next/`, `apps/web/src/generated/`, `test-results/`, `playwright-report/`); `CLAUDE.md` and `AGENTS.md` (commands run from `services/designguard`; architecture paths prefixed `services/designguard/`); `start.bat`/`start.sh` if they reference paths.

**Interfaces:** Produces the engine root `services/designguard/`; all engine commands run from there.

- [ ] **Step 1:** Baseline at repo root: `python -m pytest -q` → `75 passed`.
- [ ] **Step 2:** Do the moves and `.gitignore` split.
- [ ] **Step 3:** `git status --short --ignored services/designguard/data` → data paths show `!!` (ignored), none as `??`.
- [ ] **Step 4:** `cd services/designguard; python -m pytest -q` → `75 passed`.
- [ ] **Step 5:** Smoke: `python run.py` in `services/designguard`; `curl -s http://127.0.0.1:8765/api/meta` contains `"version":"0.1.0"`; `/` returns 200. Stop it.
- [ ] **Step 6:** Commit `refactor: move DesignGuard engine to services/designguard`. Expected: `git show --stat -M HEAD` lists renames, not delete + add.

### Task 2: Engine service token and acting user

**Files:**
- Create: `services/designguard/app/service_auth.py`, `services/designguard/tests/test_service_auth.py`, `services/designguard/.env.example` (`DG_SERVICE_TOKEN=` blank = standalone, with comment)
- Modify: `app/config.py:15-16` (`HOST = os.environ.get("DG_HOST", "127.0.0.1")`, `PORT = int(os.environ.get("DG_PORT", "8765"))`; keep the comment, add "0.0.0.0 only inside a container whose port is not published"), `app/main.py` (middleware + startup check), `run.py` (`load_dotenv(Path(__file__).with_name(".env"))` before importing `app.config`; `python-dotenv` is already a dependency)

**Interfaces:**
- Produces the HTTP contract consumed by Task 6:
  - `DG_SERVICE_TOKEN` set → every `/api/*` request needs `X-Service-Token: <token>`, else 401 `{"detail": "Service token required"}`. Compare with `hmac.compare_digest`.
  - Optional `X-Acting-User: <base64url, no padding, of UTF-8 JSON {"id": str, "name": str, "permissions": [str]}>`. Malformed → 400 `{"detail": "Bad X-Acting-User header"}`. Parsed dict (or None) on `request.state.acting_user`.
  - `DG_SERVICE_TOKEN` unset → no checks (standalone mode). `/qg/*` and static files are not guarded in step 1.
- `parse_acting_user(value: str | None) -> dict | None` — raises `ValueError` on bad base64, bad JSON, or wrong field types.
- `configured_token() -> str | None` — reads the env var on each call; raises `RuntimeError("DG_SERVICE_TOKEN must be at least 32 characters")` if set and shorter. `main.py` calls it once at import so a bad token stops startup.
- `ACTING_USER_FIXTURE` (shared with Task 6) = `eyJpZCI6InUtMSIsIm5hbWUiOiJab8OrIEV4YW1wbGUgKHRyYWluaW5nKSIsInBlcm1pc3Npb25zIjpbImpvYnMudmlldyIsImRlc2lnbmd1YXJkLnZpZXciXX0` = `{"id":"u-1","name":"Zoë Example (training)","permissions":["jobs.view","designguard.view"]}`

- [ ] **Step 1: Write the failing tests** (`client = TestClient(app.main.app)`; `b64(s)` = urlsafe base64 without padding)

```python
TOKEN = "t" * 40

def test_standalone_mode_needs_no_token(client, monkeypatch):
    monkeypatch.delenv("DG_SERVICE_TOKEN", raising=False)
    assert client.get("/api/meta").status_code == 200

def test_token_required_when_configured(client, monkeypatch):
    monkeypatch.setenv("DG_SERVICE_TOKEN", TOKEN)
    assert client.get("/api/meta").status_code == 401
    assert client.get("/api/meta", headers={"X-Service-Token": "wrong"}).status_code == 401
    assert client.get("/api/meta", headers={"X-Service-Token": TOKEN}).status_code == 200

def test_static_ui_not_guarded(client, monkeypatch):
    monkeypatch.setenv("DG_SERVICE_TOKEN", TOKEN)
    assert client.get("/").status_code == 200

def test_fixture_decodes_non_ascii():
    assert parse_acting_user(ACTING_USER_FIXTURE) == {
        "id": "u-1", "name": "Zoë Example (training)", "permissions": ["jobs.view", "designguard.view"]}

def test_none_header_is_none():
    assert parse_acting_user(None) is None

@pytest.mark.parametrize("bad", ["%%%", b64('{"id": 1, "name": "n", "permissions": []}'), b64("[]"),
                                 b64('{"id": "u", "name": "n", "permissions": "x"}'), b64("not json")])
def test_bad_acting_user_rejected(bad):
    with pytest.raises(ValueError):
        parse_acting_user(bad)

def test_bad_acting_user_header_is_400(client, monkeypatch):
    monkeypatch.setenv("DG_SERVICE_TOKEN", TOKEN)
    r = client.get("/api/meta", headers={"X-Service-Token": TOKEN, "X-Acting-User": "%%%"})
    assert r.status_code == 400

def test_short_token_refused(monkeypatch):
    monkeypatch.setenv("DG_SERVICE_TOKEN", "short")
    with pytest.raises(RuntimeError, match="at least 32"):
        configured_token()
```

- [ ] **Step 2:** `python -m pytest tests/test_service_auth.py -q` → fails (`ModuleNotFoundError: app.service_auth`).
- [ ] **Step 3:** Implement `service_auth.py` and the `main.py` middleware (registered before the static mount).
- [ ] **Step 4:** `python -m pytest -q` → all pass (75 + 12).
- [ ] **Step 5:** Commit `feat(designguard): service token and acting-user header for platform calls`.

### Task 3: Web app with the DesignGuard theme

**Files:**
- Create: `apps/web/` scaffold (`package.json`, `next.config.mjs`, `tsconfig.json` with `@/*` → `src/*` and `moduleResolution: "bundler"`, `tailwind.config.ts`, `postcss.config.mjs`, `vitest.config.ts`, `.env.example`), `src/theme/{tokens.ts,tokensCss.ts,muiTheme.ts,ThemeRegistry.tsx}`, `src/app/layout.tsx`, `src/app/page.tsx` (temporary preview: heading, primary button, PASS/FAIL/REVIEW/VERIFY chips; replaced in Task 7), `public/brand/*` (copy of `services/designguard/static/brand/`), `tests/unit/cssTokens.ts`, `tests/unit/tokens.test.ts`, `tests/unit/muiTheme.test.ts`
- Scripts: `dev` = `next dev -H 127.0.0.1 -p 3000`, `start` = `next start -H 127.0.0.1 -p 3000`, `build`, `lint`, `typecheck` = `tsc --noEmit`, `test` = `vitest run`

**Interfaces:**
- Produces `tokens: { light: Record<string, string>; dark: Record<string, string> }` — keys are CSS variable names without `--`; values single-line, single-spaced.
- Produces `tokensToCss(t = tokens): string` → `:root{--k:v;…}:root[data-theme="dark"]{…}`, injected as `<style>` in the root layout `<head>`.
- Produces `theme` = MUI v5 `experimental_extendTheme` with `colorSchemes.light|dark.palette`: `primary.main` = `teal` (light) / `link` (dark); `error` = `fail`; `warning` = `verify`; `success` = `pass`; `secondary` = `review`; `background.default` = `ground`; `background.paper` = `surface`; `text.primary` = `text`; `text.secondary` = `muted`; `divider` = `border`. `typography.fontFamily` = `tokens.light.font`; Paper/Card radius 14px (from `.card, .panel`); `shadows[1]` = `shadow`.
- Produces `<ThemeRegistry>`: `AppRouterCacheProvider` (`@mui/material-nextjs/v14-appRouter`) → `Experimental_CssVarsProvider theme attribute="data-theme" defaultMode="system" modeStorageKey="dg_theme"` → `CssBaseline`. Root layout renders `getInitColorSchemeScript({ attribute: "data-theme", defaultMode: "system", modeStorageKey: "dg_theme" })` first in `<body>` (no flash; follows the OS until the user picks), and the same Google Fonts `<link>` as `services/designguard/static/index.html`.
- Tailwind: `darkMode: ["selector", '[data-theme="dark"]']`, `corePlugins: { preflight: false }`, `theme.extend.colors` = every token whose light value starts with `#` or `rgba(` → `var(--key)`; `fontFamily.sans` = `var(--font)`, `fontFamily.mono` = `var(--mono)`.
- `readCssTokens(css: string): { light; dark }` (test helper): top-level blocks whose selector is exactly `:root` → light, exactly `:root[data-theme="dark"]` → dark; other selectors (including inside `@media`) ignored; declarations `--name: value;`; whitespace in values collapsed; later blocks override earlier.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/tokens.test.ts
const css = readFileSync(new URL("../../../../services/designguard/static/styles.css", import.meta.url), "utf8");
test("light tokens match DesignGuard styles.css", () => expect(tokens.light).toEqual(readCssTokens(css).light));
test("dark tokens match DesignGuard styles.css", () => expect(tokens.dark).toEqual(readCssTokens(css).dark));
test("spot values", () => {
  expect(tokens.light.teal).toBe("#00776F"); expect(tokens.dark.ground).toBe("#0B1C21");
  expect(tokens.light.ease).toBe("cubic-bezier(.2,.7,.2,1)"); expect(tokens.dark["hero-eyebrow"]).toBe("#2DD67F");
});
test("tokensToCss emits both schemes", () => {
  const out = tokensToCss();
  expect(out).toContain('--teal:#00776F'); expect(out).toContain(':root[data-theme="dark"]{');
});
// tests/unit/muiTheme.test.ts
test("palette maps DesignGuard tokens", () => {
  const l = theme.colorSchemes.light.palette, d = theme.colorSchemes.dark.palette;
  expect(l.primary.main).toBe("#00776F"); expect(d.primary.main).toBe("#3DDBB0");
  expect(l.error.main).toBe("#B42318"); expect(d.error.main).toBe("#FF8A7A");
  expect(l.background.default).toBe("#F3F6F5"); expect(d.background.paper).toBe("#10252B");
});
```

- [ ] **Step 2:** `npm test` → fails (modules missing).
- [ ] **Step 3:** Implement tokens (copy every `:root` / dark variable from `styles.css`), `tokensToCss`, theme, registry, layout, preview page, Tailwind config.
- [ ] **Step 4:** `npm test` → pass. `npm run typecheck`, `npm run lint`, `npm run build` → no errors.
- [ ] **Step 5:** `npm run dev`; http://127.0.0.1:3000 shows the preview in Plus Jakarta Sans on `#F3F6F5`; with Windows in dark mode the ground is `#0B1C21`.
- [ ] **Step 6:** Commit `feat(web): Next.js app with the DesignGuard theme`.

### Task 4: Core database and training data

**Files:**
- Create: `docker-compose.yml` (service `db` only), `infra/db/init.sql` (`CREATE DATABASE rcn_test; CREATE DATABASE rcn_e2e;`), root `.env.example` (`POSTGRES_PASSWORD`, `SESSION_SECRET`, `ENGINE_SERVICE_TOKEN`, `SEED_PASSWORD`), `apps/web/prisma.config.ts`, `prisma/schema.prisma`, migration `core_init`, `prisma/seed.ts`, `src/lib/db.ts`, `src/lib/jobRef.ts`, `src/lib/permissions.ts` (`PERMISSIONS: Record<Permission, string>` key → label, `PERMISSION_KEYS`, `type Permission`; Task 5 adds `can`), `vitest.db.config.ts`, `tests/setup/db.ts`, `tests/unit/jobRef.test.ts`, `tests/db/seed.test.ts`
- Modify: `apps/web/.env.example` (`DATABASE_URL=postgresql://rcn:<pw>@127.0.0.1:5433/rcn`, `TEST_DATABASE_URL=…/rcn_test`, `E2E_DATABASE_URL=…/rcn_e2e`, `SEED_PASSWORD`), `package.json` scripts `test:db` = `vitest run -c vitest.db.config.ts`, `db:migrate` = `prisma migrate dev`, `db:seed` = `prisma db seed`, `postinstall` = `prisma generate`

**Compose `db`:** `postgres:17`; `POSTGRES_USER=rcn`, `POSTGRES_PASSWORD=${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}`, `POSTGRES_DB=rcn`; ports `"127.0.0.1:5433:5432"`; volume `db-data`; `./infra/db/init.sql` → `/docker-entrypoint-initdb.d/`; healthcheck `pg_isready -U rcn`.

**Prisma 7 specifics:** `prisma.config.ts` = `import "dotenv/config"` + `defineConfig({ schema: "prisma/schema.prisma", migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" }, datasource: { url: env("DATABASE_URL") } })`. Schema: `generator client { provider = "prisma-client"; output = "../src/generated/prisma" }`, `datasource db { provider = "postgresql"; schemas = ["core"] }` (no `url`), `@@schema("core")` on every model and enum. `db.ts`: `new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) })` from `@/generated/prisma/client`, cached on `globalThis` in dev. Prisma 7 does not run generate or seed after migrate; run them explicitly.

**Models** (ids `String @id @default(uuid())` unless noted; table names in brackets):
- `User` [users]: `email @unique`, `name`, `passwordHash`, `active Boolean @default(true)`, `roleId` → `Role`, `sessionId String?`, `createdAt`, `updatedAt`
- `Role` [roles]: `key @unique`, `name` · `Permission` [permissions]: `key String @id`, `label` · `RolePermission` [role_permissions]: `@@id([roleId, permissionKey])`
- `Customer` [customers]: `name @unique` · `Client` [clients]: `name`, `email String?`, `customerId` → `Customer`
- `Job` [jobs]: `jobRef @unique` (column `job_ref`), `title`, `customerId`, `clientId?`, `address`, `suburb`, `state`, `postcode`, `lot String?`, `status String @default("active")`, `revisionOfId?` → `Job` (relation "Revisions"), `revisionKind RevisionKind?`, `createdAt`, `updatedAt` · `enum RevisionKind { amendment correction continuation }`
- `File` [files]: `jobId` → `Job`, `key @unique`, `name`, `contentType`, `size Int`, `uploadedById` → `User`, `uploadedAt`
- `AuditLog` [audit_log]: `id BigInt @id @default(autoincrement())`, `at @default(now())`, `userId?` → `User`, `action`, `jobRef String?`, `detail Json?`, `@@index([at])`
- `Event` [events]: `id BigInt @id @default(autoincrement())`, `type`, `jobRef`, `payload Json`, `createdAt`, `handledBy String[] @default([])`, `@@index([type, createdAt])`

**Interfaces:**
- `JOB_REF_RE = /^[A-Z]\d-\d{4}-\d{2}(?:-(AV|CT|C)(\d+))?$/`
- `normaliseJobRef(input: string): string | null` (trim + uppercase; null if no match)
- `parseJobRef(ref: string): { base: string; kind: "amendment" | "correction" | "continuation" | null; number: number | null } | null` (AV → amendment, C → correction, CT → continuation)
- `seed(db: PrismaClient, password: string): Promise<void>` — idempotent (upserts by unique keys; role permissions reset to the lists below). `assertSeedPassword(pw: string | undefined): string` throws `"SEED_PASSWORD must be at least 12 characters"`. Main reads `SEED_PASSWORD`.
- `db` (Prisma client), `PERMISSIONS`, `PERMISSION_KEYS`, `type Permission` used by Tasks 5–7; the seed reads its permission list from `PERMISSIONS`.

**Seed data (exact):**
- Permissions: `jobs.view` View jobs · `audit.view` View activity · `designguard.view` Open DesignGuard · `designguard.assess` Run DesignGuard assessments · `designguard.guide.verify` Verify compliance guides · `designguard.guide.publish` Publish compliance guide rules · `qg.view` Open Quality Gate · `qg.signoff` Sign off in Quality Gate
- Roles: `reviewer` Reviewer = all eight · `drafter` Drafter = `jobs.view designguard.view designguard.assess qg.view` · `estimator` Estimator = `jobs.view`
- Users (all `SEED_PASSWORD`): `reviewer@rcn.test` Riley Reviewer (training) · `drafter@rcn.test` Dana Drafter (training) · `estimator@rcn.test` Eli Estimator (training)
- Customers: Sample Builder One (training), Sample Builder Two (training). Clients: Alex Sample (training) at One, Jordan Example (training) at Two.
- Jobs: `A1-0001-26` "Single storey home (training)", One/Alex, Lot 12 Example Street, Sampleton, WA, 6999, lot 12 · `A1-0001-26-AV1` "Single storey home amendment 1 (training)", same customer/client/address, revision of `A1-0001-26`, amendment · `A1-0002-26` "Double storey home (training)", Two/Jordan, Lot 7 Training Avenue, Demoville, VIC, 3999, lot 7

**DB test setup:** `vitest.db.config.ts` loads `dotenv/config`, sets `test.env.DATABASE_URL = TEST_DATABASE_URL` and `SESSION_SECRET = "s".repeat(40)`, `fileParallelism: false`, `globalSetup: tests/setup/db.ts` (runs `npx prisma migrate reset --force` with that `DATABASE_URL`). Each DB test file calls `seed(db, "test-password-123")` in `beforeAll`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/jobRef.test.ts
expect(normaliseJobRef(" a1-0001-26 ")).toBe("A1-0001-26");
expect(parseJobRef("A1-0001-26-AV1")).toEqual({ base: "A1-0001-26", kind: "amendment", number: 1 });
expect(parseJobRef("A1-0001-26-C2")).toEqual({ base: "A1-0001-26", kind: "correction", number: 2 });
expect(parseJobRef("A1-0001-26-CT1")).toEqual({ base: "A1-0001-26", kind: "continuation", number: 1 });
expect(parseJobRef("A1-0002-26")).toEqual({ base: "A1-0002-26", kind: null, number: null });
for (const bad of ["A1-1-26", "A1-0001-2026", "../x", "A1-0001-26-X1", "A1-0001-26-AV", ""]) expect(normaliseJobRef(bad)).toBeNull();
// tests/db/seed.test.ts
test("seed is idempotent", async () => { await seed(db, PW); await seed(db, PW);
  expect(await db.job.count()).toBe(3); expect(await db.user.count()).toBe(3); expect(await db.permission.count()).toBe(8); });
test("every seeded name is labelled training", …) // customers, clients, users.name, jobs.title all match /\(training\)$/
test("job refs are RDMS format and revisions link", async () => {
  const jobs = await db.job.findMany({ include: { revisionOf: true } });
  for (const j of jobs) expect(normaliseJobRef(j.jobRef)).toBe(j.jobRef);
  const av1 = jobs.find((j) => j.jobRef === "A1-0001-26-AV1")!;
  expect(av1.revisionOf?.jobRef).toBe("A1-0001-26"); expect(av1.revisionKind).toBe("amendment"); });
test("tables live in the core schema", async () => {
  const rows = await db.$queryRaw<{ table_name: string }[]>`select table_name from information_schema.tables where table_schema = 'core'`;
  expect(rows.map((r) => r.table_name)).toEqual(expect.arrayContaining(
    ["users", "roles", "permissions", "role_permissions", "customers", "clients", "jobs", "files", "audit_log", "events"])); });
test("short seed password refused", () => expect(() => assertSeedPassword("short")).toThrow("at least 12"));
```

- [ ] **Step 2:** `docker compose up -d db`; `npm test` and `npm run test:db` → fail (modules missing).
- [ ] **Step 3:** Write the schema; `npx prisma migrate dev --name core_init`; `npx prisma generate`; implement `jobRef.ts`, `db.ts`, `seed.ts`; `npx prisma db seed`.
- [ ] **Step 4:** `npm test` and `npm run test:db` → pass.
- [ ] **Step 5:** Commit `feat(web): core schema (RDMS-shaped) with training seed` (schema, migration SQL, seed, tests; not `src/generated`).

### Task 5: Sign-in, sessions and permissions

**Files:**
- Create: `src/lib/auth/{password.ts,token.ts,session.ts,safeNext.ts}`, `src/lib/audit.ts`, `src/middleware.ts`, `src/app/signin/{page.tsx,actions.ts}`, `src/app/api/auth/signout/route.ts`, `src/components/NoAccess.tsx`, `tests/unit/token.test.ts`, `tests/unit/safeNext.test.ts`, `tests/db/session.test.ts`

**Interfaces:**
- `hashPassword(pw: string): Promise<string>` (bcryptjs, cost 12) · `verifyPassword(pw: string, hash: string): Promise<boolean>`
- `token.ts` (Edge-safe, jose HS256, `SESSION_SECRET`): `SESSION_COOKIE = "rcn_session"` · `signSession(c: { sub: string; sid: string }, ttlSeconds = 28800): Promise<string>` (throws `"SESSION_SECRET must be at least 32 characters"`) · `verifySession(t: string | undefined): Promise<{ sub: string; sid: string } | null>`
- `session.ts` (`import "server-only"`):
  - `type Session = { userId: string; name: string; email: string; roleName: string; permissions: string[] }`
  - `signIn(email: string, password: string): Promise<{ ok: true; token: string } | { ok: false; error: "Email or password is incorrect." }>` — email trimmed and lowercased; unknown email still runs one bcrypt compare against a fixed dummy hash; inactive = incorrect; success sets a new `sessionId = randomUUID()` (ends any other session) and audits `auth.sign_in`; failure audits `auth.sign_in_failed` with `detail: { email }`.
  - `getSessionFromToken(token: string | undefined): Promise<Session | null>` — verifies, then loads user and role permissions from the DB on every call; null if inactive or `sessionId !== sid`.
  - `getSession(): Promise<Session | null>` (reads the cookie) · `requireSession(path: string): Promise<Session>` (redirects to `/signin?next=<encoded path>`) · `signOut(s: Session): Promise<void>` (clears `sessionId`, audits `auth.sign_out`)
- Modify `permissions.ts` (Task 4): add `can(s: Session | null, p: Permission): boolean`
- `audit(action: string, o?: { userId?: string; jobRef?: string; detail?: Prisma.InputJsonValue }): Promise<void>`
- `safeNext(next: string | null | undefined): string` — returns `next` only if it starts with `/`, not `//` or `/\`, and is not `/signin…`; else `/jobs`.
- Cookie: `rcn_session`, HttpOnly, SameSite=Lax, path `/`, maxAge 28800, `Secure` only when `COOKIE_SECURE=true`.
- `middleware.ts`: matcher excludes `_next/`, `brand/`, `favicon.ico`, `signin`. No/invalid token → pages redirect to `/signin?next=<path+search>`; `/api/*` → 401 `{ "error": "Sign in required" }`. Uses `verifySession` only (Edge runtime, no Prisma).
- Sign-in page: port of the brand-side + form layout in `services/designguard/static/signin.html` with MUI; fields Email, Password; error in an Alert; already signed in → `redirect(safeNext(next))`. `signInAction` sets the cookie and redirects to `safeNext(next)`.
- `POST /api/auth/signout`: `signOut`, delete cookie, 303 to `/signin`.
- `NoAccess({ permission })`: "You don't have access to this page." + "Ask an administrator for the {label} permission."

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/token.test.ts  (SESSION_SECRET = "x".repeat(40) in beforeEach)
test("round trip", async () => expect(await verifySession(await signSession({ sub: "u1", sid: "s1" }))).toMatchObject({ sub: "u1", sid: "s1" }));
test("expired token rejected", async () => expect(await verifySession(await signSession({ sub: "u1", sid: "s1" }, -10))).toBeNull());
test("tampered token rejected", …)          // change one character of the signature → null
test("other secret rejected", …)            // sign with "y".repeat(40), verify with "x".repeat(40) → null
test("undefined → null", async () => expect(await verifySession(undefined)).toBeNull());
test("short secret refused", async () => { process.env.SESSION_SECRET = "short";
  await expect(signSession({ sub: "u", sid: "s" })).rejects.toThrow("at least 32 characters"); });
// tests/unit/safeNext.test.ts
expect(safeNext("/jobs/A1-0001-26?q=x")).toBe("/jobs/A1-0001-26?q=x");
for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "jobs", "", null, undefined, "/signin?next=/x"]) expect(safeNext(bad)).toBe("/jobs");
// tests/db/session.test.ts
test("email is normalised", async () => expect((await signIn("  Reviewer@RCN.test ", PW)).ok).toBe(true));
test("wrong password and unknown email give the same error", async () => {
  expect(await signIn("reviewer@rcn.test", "nope")).toEqual({ ok: false, error: "Email or password is incorrect." });
  expect(await signIn("nobody@rcn.test", PW)).toEqual({ ok: false, error: "Email or password is incorrect." }); });
test("second sign-in ends the first session", async () => {
  const a = await signIn("drafter@rcn.test", PW), b = await signIn("drafter@rcn.test", PW);
  expect(await getSessionFromToken(a.ok ? a.token : "")).toBeNull();
  expect(await getSessionFromToken(b.ok ? b.token : "")).not.toBeNull(); });
test("permissions are read live", …)   // drafter signed in; delete drafter's designguard.view row → session.permissions lacks it; restore
test("deactivated user is signed out", …) // set active=false → getSessionFromToken → null; restore; inactive sign-in → same error
test("estimator permissions", …)       // can(s, "jobs.view") true; can(s, "designguard.view") false
test("sign-in attempts are audited", …) // audit_log has auth.sign_in for the user and auth.sign_in_failed with detail.email
```

- [ ] **Step 2:** `npm test` and `npm run test:db` → new tests fail.
- [ ] **Step 3:** Implement the files above.
- [ ] **Step 4:** `npm test`, `npm run test:db`, `npm run typecheck` → pass.
- [ ] **Step 5:** Manual: `npm run dev`, sign in as `reviewer@rcn.test` → URL becomes `/jobs` (404 until Task 6); wrong password shows the message.
- [ ] **Step 6:** Commit `feat(web): sign-in, sessions and permission checks`.

### Task 6: Jobs, search and the DesignGuard engine client

**Files:**
- Create: `src/lib/jobs.ts`, `src/lib/engine.ts`, `src/components/PageHeader.tsx`, `src/app/(shell)/jobs/page.tsx`, `src/app/(shell)/jobs/[ref]/page.tsx`, `src/app/(shell)/jobs/[ref]/not-found.tsx` ("No job with that reference."), `src/app/(shell)/designguard/page.tsx`, `src/app/api/search/route.ts`, `tests/unit/engine.test.ts`, `tests/db/jobs.test.ts`
- Modify: `vitest.config.ts` and `vitest.db.config.ts` (alias `server-only` → `tests/setup/empty.ts`; the real package throws outside React Server Components), `apps/web/.env.example` (`DESIGNGUARD_URL=http://127.0.0.1:8765`, `ENGINE_SERVICE_TOKEN`), `services/designguard/.env.example` (note: same value as `ENGINE_SERVICE_TOKEN`)

**Interfaces:**
- Consumes: `db`, `normaliseJobRef` (Task 4); `requireSession`, `can`, `Session` (Task 5); engine contract and `ACTING_USER_FIXTURE` (Task 2).
- `type JobRow = { jobRef: string; title: string; address: string; suburb: string; state: string; customer: string; client: string | null; revisionKind: RevisionKind | null; updatedAt: Date }`
- `listJobs(q?: string, take = 50): Promise<JobRow[]>` — blank q = all; otherwise case-insensitive `contains` on jobRef, title, address, suburb, customer name, client name; ordered by jobRef.
- `type JobDetail = JobRow & { postcode: string; lot: string | null; status: string; revisionOf: string | null; revisions: { jobRef: string; revisionKind: RevisionKind }[] }` · `getJob(ref: string): Promise<JobDetail | null>` (ref already normalised)
- `engine.ts` (`import "server-only"`):
  - `type ActingUser = { id: string; name: string; permissions: string[] }` · `actingUser(s: Session): ActingUser`
  - `encodeActingUser(u: ActingUser): string` — base64url of UTF-8 `JSON.stringify({ id, name, permissions })` in that key order.
  - `engineFetch(path: string, user: ActingUser, init?: RequestInit): Promise<Response>` — `${DESIGNGUARD_URL}${path}`, headers `X-Service-Token` and `X-Acting-User`, `cache: "no-store"`, `signal: AbortSignal.timeout(5000)`.
  - `type EngineStatus = { ok: true; version: string; states: Record<string, { councils: number; estates: number; stateRules: boolean }> } | { ok: false; reason: "unreachable" | "rejected" | "error" }`
  - `designguardStatus(user: ActingUser): Promise<EngineStatus>` — `GET /api/meta`; network error or timeout → `unreachable`; 401/403 → `rejected`; other non-2xx or bad JSON → `error`; states = union of keys in `libraries.councils`, `libraries.estates`, `libraries.states_configured`.
- `GET /api/search?q=`: 401 without session; 403 `{ "error": "No access" }` without `jobs.view`; trimmed q shorter than 2 → `[]`; else `listJobs(q, 8)` as `{ jobRef, title, address, customer }[]`.
- `/jobs`: `requireSession("/jobs")`; without `jobs.view` → `NoAccess`. GET form `?q=`; table Job ref (mono link), Title, Address, Customer, Client, State, Updated; revision rows show a kind chip; empty → `No jobs match "{q}".`; 50 rows → "Showing the first 50. Refine the search."
- `/jobs/[ref]`: `normaliseJobRef(params.ref)` null or `getJob` null → `notFound()`. PageHeader (eyebrow = job ref, title, address line); facts Customer, Client, State, Lot, Status; "Revision of" link; Revisions list with kind. DesignGuard panel only with `designguard.view`: ok → `DesignGuard engine connected · v{version} · {state}: {councils} council libraries, {estates} estate libraries`; `rejected` → warning "DesignGuard engine refused the platform's service token. Check ENGINE_SERVICE_TOKEN."; otherwise warning "DesignGuard engine not reachable. Job details are still available."
- `/designguard`: `designguard.view` else `NoAccess`. Same status line plus a table State | Council libraries | Estate libraries | State rules; note "DesignGuard screens move into the platform in step 2."

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/engine.test.ts  (stub env DESIGNGUARD_URL="http://engine.test", ENGINE_SERVICE_TOKEN=TOKEN; vi.stubGlobal("fetch", fetchMock))
const ACTING_USER_FIXTURE = "eyJpZCI6InUtMSIsIm5hbWUiOiJab8OrIEV4YW1wbGUgKHRyYWluaW5nKSIsInBlcm1pc3Npb25zIjpbImpvYnMudmlldyIsImRlc2lnbmd1YXJkLnZpZXciXX0"; // same literal as the engine test
const user = { id: "u-1", name: "Zoë Example (training)", permissions: ["jobs.view", "designguard.view"] };
test("acting user encoding matches the engine fixture", () => expect(encodeActingUser(user)).toBe(ACTING_USER_FIXTURE));
test("sends token and acting user", async () => { await designguardStatus(user);
  const [url, init] = fetchMock.mock.calls[0]; const h = new Headers(init.headers);
  expect(url).toBe("http://engine.test/api/meta"); expect(h.get("x-service-token")).toBe(TOKEN);
  expect(h.get("x-acting-user")).toBe(ACTING_USER_FIXTURE); });
test("counts libraries per state", async () => { // meta: councils { WA: [{}, {}] }, estates {}, states_configured ["VIC"], version "0.1.0"
  expect(await designguardStatus(user)).toEqual({ ok: true, version: "0.1.0", states: {
    WA: { councils: 2, estates: 0, stateRules: false }, VIC: { councils: 0, estates: 0, stateRules: true } } }); });
test("engine down → unreachable", …)   // fetch rejects TypeError
test("timeout → unreachable", …)       // fetch rejects DOMException("…", "TimeoutError")
test("401 → rejected", …); test("500 → error", …); test("invalid JSON → error", …)
// tests/db/jobs.test.ts
const refs = (rows: JobRow[]) => rows.map((r) => r.jobRef);
expect(refs(await listJobs())).toEqual(["A1-0001-26", "A1-0001-26-AV1", "A1-0002-26"]);
expect(refs(await listJobs("sampleton"))).toEqual(["A1-0001-26", "A1-0001-26-AV1"]);
expect(refs(await listJobs("builder two"))).toEqual(["A1-0002-26"]);
expect(refs(await listJobs("jordan"))).toEqual(["A1-0002-26"]);
expect(await listJobs("   ")).toHaveLength(3); expect(await listJobs("A1", 2)).toHaveLength(2);
const j = await getJob("A1-0001-26");
expect(j?.customer).toBe("Sample Builder One (training)");
expect(j?.revisions).toEqual([{ jobRef: "A1-0001-26-AV1", revisionKind: "amendment" }]);
expect((await getJob("A1-0001-26-AV1"))?.revisionOf).toBe("A1-0001-26");
expect(await getJob("A1-9999-26")).toBeNull();
```

- [ ] **Step 2:** `npm test` and `npm run test:db` → new tests fail.
- [ ] **Step 3:** Implement the files above.
- [ ] **Step 4:** `npm test`, `npm run test:db`, `npm run typecheck` → pass.
- [ ] **Step 5:** Manual: engine running with the same token (`services/designguard/.env`), signed in as reviewer: `/jobs/A1-0001-26` shows "DesignGuard engine connected"; stop the engine and reload → the warning, job details still shown.
- [ ] **Step 6:** Commit `feat(web): jobs, search and DesignGuard engine client`.

### Task 7: App shell and end-to-end checks

**Files:**
- Create: `src/lib/nav.ts`, `src/components/shell/{Sidebar,TopBar,SearchPalette,ActivityBell,ThemeToggle}.tsx`, `src/app/(shell)/layout.tsx`, `src/app/(shell)/page.tsx` (redirect `/jobs`), `src/app/(shell)/quality-gate/page.tsx`, `src/app/api/activity/route.ts`, `playwright.config.ts`, `e2e/global-setup.ts`, `e2e/helpers.ts`, `e2e/{auth,jobs,shell}.spec.ts`, `tests/unit/nav.test.ts`
- Delete: `src/app/page.tsx` (Task 3 preview)
- Modify: `package.json` script `test:e2e` = `playwright test`; devDependency `@playwright/test`

**Interfaces:**
- Consumes: `getSession`, `can`, `Session` (Task 5); `/api/search` (Task 6); `audit_log` (Task 4).
- `type NavItem = { label: string; href?: string; permission?: Permission; soon?: true; icon: string }` · `type NavGroup = { label: string; items: NavItem[] }`
- `NAV`: Workspace → Jobs `/jobs` (`jobs.view`). Modules → DesignGuard `/designguard` (`designguard.view`), Quality Gate `/quality-gate` (`qg.view`), AI Estimating (soon), AI Rapid Estimate (soon), AI Intelligence Engine (soon).
- `navFor(permissions: string[]): NavGroup[]` — drops items whose permission is missing, keeps soon items (rendered disabled with a "Soon" chip), drops empty groups.
- `GET /api/activity`: 401 without session; 403 without `audit.view`; latest 20 as `{ at, action, label, userName, jobRef }`; labels `auth.sign_in` "Signed in", `auth.sign_out` "Signed out", `auth.sign_in_failed` "Failed sign-in".
- Shell behaviour, copied from `services/designguard/static/{index.html,theme.js}`: full sidebar above 1180px; icon rail at 861–1180px by default; toggle beside the logo remembered in localStorage `dg_nav` (`open`/`rail`); at 860px and below the sidebar is hidden and the top-bar button "Open menu" opens it as a drawer. Sidebar foot: user name, role name, Sign out. Top bar: search palette (opens on Ctrl+K or `/`; queries `/api/search` from 2 characters; arrow keys + Enter open the job), Activity bell (only with `audit.view`; unread count since last open, stored in localStorage `dg_bell_seen`), theme toggle (`useColorScheme().setMode`; aria-label "Switch to dark mode" / "Switch to light mode"). Icons are the inline SVGs from `index.html`.
- `(shell)/layout.tsx`: `getSession()` null → `redirect("/signin")`; renders the shell with `navFor(session.permissions)`.
- `/quality-gate`: `qg.view` else `NoAccess`; text "Quality Gate moves into the platform in step 3."
- Playwright: `use.channel = "msedge"`, `baseURL = "http://127.0.0.1:3100"`; `globalSetup` runs `prisma migrate reset --force` and the seed on `E2E_DATABASE_URL` with password `e2e-password-123`; `webServer` = [`npx next dev -H 127.0.0.1 -p 3100` with `DATABASE_URL=E2E_DATABASE_URL`, `DESIGNGUARD_URL=http://127.0.0.1:8766`, test token and secret; `python run.py` with `cwd: ../../services/designguard`, `DG_PORT=8766`, the same token, `DG_DATA` = a temp folder, url `http://127.0.0.1:8766/`], timeout 120 s. `signInAs(page, email)` helper.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/nav.test.ts
const labels = (g: NavGroup[]) => g.flatMap((x) => x.items.map((i) => i.label));
const SOON = ["AI Estimating", "AI Rapid Estimate", "AI Intelligence Engine"];
expect(labels(navFor(["jobs.view"]))).toEqual(["Jobs", ...SOON]);
expect(labels(navFor([...PERMISSION_KEYS]))).toEqual(["Jobs", "DesignGuard", "Quality Gate", ...SOON]);
expect(navFor([]).flatMap((g) => g.items).every((i) => i.soon)).toBe(true);
```

e2e (each a separate `test`):
- `auth.spec.ts`: signed out `/jobs/A1-0002-26` → URL `/signin?next=%2Fjobs%2FA1-0002-26`; sign in as reviewer → `/jobs/A1-0002-26` · wrong password → "Email or password is incorrect." · `/signin?next=https://evil.test` then sign in → URL path `/jobs` · Sign out → `/signin`; then `/jobs` → `/signin?next=%2Fjobs`
- `jobs.spec.ts` (reviewer unless stated): list → click `A1-0001-26` → "Sample Builder One (training)", "Alex Sample (training)", link `A1-0001-26-AV1`, "DesignGuard engine connected" · `/jobs/a1-0001-26` → heading shows `A1-0001-26` · `/jobs/not-a-ref` → "No job with that reference." · `/jobs?q=demoville` → only `A1-0002-26` · Ctrl+K, type `A1-0002`, Enter → `/jobs/A1-0002-26` · estimator: no "DesignGuard" link, `/designguard` → "You don't have access to this page.", job page has no DesignGuard panel
- `shell.spec.ts`: reviewer sidebar has links Jobs, DesignGuard, Quality Gate and three disabled "Soon" items · "Switch to dark mode" → `html[data-theme="dark"]`, still dark after reload · viewport 390×844: sidebar hidden, "Open menu" shows Jobs · reviewer bell lists "Signed in"; estimator has no Activity button

- [ ] **Step 2:** `npm test` → nav test fails; `npm run test:e2e` → fails.
- [ ] **Step 3:** Implement nav, shell components, layout, pages, activity route, Playwright config.
- [ ] **Step 4:** `npm test`, `npm run test:db`, `npm run test:e2e`, `npm run typecheck`, `npm run lint` → pass.
- [ ] **Step 5:** Commit `feat(web): app shell with permission menu, search, activity and theme; e2e`.

### Task 8: Full stack in Docker, parity check and docs

**Files:**
- Create: `services/designguard/Dockerfile` (`python:3.12-slim`, non-root user, `pip install -r requirements.txt`, `CMD ["python", "run.py"]`), `apps/web/Dockerfile` (`node:24-bookworm-slim`, multi-stage, Next `output: "standalone"`; runtime keeps the Prisma CLI, `prisma.config.ts` and migrations; start = `prisma migrate deploy && node server.js`), `apps/web/e2e/parity.spec.ts` (tagged `@parity`)
- Modify: `docker-compose.yml`, `apps/web/next.config.mjs` (`output: "standalone"`), `playwright.config.ts` (`grepInvert: /@parity/` by default), root `.env.example`, `README.md` (dev quick start in PowerShell; full stack; how to make 32+ character secrets: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`), `CLAUDE.md` + `AGENTS.md`

**Compose additions:**
- `designguard`: `build: ./services/designguard`; env `DG_HOST=0.0.0.0`, `DG_PORT=8765`, `DG_SERVICE_TOKEN=${ENGINE_SERVICE_TOKEN:?…}`; volume `engine-data:/app/data`; **no `ports`**.
- `web`: `build: ./apps/web`; env `DATABASE_URL=postgresql://rcn:${POSTGRES_PASSWORD}@db:5432/rcn`, `SESSION_SECRET`, `ENGINE_SERVICE_TOKEN`, `DESIGNGUARD_URL=http://designguard:8765`, `COOKIE_SECURE=false`, `HOSTNAME=0.0.0.0`; ports `"127.0.0.1:3000:3000"`; `depends_on: db (service_healthy), designguard (service_started)`.

**Parity check:** `PARITY_OLD_URL` (default `http://127.0.0.1:8765`, the engine run standalone without a token) vs the new app. Pages: old `/signin.html` ↔ new `/signin`; old `/` ↔ new `/jobs` (signed in). Sizes 1440×900 and 390×844; `colorScheme` light and dark. Output `test-results/parity/{old|new}-{page}-{width}-{scheme}.png`.

**CLAUDE.md / AGENTS.md:** commands (web: `cd apps/web; npm run dev | npm test | npm run test:db | npm run test:e2e`; engine: `cd services/designguard; python run.py; python -m pytest -q`; stack: `docker compose up -d --build`); architecture adds `apps/web`, `core` schema, service token; invariants add: 8. Browsers never call engines; engines require `X-Service-Token` when `DG_SERVICE_TOKEN` is set. 9. Access checks read permissions, never role names. 10. No module calls an LLM directly (AI gateway, step 4).

- [ ] **Step 1:** Stop any local engine on 8765. `docker compose up -d --build` → `docker compose ps` shows db healthy, designguard and web running.
- [ ] **Step 2:** Seed from the host (the stack uses the same `rcn` database on port 5433): `cd apps/web; npm run db:seed` → completes. http://127.0.0.1:3000 → sign in `reviewer@rcn.test` → `/jobs/A1-0001-26` shows "DesignGuard engine connected".
- [ ] **Step 3:** Engine is internal only: `curl.exe -s -o NUL -w "%{http_code}" http://127.0.0.1:8765/api/meta` → `000` (refused); `docker compose exec web node -e "fetch('http://designguard:8765/api/meta').then(r=>console.log(r.status))"` → `401`.
- [ ] **Step 4:** `docker compose down`. Start the engine standalone; `npx playwright test --grep @parity` → screenshots written. Put them side by side for Paul; note his verdict in the PR description.
- [ ] **Step 5:** Full suite: `cd services/designguard; python -m pytest -q` and `cd apps/web; npm test; npm run test:db; npm run test:e2e; npm run typecheck; npm run lint; npm run build` → all pass.
- [ ] **Step 6:** Commit `chore: docker compose stack, parity screenshots and platform docs`.
