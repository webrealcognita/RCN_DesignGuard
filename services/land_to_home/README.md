# Land-to-Home engine

RCN Land-to-Home Intelligence for RDMS Modules: which of a builder's house designs fit a lot, what the site will cost
(setbacks, coverage, permeability, height, no-build zones, levels and earthworks), and whether a floor plan meets the
lot's limits. FastAPI on 127.0.0.1:8800, PostgreSQL schema `land_to_home` (Alembic, migrated at start). Browsers
never call it: the web app proxies `/api/land-to-home/*` with the service token and the signed-in user.

Ported from the V4 prototype (kept as a reference in `prototype/`, with `prototype/EVALUATION.md`: what was kept,
improved, rebuilt and not taken). The prototype's direct OpenAI call was not carried over: the AI explanation goes
through the AI gateway (`explain-feasibility`) and is only ever an opinion.

## Run

```
docker compose up -d db
cd services/land_to_home
python run.py            # needs L2H_DATABASE_URL (and L2H_SERVICE_TOKEN outside standalone use)
python -m pytest -q      # needs L2H_TEST_DATABASE_URL (database name ending in _test or _e2e)
```

Env: `L2H_HOST`, `L2H_PORT` (8800), `L2H_DATABASE_URL`, `L2H_TEST_DATABASE_URL`, `L2H_SERVICE_TOKEN`,
`L2H_DESIGNGUARD_URL` (limits from DesignGuard's rules), `L2H_ESTIMATING_URL` (reviewed rate libraries),
`L2H_AI_GATEWAY_URL` (empty = AI explanation off).

## Rules the engine keeps

- Never "compliant". A plan-check breach is a Fail only when every limit involved comes from a validated DesignGuard
  rule and the lot, limits, no-build zones and plan measurements are confirmed; a draft or manual limit is Review;
  a missing limit or unconfirmed input is Verify. Best outcome: "No breaches found against the supplied limits
  (preliminary; not an approval)".
- A blank limit is not checked and the result says so. Each limit keeps its source (manual, or the DesignGuard rule
  and clause); a changed DesignGuard value becomes a manual entry.
- Real lots are matched only against a reviewed product range (reviewed by someone other than its last editor; any
  edit makes it a draft again). The fictional training range and lot never feed a real job, estimate or rate.
- Results, plan checks, the chosen design and the AI note are marked out of date as soon as the assessment changes.
- Earthworks rates from AI Estimating come only from a reviewed rate library, named as the source.
- AI: per-assessment consent (NONE / LOCAL / EXTERNAL); the gateway gets numbers only (no address, client or
  drawings); its answer is checked and shown as an opinion, never a result.

## API (all need `X-Service-Token` and `X-Acting-User` when the token is set)

| Route | Permission |
|---|---|
| `GET /api/health` | none |
| `GET /api/meta`, `GET /api/ai/status` | l2h.view |
| `GET/POST /api/catalogues`, `GET/PUT/DELETE /api/catalogues/{id}` | l2h.view / l2h.edit |
| `POST /api/catalogues/{id}/review` | l2h.review |
| `GET/POST /api/assessments` (`?job_ref=`), `GET/PUT/DELETE /api/assessments/{id}` | l2h.view / l2h.edit |
| `POST /api/assessments/{id}/run`, `/plan-review`, `/choose` | l2h.edit |
| `POST /api/assessments/{id}/limits/designguard`, `/rates/from-library` | l2h.edit |
| `PUT /api/assessments/{id}/consent`, `POST .../ai/explain`, `.../ai/stop` | l2h.edit |
| `PUT /api/assessments/{id}/job` (link once; the web checks the job) | l2h.edit |
| `GET /api/assessments/{id}/concept`, `POST .../handover` | l2h.view / l2h.edit |
| `GET /api/assessments/{id}/report.pdf`, `.../shortlist.csv` | l2h.view |
| `DELETE /api/jobs/{ref}/assessments` | l2h.edit |
| `POST /api/batch` (estate batch, nothing stored) | l2h.edit |
