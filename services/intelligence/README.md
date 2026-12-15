# RCN AI Intelligence Engine

One searchable, reviewed view of the knowledge the modules hold: DesignGuard rules, official sources and
compliance guides; Quality Gate knowledge entries (client standards, regional requirements, procedures, past
errors); AI Estimating client rate libraries. FastAPI, port 8795, schema `intelligence`, Alembic.

The Engine only reads. Each module stays the place where knowledge is written and reviewed; `entries` is a copy,
refreshed every `INTEL_SYNC_MINUTES` (default 30; 0 = on request only) and by `POST /api/sync`.

## Run

```
docker compose up -d db
cd services/intelligence
python run.py            # needs INTEL_DATABASE_URL; http://127.0.0.1:8795
python -m pytest -q      # needs INTEL_TEST_DATABASE_URL (database name ending _test)
```

Env: `INTEL_SERVICE_TOKEN` (the shared engine token, used both ways), `INTEL_DESIGNGUARD_URL`,
`INTEL_QUALITY_GATE_URL`, `INTEL_ESTIMATING_URL` (blank = not connected), `INTEL_SYNC_MINUTES`,
`INTEL_REVIEW_DAYS` (default 365). Web env `INTELLIGENCE_URL`.

## Rules the engine keeps

- One status for every entry: REVIEWED (second named person, in date: the only status treated as fact), DRAFT,
  STALE (source changed, update found or review date passed), RETIRED (archived, superseded, retired).
- Fictional training content is DRAFT whatever its library says.
- Client separation: with a client, search and AI context give general entries plus that client's own only.
- `GET /api/context` (for AI on a job) gives REVIEWED entries only, each with its source, at most 30 and 20 000
  characters.
- People see only the modules they can open: rules and sources need `designguard.library.view`, guides
  `designguard.view`, knowledge entries `qg.view`, rate libraries `est.view`.
- The Engine reads the modules as "AI Intelligence Engine" with view permissions only. A module that cannot be read
  keeps its last entries and shows the error.

## Code

- `app/collect.py`: reading the modules and one entry per item (status mapping).
- `app/store.py`: sync, search (PostgreSQL full text, English stemming, plus title match for codes), AI context,
  overview. `app/main.py`: routes (`intel.view`: overview, search, entries, context; `intel.sync`: sync).
