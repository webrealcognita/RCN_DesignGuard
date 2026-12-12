# AI gateway

The one place that talks to AI providers (off, local Ollama, or Claude). Engines call it server-side with
`X-Service-Token`; browsers never do. Every job is logged in `ai_gateway.calls` (file hashes, counts, tokens, cost;
never page content). Design: `docs/superpowers/specs/2026-12-12-ai-gateway-design.md`.

## Run

```
docker compose up -d db          # from the repo root
cd services/ai_gateway
pip install -r requirements-dev.txt
python run.py                    # migrates, then serves http://127.0.0.1:8780 (--reload for dev)
python -m pytest -q              # needs AI_TEST_DATABASE_URL (a database ending _test or _e2e)
```

`GET /api/health` (no token) and `GET /api/status` (provider, model, location, ready, reason, month spend, cap).
Settings: see `.env.example`. Default provider is `off`.

Files: keys `jobs/<job_ref>/<id>` read the shared file store; keys `qg-accuracy/<case>/<file>` read the Quality Gate's
synthetic test set (fictional) under `AI_QG_ACCURACY_DIR` (a read-only mount in Docker). Anything else, or a key that
resolves outside its root, is refused.

Knowledge: `plan-tasks` and `check-change` take an optional `knowledge` list (`kind`, `title`, `body` up to 1000
characters, `source`, `version`; at most 30). The rule pack and knowledge together must stay within 20 000 characters
(422 beyond). The prompt names it reviewed Realcognita knowledge, reference only. Without it, prompts are unchanged.
