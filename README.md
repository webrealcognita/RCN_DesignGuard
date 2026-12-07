# RDMS Modules

The module workspace for RDMS (DesignGuard, RCN AI Quality Gate, AI Estimating, AI Rapid Estimate, AI Intelligence Engine), built outside RDMS first and moved into it later: a Next.js web app plus Python engines.

## Layout

- `services/designguard/` — DesignGuard drawing compliance engine (FastAPI) with the Quality Gate sub-app. See [services/designguard/README.md](services/designguard/README.md).
- `apps/web/` — Next.js web app (sign-in, permissions, jobs, module shell). Calls the engines from the server only.
- `infra/db/` — database bootstrap SQL.
- `docs/` — project documentation.

## Secrets

Use 32+ character random values for `SESSION_SECRET` and `ENGINE_SERVICE_TOKEN`:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Never commit `.env` files.

## Dev quick start (PowerShell)

Needs Docker Desktop, Node 24+ and Python 3.11+.

```powershell
Copy-Item .env.example .env                      # then set real values (see Secrets)
Copy-Item apps/web/.env.example apps/web/.env    # DATABASE_URL, SESSION_SECRET, ENGINE_SERVICE_TOKEN, SEED_PASSWORD ...
Copy-Item services/designguard/.env.example services/designguard/.env   # DG_SERVICE_TOKEN = ENGINE_SERVICE_TOKEN

docker compose up -d db                          # PostgreSQL on 127.0.0.1:5433

cd apps/web
npm ci
npx prisma migrate deploy
npm run db:seed                                  # training users and jobs; password = SEED_PASSWORD
npm run dev                                      # http://127.0.0.1:3000   (second terminal: engine below)

cd ../../services/designguard
python -m venv .venv; .venv\Scripts\activate; pip install -r requirements-dev.txt
python run.py                                    # http://127.0.0.1:8765
```

Data layout: the `core` schema (users, jobs, files, activity) belongs to the web app (Prisma); the `designguard` schema (projects,
page text, activity) belongs to the engine (Alembic, applied when `python run.py` starts). Uploaded drawings live in a shared
file store: `data/files` in dev (override with `FILE_STORE_DIR` for web and `DG_FILE_STORE` for the engine) and the `files`
volume at `/data/files` in Docker. Engine `.env` keys: `DG_DATABASE_URL`, `DG_TEST_DATABASE_URL` (a database ending `_test` or
`_e2e`), `DG_FILE_STORE`, `DG_SERVICE_TOKEN`.

`infra/db/init.sql` creates the `rcn_test` and `rcn_e2e` databases, but only when the `db-data` volume is first created.
If the volume already exists, create them by hand (`docker compose exec db psql -U rcn -c "CREATE DATABASE rcn_test"`, same for
`rcn_e2e`) or run `docker compose down -v` — which wipes all local database data and uploaded drawings.

Tests: `cd apps/web; npm test; npm run test:db; npm run test:e2e` and `cd services/designguard; python -m pytest -q`.

## Full stack in Docker

```powershell
docker compose up -d --build
docker compose logs -f web                       # wait for "Ready" (migrations run first), then Ctrl+C
cd apps/web; npm run db:seed                     # once, from the host (same database, port 5433)
```

Seeding uses `apps/web/.env` from the dev quick start: `DATABASE_URL` pointing at 127.0.0.1:5433 with the same
`POSTGRES_PASSWORD`, and `SEED_PASSWORD`. Seed only after the web container has applied migrations, or it fails with
"relation core.… does not exist".

Open http://127.0.0.1:3000 and sign in as `reviewer@rcn.test`.
The DesignGuard engine has no published port: only the web container can reach it, with the service token.
`docker compose down` stops the stack; add `-v` to also delete the database, engine data and every uploaded drawing
(the `files` volume).

## DesignGuard demo pack

Seven fictional Victorian jobs (`A1-0101-26` to `A1-0107-26`, all "(training)"), one per case in the brief plus a clean job.
`npm run db:seed` creates the jobs; `cd apps/web; npm run demo:load` sets the details, stores the drawing, registers it
with the engine and runs the assessment for `A1-0101-26` to `A1-0106-26` as the seeded reviewer (safe to repeat).
`A1-0107-26` stays empty for the live upload. The drawings are `services/designguard/samples/demo/*.pdf`
(regenerate with `python scripts/make_samples.py`). The loader runs on the host and needs the engine and the file store
reachable from the host (`DESIGNGUARD_URL`, `ENGINE_SERVICE_TOKEN`, `FILE_STORE_DIR`, `DATABASE_URL` in `apps/web/.env`);
the Docker engine publishes no port, so point these at a host engine (`python run.py` with the same database and file
store). Presenter script: `docs/demo/designguard-demo-script.md`.

## Visual parity check

Compares the old DesignGuard UI with the new app (sign-in and home, 1440 and 390 wide, light and dark).
Run the engine standalone without a token, then:

```powershell
cd services/designguard; $env:DG_SERVICE_TOKEN = ""; python run.py     # old UI on :8765
cd apps/web; npx playwright test --grep @parity                        # writes test-results/parity/*.png
```
