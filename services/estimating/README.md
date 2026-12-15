# AI Estimating engine

Measured estimates (AI Estimating) and concept estimates (AI Rapid Estimate) for RDMS Modules. FastAPI on
127.0.0.1:8790, PostgreSQL schema `estimating` (Alembic, migrated at start). Browsers never call it: the web app
proxies `/api/estimating/*` with the service token and the signed-in user.

Ported from the RCN Estimate AI v2 pilot. The pilot's own OpenAI adapter was not carried over: AI reads go through
the AI gateway (`read-quantities`) and only ever create suggestions an estimator checks.

## Run

```
docker compose up -d db
cd services/estimating
python run.py            # needs EST_DATABASE_URL (and EST_SERVICE_TOKEN outside standalone use)
python -m pytest -q      # needs EST_TEST_DATABASE_URL (database name ending in _test or _e2e)
```

Env: `EST_HOST`, `EST_PORT` (8790), `EST_DATABASE_URL`, `EST_TEST_DATABASE_URL`, `EST_SERVICE_TOKEN`,
`EST_AI_GATEWAY_URL` (empty = AI reads off).

## Rules the engine keeps

- Every measure and rate has a source and a "checked" tick; unchecked or missing figures block approval.
- Approval needs `est.review`, no blocking issue, every QA check ticked, and an approver who did not change figures
  since the last approval. Any figure change clears the approval and the QA checks.
- Training templates are fictional and can never be approved.
- Rate libraries are per client: a draft until someone other than the last editor reviews it (all lines complete,
  effective date set). Estimates copy reviewed libraries only, with the library named as the rate source.
- DesignGuard figures, AI reads and concept options arrive as suggestions; applying one fills the measure unchecked.
- A priced concept option of a job (`POST /api/rapid/{id}/handover`, `est.edit`) becomes suggestions on that job's
  master estimate, started if there is none; a training concept feeds only a training master, a real one only a real one.
- AI reads need the estimate's consent scope (LOCAL or EXTERNAL) and a drawing of the same job.

## Code

- `app/measured.py`: measures, BOQ rules, evaluation, forks, option bundles, BOQ CSV.
- `app/rapid.py`: concept options, elemental rates, comparison, CSV.
- `app/estimates.py`, `app/rates.py`, `app/rapid_store.py`: storage and workflow; `app/main.py`: routes.
- `app/ai_client.py`: AI gateway client; `app/handover.py`: concept option → measured-estimate suggestions.
- `tests/test_calc.py` pins the pilot's regression figures.
