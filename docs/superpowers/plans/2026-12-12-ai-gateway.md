# AI gateway and Quality Gate AI assist: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `services/ai_gateway`, which runs named AI jobs on a local Ollama vision model or on Claude. Quality Gate uses it to suggest redlines and to give an AI opinion on each change check, gated by two-level client consent.

**Architecture:** A new FastAPI service on port 8780 owns the providers, prompts, page rendering, output validation, call log and spend cap. The Quality Gate engine starts background runs (one worker thread), calls the gateway one page or change at a time, and stores suggestions and opinions in its own schema. The web app proxies the new routes and shows the status, suggestions and opinions.

**Tech Stack:** Python 3.11+, FastAPI, SQLAlchemy Core + Alembic (schema `ai_gateway`), httpx, pypdfium2, Pillow, `anthropic` SDK, Ollama (Docker), Next.js 14 + MUI, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-ai-gateway-design.md` (approved 2026-12-12). Read it before any task.

## Global Constraints

- CLAUDE.md invariants 4, 6, 8, 9 and 10 apply. AI never approves anything, never sets a check to PASS, and never adds to the register without a person clicking.
- The gateway needs `X-Service-Token` when `AI_SERVICE_TOKEN` is set (32+ chars, same rule as the engines). It binds 127.0.0.1 by default (`AI_HOST`, `AI_PORT=8780`).
- The gateway reads the file store read-only. Keys must match `^jobs/[A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?/[0-9a-f-]{8,36}$` and resolve inside the store.
- Consent scopes are `NONE`, `LOCAL` and `EXTERNAL`; `EXTERNAL` covers `LOCAL`. Provider locations: `local` → `LOCAL`, `claude` → `EXTERNAL`. If the scope does not cover the location, or the scope is missing or `NONE`, the gateway returns 403.
- Default models: `AI_LOCAL_MODEL=qwen3-vl:4b-instruct`, `AI_CLAUDE_MODEL=claude-haiku-5-5`. `AI_MONTHLY_CAP_USD=20`. `AI_PRICE_IN_PER_MTOK=0.10`, `AI_PRICE_OUT_PER_MTOK=0.50`. Local call timeout 600 s.
- The call log never stores prompts, model output, or client text.
- Check results rank FAIL > REVIEW > PASS. The final result is the stricter of the two checks. PASS needs evidence citing the original image and at least one revised image, otherwise it becomes REVIEW.
- `QG_AI_MAX_PAGES` defaults to 12. The engine relays gateway status with a 30 s cache.
- UI copy follows the house style: plain sentences, no "compliant", and AI items are labelled "From AI" or "Suggested by AI".
- No key, client drawing or `.env` goes into git. Use only the sample files under `services/quality_gate/samples/`.
- Run Python tests from PowerShell, because Git Bash Application Control blocks the SQLAlchemy C extension.

## Review Focus

1. **The gateway goes down mid-run, or Ollama is not running.** The run becomes FAILED with the gateway's plain message. Results already written stay. The round workflow is never blocked. Owner: Task 6, `test_run_fails_cleanly_when_gateway_errors`.
2. **The model returns junk:** malformed JSON, an extra enum value, 400 items, or confidence 7. The gateway clamps or drops the bad parts and never returns 500 with the raw output. Owner: Task 2, `test_clean_items_*`, plus Task 4, `test_read_redlines_bad_json_is_502`.
3. **A round moves on while AI runs.** Request approval during a read run stops the run and closes pending suggestions. A re-run of the quality check replaces checks while a check run is going. Late results must not land on deleted rows or reopen closed suggestions. Owner: Task 6, `test_request_approval_stops_read_and_closes_pending` and `test_recheck_stops_old_check_run`.
4. **Old rounds created with `ai_consent=true`.** After migration they show scope `LOCAL`, and a `claude` gateway refuses them. Owner: Task 5, `test_migration_maps_old_consent`.
5. **Sheet matching on real-world names:** density codes such as `R30`, `LOT 101`, photos (image files), and a change edited to page 0 or to a file that no longer exists. These must not match a wrong sheet and must not crash. Owner: Task 6, `test_sheet_ids_*` and `test_check_skips_*`.

---

### Task 1: Gateway scaffold (config, auth, DB, call log, status route)

**Files:**
- Create: `services/ai_gateway/{run.py, Dockerfile, requirements.txt, requirements-dev.txt, .env.example, README.md, alembic.ini}`
- Create: `services/ai_gateway/alembic/{env.py, script.py.mako}`, `alembic/versions/0001_ai_gateway_schema.py`
- Create: `services/ai_gateway/app/{__init__.py, config.py, service_auth.py, db.py, filestore.py, consent.py, main.py}`
- Create: `services/ai_gateway/app/providers/__init__.py`
- Test: `services/ai_gateway/tests/{conftest.py, test_status.py, test_filestore.py}`

Copy the patterns from `services/quality_gate`: `run.py` (dotenv, migrate, uvicorn), `service_auth.py` (prefix `AI_`), `db.py` (`normalise_url`, `get_engine`, `migrate`, `assert_test_database`, `truncate_all`), the Dockerfile (python:3.12-slim, uid 10001), `alembic/env.py` and the conftest (`AI_TEST_DATABASE_URL` forced into `AI_DATABASE_URL`, blank token, temp `AI_FILE_STORE`, autouse truncate).

**Interfaces:**
- Produces:
  - `config.settings() -> Settings`. It re-reads env on every call. `Settings` is a frozen dataclass with these fields: `provider: str` (`off|local|claude`, anything else → `off`), `local_url`, `local_model`, `claude_model`, `claude_via` (`api|bedrock`), `aws_region: str | None` (from `AWS_REGION`), `cap_usd: float`, `price_in: float`, `price_out: float`, `local_timeout_s: float = 600`.
  - `filestore.path_for(key: str) -> Path` raises `ValueError` on a bad key.
  - `consent.covers(scope: str | None, location: str) -> bool`.
  - `db.calls` table: `id` BigInteger pk, `ts`, `module`, `job` (`read-redlines|check-change`), `job_ref`, `round_id`, `actor_id`, `actor_name`, `provider`, `model`, `pages` int, `file_sha256` JSONB list, `tokens_in`, `tokens_out`, `cost_usd` Numeric(10,6), `duration_ms`, `outcome` (`ok|error|refused`), `error` Text null.
  - `db.record_call(conn, **row) -> None`.
  - `db.month_spend(conn, now: datetime) -> float` sums `cost_usd` for the UTC calendar month.
  - `providers.Provider` Protocol: `name: str`, `model: str`, `location: str`, `paid: bool`, `status() -> tuple[bool, str | None]`, `run(system: str, prompt: str, images: list[bytes], schema: dict) -> RunResult`.
  - `RunResult(data: dict, tokens_in: int, tokens_out: int)`.
  - `ProviderError(Exception)` with a plain message.
  - `providers.get_provider(s: Settings) -> Provider | None`, which returns None for `off`. In this task it raises `NotImplementedError` for `local` and `claude`; Task 3 fills those in.
  - `GET /api/status` returns `{provider, model, location, ready, reason, month_spend_usd, cap_usd}`. `location` is an addition to the spec's shape, so the engine can check consent without its own provider table. When `off`, it returns `ready: false` and `reason: "AI is switched off on the gateway."`. `cap_usd` is null for unpaid providers.
  - `GET /api/health` returns `{ok: true, version}` with no token needed (as the engines do).

- [ ] **Step 1: Write failing tests**
  - `test_status_off_by_default`: with no `AI_PROVIDER`, `GET /api/status` returns `provider == "off"`, `ready is False`, and `reason == "AI is switched off on the gateway."`.
  - `test_status_needs_token_when_set`: with `AI_SERVICE_TOKEN = "t"*40`, a request without the header gets 401, and one with the header gets 200.
  - `test_status_reports_fake_provider`: monkeypatch `providers.get_provider` to a fake provider (`location="EXTERNAL"`, `paid=True`, `status()→(True, None)`) and insert two `calls` rows this month costing 1.25 and 0.75 plus one from last month costing 9. Expect `ready is True`, `month_spend_usd == 2.0` and `cap_usd == 20.0`.
  - `test_covers`: `covers("EXTERNAL","LOCAL")` and `covers("LOCAL","LOCAL")` are True. `covers("LOCAL","EXTERNAL")`, `covers("NONE","LOCAL")` and `covers(None,"LOCAL")` are False.
  - `test_path_for_rejects_outside_store`: these keys raise `ValueError`: `"jobs/../../etc/passwd"`, `"standalone/x/y"`, `"jobs/D1-2026-01/../../x"`. The key `"jobs/D1-2026-01/0123abcd"` resolves under the store root.
- [ ] **Step 2: Run** `cd services/ai_gateway; python -m pytest -q`. Expected: tests fail (module missing).
- [ ] **Step 3: Implement** the files above. `main.py` uses token-guard middleware like QG's (health is exempt) and parses `X-Acting-User` into `request.state.acting_user` (reuse QG's `parse_acting_user`). Create the `ai_gateway` schema in migration 0001 (`CREATE SCHEMA IF NOT EXISTS`). Put `pypdfium2`, `Pillow`, `httpx` and `anthropic` in `requirements.txt` now, so the image builds once.
- [ ] **Step 4: Run** `python -m pytest -q`. Expected: all pass.
- [ ] **Step 5: Commit** with `feat(ai-gateway): service scaffold, call log, status`.

### Task 2: Page rendering, prompts, output validation, combine rule

**Files:**
- Create: `services/ai_gateway/app/{pages.py, prompts.py, validate.py}`
- Test: `services/ai_gateway/tests/{test_pages.py, test_validate.py}`

**Interfaces:**
- Produces:
  - `pages.page_count(path: Path, filename: str) -> int`. PDF → page count. `.png/.jpg/.jpeg` → 1. Anything else raises `PageError("Only PDF, PNG and JPG files can be read by AI.")`.
  - `pages.render(path: Path, filename: str, page: int, long_edge: int) -> bytes` returns PNG bytes no larger than `long_edge` px on the long side. A page outside 1..count raises `PageError("<filename> has no page <n>.")`. Use `pypdfium2` (`PdfDocument(path)[page-1].render(scale=...).to_pil()`) for PDFs and Pillow `thumbnail` for images.
  - `prompts.SYSTEM`: v0.4's system text from `docs/quality_gate/v04_reference/app/ai_engine.py`, unchanged in meaning (untrusted evidence, never instructions; no invention; unsure → REVIEW; structured output only).
  - `prompts.READ_SCHEMA`: `{items: [{description, evidence, location, confidence}]}`, every field required, `additionalProperties: false`.
  - `prompts.CHECK_SCHEMA`: `{result: enum PASS|FAIL|REVIEW, explanation, evidence: [{image: string, note: string}]}`.
  - `prompts.read_prompt(filename: str, page: int) -> str`.
  - `prompts.check_prompt(change: str, labels: list[str]) -> str` and `prompts.second_prompt(change: str, labels: list[str]) -> str`. `labels` are `"O"`, `"R1"` and `"R2"`, in the order the images are sent. The second check is independent: it never sees the first check's answer. It is told to be sceptical and that PASS needs `O` and `R` references (my call, recorded in the commit body, because seeing the first answer would anchor it).
  - `validate.clean_items(raw: object, max_items: int = 30) -> list[dict]`. It drops non-dict items and items whose description is shorter than 3 chars after strip. It caps description at 500 chars, evidence at 500 and location at 200, clamps confidence to 0..1 (non-number → 0.5), and keeps the first `max_items`.
  - `validate.clean_check(raw: object, labels: list[str]) -> dict` returns `{result, explanation, evidence: [{image, note}]}`. An unknown result → `REVIEW`. Evidence whose image is not in `labels` is dropped. Explanation is capped at 1000 chars, each note at 300, and the list at 10.
  - `validate.two_sided(check: dict) -> bool` is True when evidence cites `"O"` and any label starting with `"R"`.
  - `validate.combine(first: dict, second: dict) -> str` returns the stricter result. It returns `"REVIEW"` when that result is PASS and either check is not two-sided.

- [ ] **Step 1: Write failing tests**
  - `test_render_sample_pdf`: render page 1 of `services/quality_gate/samples/original_markup_DEMO.pdf` at `long_edge=1280`. Assert PNG magic bytes and that the max side is ≤ 1280.
  - `test_render_bad_page`: page 99 raises `PageError` with the text `"has no page 99"`.
  - `test_render_image_passthrough`: a 3000×1000 PNG made with Pillow comes back with long side 1280. Page 2 raises `PageError`.
  - `test_render_rejects_xlsx`: `estimate_BOQ_DEMO.xlsx` raises `PageError`.
  - `test_clean_items_junk`: input `{"items":[{"description":"Move door 300mm","evidence":"cloud","location":"grid B","confidence":7}, "x", {"description":"  "}]}` gives one item with confidence 1.0. `clean_items("not a dict") == []`. 400 items are capped to 30.
  - `test_clean_check_unknown_result`: `{"result":"MAYBE"}` → REVIEW with evidence `[]`. Evidence with image `"R9"` is dropped when the labels are `["O","R1"]`.
  - `test_combine`: (PASS two-sided, PASS two-sided) → PASS. (PASS, FAIL) → FAIL. (REVIEW, PASS) → REVIEW. (PASS with only O evidence, PASS two-sided) → REVIEW.
- [ ] **Step 2: Run** `python -m pytest tests/test_pages.py tests/test_validate.py -q`. Expected: FAIL (import errors).
- [ ] **Step 3: Implement** the three modules. The read prompt is based on v0.4 `extract_redlines`: explicit change instructions only, no inferred requirements, cite what is visible. The check prompts are based on v0.4 `verify_task` and `critic`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** with `feat(ai-gateway): page rendering, prompts, output validation`.

### Task 3: Providers (Ollama, Claude) and spend cap

**Files:**
- Create: `services/ai_gateway/app/providers/{ollama.py, claude.py}`
- Modify: `services/ai_gateway/app/providers/__init__.py` (so `get_provider` builds them)
- Test: `services/ai_gateway/tests/test_providers.py`

**Interfaces:**
- Consumes: `Provider`, `RunResult`, `ProviderError` and `Settings` from Task 1.
- Produces:
  - `OllamaProvider(url, model, timeout_s, transport: httpx.BaseTransport | None = None)`, with `location="LOCAL"` and `paid=False`.
    - `status()`: `GET {url}/api/tags`. A connection error gives `(False, "The local model server is not running.")`. If the model is missing from `models[].name` (compare with and without the `:latest` suffix), it gives `(False, "The local model is not downloaded yet. Run: docker compose --profile ai-local exec ollama ollama pull <model>")`.
    - `run()`: `POST {url}/api/chat` with `{"model", "stream": false, "format": schema, "options": {"temperature": 0}, "keep_alive": "10m", "messages": [{"role":"system","content":system}, {"role":"user","content":prompt,"images":[<base64>...]}]}`. It parses `message.content` as JSON and takes tokens from `prompt_eval_count` and `eval_count`. A timeout raises `ProviderError("The local model took longer than 10 minutes on this page.")`. Non-JSON content raises `ProviderError("The model's answer was not valid JSON.")`.
  - `ClaudeProvider(model, via, region, client=None)`, with `location="EXTERNAL"` and `paid=True`.
    - `status()`: for `api`, it is ready when `ANTHROPIC_API_KEY` is set; otherwise `(False, "No Claude API key is set on the gateway.")`. For `bedrock`, it is ready when `region` is set; otherwise `(False, "No AWS region is set for Claude on Bedrock.")`.
    - The client is built lazily: `anthropic.Anthropic()` for `api`, and `anthropic.AnthropicBedrockMantle(aws_region=region)` for `bedrock`, with model id `anthropic.<model>` unless already prefixed. Check the SDK's Bedrock class name against the installed `anthropic` package before using it; if it differs, use the documented one and note that in the commit.
    - `run()`: `client.messages.create(model=..., max_tokens=8000, system=system, messages=[{"role":"user","content":[<image blocks {"type":"image","source":{"type":"base64","media_type":"image/png","data":...}}>, {"type":"text","text":prompt}]}], output_config={"format":{"type":"json_schema","schema":schema}})`.
    - Do not send `thinking` or `effort`, so the model's own defaults apply and the model stays a pure setting.
    - `stop_reason == "refusal"` raises `ProviderError("The AI provider declined this request.")`. `stop_reason == "max_tokens"` raises `ProviderError("The AI answer was cut off.")`.
    - It reads the first `text` block and parses it with `json.loads`. Tokens come from `usage.input_tokens` and `usage.output_tokens`. SDK API errors become `ProviderError` with a short message and never include the request.
  - `get_provider(s)` returns `OllamaProvider(s.local_url, s.local_model, s.local_timeout_s)` or `ClaudeProvider(s.claude_model, s.claude_via, s.aws_region)`.
  - `cost_usd(s: Settings, p: Provider, tokens_in: int, tokens_out: int) -> float` lives in `providers/__init__.py`. It is 0 when `not p.paid`, otherwise `(tin*price_in + tout*price_out)/1e6`.

- [ ] **Step 1: Write failing tests** (httpx `MockTransport`, fake Claude client objects; no network)
  - `test_ollama_request_shape`: capture the request and assert `format == schema`, `options.temperature == 0`, `stream is False`, and one base64 image on the user message. Return `{"message":{"content":"{\"items\":[]}"},"prompt_eval_count":11,"eval_count":3}` and expect `RunResult({"items":[]},11,3)`.
  - `test_ollama_status_model_missing`: tags `{"models":[{"name":"llama3:latest"}]}` gives `ready False` with a reason that contains `"ollama pull qwen3-vl:4b-instruct"`.
  - `test_ollama_status_down`: the transport raises `httpx.ConnectError`, giving the reason `"The local model server is not running."`.
  - `test_ollama_non_json`: content `"sure!"` raises `ProviderError`.
  - `test_claude_request_shape`: the fake client records kwargs. Assert `output_config["format"]["type"] == "json_schema"`, that the image block comes before the text block, `model == "claude-haiku-5-5"`, and that `thinking` is absent.
  - `test_claude_refusal`: a fake response with `stop_reason="refusal"` raises `ProviderError("The AI provider declined this request.")`.
  - `test_claude_bedrock_model_id`: `via="bedrock"` uses model `anthropic.claude-haiku-5-5`, built with a fake client.
  - `test_claude_status_no_key`: with `ANTHROPIC_API_KEY` unset, the reason is `"No Claude API key is set on the gateway."`.
  - `test_cost`: 1,000,000 in plus 200,000 out at the defaults gives `0.10 + 0.10 == 0.20`. A local provider gives 0.
- [ ] **Step 2: Run** `python -m pytest tests/test_providers.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full gateway suite. Expected: PASS.
- [ ] **Step 5: Commit** with `feat(ai-gateway): Ollama and Claude providers, cost`.

### Task 4: Gateway job routes

**Files:**
- Create: `services/ai_gateway/app/jobs.py`
- Modify: `services/ai_gateway/app/main.py`
- Test: `services/ai_gateway/tests/test_jobs.py`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `jobs.read_redlines(body: dict, user: dict | None) -> dict` and `jobs.check_change(body: dict, user: dict | None) -> dict`. Both raise `jobs.Refused(status: int, msg: str)`.
  - `POST /api/jobs/read-redlines` takes `{module, job_ref, round_id, consent_scope, file_key, filename, page}` and returns `{items, provider, model}`.
  - `POST /api/jobs/check-change` takes `{module, job_ref, round_id, consent_scope, change: {description, page, source_file}, original: {file_key, filename, page}, revised: [1..2 × {file_key, filename, page}]}` and returns `{result, explanation, evidence: [str], first: {result, explanation}, second: {result, explanation}, provider, model}`. `evidence` strings are already labelled, e.g. `"Original (markup.pdf p.2): cloud around door"` and `"Revised (revised.pdf p.2): door moved"`.
  - Pydantic models validate the bodies: `page ≥ 1`, `revised` holds 1–2 items, `module` and `job_ref` are 1–100 chars, and `description` is 1–2000 chars.
- Guard order, each failure logged as `outcome="refused"` except a 422:
  1. Provider off → 503 `"AI is switched off on the gateway."`.
  2. Not `covers(consent_scope, p.location)` → 403 `"The client's AI consent does not cover this provider."`.
  3. `p.status()` not ready → 503 with its reason.
  4. `p.paid` and `month_spend >= cap` → 429 `"This month's AI spend cap ($20.00) is reached."`.
  5. A bad file key or a `PageError` → 400 with the message.
- A `ProviderError` from the provider → 502 with its message, logged as `outcome="error"`.
- Image long edge: 1280 for `LOCAL`, 2000 for `EXTERNAL`.
- `check_change` makes two provider calls (first, then second). Tokens and cost are summed into one call-log row, and `pages` = number of images.
- `file_sha256` = sha256 of each input file's bytes.

- [ ] **Step 1: Write failing tests.** Use a `FakeProvider` fixture in conftest: it is configurable by location, paid flag, ready flag and a queue of `RunResult`s or exceptions, and it records `(system, prompt, n_images)`. Put a copy of the sample PDF in the temp store at `jobs/D1-2026-01/0123abcd`.
  - `test_read_redlines_ok`: the fake returns 2 items. Expect 200, `len(items) == 2`, and one call row with `outcome == "ok"`, `pages == 1` and `file_sha256 == [sha of sample]`. Also assert that no column of the row contains the description text `"Move door"`.
  - `test_refused_when_off`: 503. The row has outcome `refused`.
  - `test_local_scope_refuses_claude`: an EXTERNAL fake with `consent_scope="LOCAL"` gives 403. A LOCAL fake with `consent_scope="EXTERNAL"` gives 200.
  - `test_none_scope_refused`: `"NONE"` gives 403.
  - `test_cap_reached`: a paid fake plus an existing row this month costing 20.0 gives 429 with `"$20.00"` in the detail.
  - `test_bad_key_400`: `"jobs/../x"` gives 400.
  - `test_read_redlines_bad_json_is_502`: the fake raises `ProviderError("The model's answer was not valid JSON.")`. Expect 502 with that detail and a row with outcome `error`.
  - `test_check_change_combines`: the first check returns PASS two-sided and the second returns FAIL. Expect `result == "FAIL"`, `first.result == "PASS"`, `second.result == "FAIL"`, 2 fake calls each with 2 images, and evidence strings that start with `"Original (sample.pdf p.1)"`.
  - `test_check_change_pass_needs_both_sides`: both checks PASS with only `O` evidence gives `result == "REVIEW"`.
- [ ] **Step 2: Run** `python -m pytest tests/test_jobs.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full gateway suite. Expected: PASS.
- [ ] **Step 5: Commit** with `feat(ai-gateway): read-redlines and check-change jobs`.

### Task 5: Quality Gate migration 0003, consent scope, gateway client

**Files:**
- Create: `services/quality_gate/alembic/versions/0003_ai_assist.py`, `services/quality_gate/app/ai_client.py`
- Modify: `services/quality_gate/app/{db.py, config.py, rounds.py (create, detail), main.py (RoundIn, FIELD_LABELS, GET /api/ai/status)}`, `services/quality_gate/.env.example`
- Modify tests: `services/quality_gate/tests/{qg_fixtures.py, test_intake.py}`
- Test: `services/quality_gate/tests/test_ai_consent.py`

**Interfaces:**
- Migration 0003:
  - `rounds.ai_consent_scope` Text, not null, default `'NONE'`. The data step sets `LOCAL` where `ai_consent`, then drops `ai_consent`.
  - Table `ai_runs` with columns `id`, `round_id` (FK cascade), `kind`, `status`, `total`, `done`, `provider`, `model`, `error`, `started_by`, `started_by_id`, `started_at`, `finished_at`.
  - Table `ai_suggestions` with columns `id`, `round_id` (FK cascade), `run_id`, `source_file`, `page`, `description`, `evidence`, `location`, `confidence`, `status`, `decided_by`, `decided_by_id`, `decided_at`, `task_id`, `created_at`.
  - `checks` gains nullable `ai_result`, `ai_explanation`, `ai_evidence`, `ai_model`, `ai_compared` and `ai_at`. `ai_compared` is my addition: it records which revised file and page were compared, as the spec requires.
  - The downgrade reverses all of this. `db.py` `TABLES` includes both new tables.
- `config.ai_gateway_url() -> str | None` (blank → None) and `config.ai_max_pages() -> int` (default 12).
- `ai_client.Gateway(url, token)` has these methods: `status() -> dict`, `read_redlines(payload: dict, actor: dict | None) -> dict` and `check_change(payload: dict, actor: dict | None) -> dict`.
  - It sends `X-Service-Token` from `QG_SERVICE_TOKEN`; the gateway token must equal it, as all engines share `ENGINE_SERVICE_TOKEN` in compose. It sends `X-Acting-User` as base64url `{id, name, permissions: []}`.
  - Timeouts: 10 s for status, 700 s for read, 1300 s for check.
  - Non-2xx responses raise `GatewayError(detail)`. A connection failure raises `GatewayError("The AI gateway is not reachable.")`.
- `ai_client.gateway() -> Gateway | None` returns None when the URL is blank. Tests monkeypatch this function.
- `ai_client.status() -> dict` is cached for 30 s (module-level `(expires, value)`). On no URL it returns `{configured: False, ready: False, reason: "AI is not connected to this engine."}`. On `GatewayError` it returns `{configured: True, ready: False, reason: <msg>}`. `ai_client.clear_cache()` exists for tests.
- `rounds.create` accepts `ai_consent_scope` and the legacy `ai_consent: bool` (true → `LOCAL`). The event detail carries `ai_consent_scope`. `detail()` returns `ai_consent_scope` instead of `ai_consent`.
- `GET /api/ai/status` (qg.view) returns `ai_client.status()`.

- [ ] **Step 1: Write failing tests**
  - `test_create_with_scope`: creating with `ai_consent_scope="EXTERNAL"` makes the detail show `"EXTERNAL"`.
  - `test_create_legacy_consent`: `ai_consent=True` gives `"LOCAL"`, and omitting it gives `"NONE"`.
  - `test_bad_scope_422`: `"CLOUD"` gives 422 with the detail starting `"AI consent: "` (via `FIELD_LABELS["ai_consent_scope"] = "AI consent"`).
  - `test_migration_maps_old_consent`:
    1. Downgrade to 0002 on the test DB.
    2. Insert two rounds with `ai_consent` true and false.
    3. Upgrade to head.
    4. Assert the scopes are `LOCAL` and `NONE`.
    Use `alembic.command` with `config.attributes["url"]`, the same way `db.migrate` does.
  - `test_ai_status_not_configured`: with no `QG_AI_GATEWAY_URL`, `GET /api/ai/status` gives `configured False` and the reason `"AI is not connected to this engine."`.
  - Update `qg_fixtures.py:56` and `test_intake.py:28,235`, which use `ai_consent`, to the new field. The existing assertions stay otherwise unchanged.
- [ ] **Step 2: Run** `cd services/quality_gate; python -m pytest -q`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full QG suite. Expected: all pass (68 existing + new).
- [ ] **Step 5: Commit** with `feat(quality-gate): consent scope, AI tables, gateway client`.

### Task 6: Quality Gate AI runs: read redlines, check changes, suggestions

**Files:**
- Create: `services/quality_gate/app/{ai.py, ai_worker.py, sheets.py}`
- Modify:
  - `services/quality_gate/app/rounds.py`: in `scan`, `verify` and `request_approval`, have `detail` add the `ai` block and the check `ai_*` fields, and set `scan_mode` to `RULES_AND_AI` on a finished read.
  - `services/quality_gate/app/main.py`: the routes listed below, `_then_detail` submitting queued runs after commit, and startup recovery.
  - `services/quality_gate/tests/conftest.py`: put the worker in sync mode and add a `fake_gateway` fixture.
- Test: `services/quality_gate/tests/{test_ai_runs.py, test_sheets.py}`

**Interfaces:**
- Consumes: `ai_client` and the tables from Task 5.
- `sheets.sheet_ids(text: str) -> set[str]`:
  - It matches `(?:SHEET|DWG|DRAWING)\s*(?:NO\.?|NUMBER|#)?\s*[:.]?\s*([A-Z]{0,2}-?\d{1,4}[A-Z]?)` and the discipline pattern `\b([ASEML])-?(\d{3})\b`, case-insensitive.
  - Results are normalised to upper case with no hyphen.
- `sheets.page_text(data: bytes, filename: str, page: int) -> str` returns `""` for non-PDFs or bad pages (pypdf).
- `sheets.match_revised(original_text: str, page: int, revised: list[dict]) -> list[dict]`:
  - `revised` items are `{doc, page, text}` covering every page of every current revised doc.
  - It returns at most 2 `{doc, page}`.
  - Order: sheet-ID matches first. If there are none, the same page number in each revised doc (an image counts as page 1 only). Otherwise `[]`.
- `ai.round_ai(conn, rnd: dict) -> dict` returns `{available: bool, provider, model, location, reason, runs: {read: run|None, check: run|None}, suggestions: [..]}`.
  - `available` requires the status to be ready **and** `covers(rnd.ai_consent_scope, location)`. Copy `covers` into `ai.py`; it is 3 lines and avoids a shared package.
  - When the scope blocks it, the reason is `"AI not allowed for this round: the client approved AI on our own machines only."` for LOCAL vs EXTERNAL, and `"AI not allowed for this round: the client did not approve AI."` for NONE.
- `ai.start_read(conn, user, rnd: dict, auto: bool) -> str | None` returns the run id.
  - Auto mode returns None when AI is not available. Manual mode raises `Conflict(reason)`.
  - It stops a RUNNING read run of the round, deletes PENDING suggestions, counts PDF and image pages of the ORIGINAL docs (cap `ai_max_pages()`), inserts the run as RUNNING and writes the event `ai_started` (kind, total).
  - It does not call the gateway job itself.
- `ai.start_check(conn, user, rnd: dict, auto: bool) -> str | None` works the same way. Its total is the count of `redline_verification` checks. It stops a RUNNING check run first.
- `ai.stop(conn, user, rid: str) -> None`:
  - The RUNNING run becomes STOPPED with `finished_at` set, and the event `ai_stopped` is written.
  - Permission by kind: read needs `qg.intake`; check needs `qg.draft` or `qg.lead`.
  - With no running run it raises `Conflict("No AI run is going on for this round.")`.
- `ai.add_suggestion(conn, user, rid, sid) -> None`:
  - It inserts a task with `source="ai"` (same description, evidence, confidence, source_file and page) via the existing task insert path. It then calls `_renumber`, marks the suggestion ADDED with `task_id`, and writes the event `suggestion_added`.
  - It needs `qg.intake`, round status `INTAKE_REVIEW` and suggestion status PENDING; otherwise `Conflict("This suggestion was already decided.")`.
- `ai.dismiss_suggestion(conn, user, rid, sid) -> None`: same rules; the suggestion becomes DISMISSED.
- `ai.close_pending(conn, user, rid) -> int`: it stops a running read run, sets PENDING suggestions to CLOSED and writes the event `suggestions_closed` (count) when the count is above 0.
- `ai.recover(conn) -> int`: RUNNING runs become FAILED with the error `"The engine restarted; run AI again."`.
- `ai.execute(run_id: str) -> None` is the worker body.
  - It loops over steps. Before each step it reloads the run in its own transaction and exits if the run is not RUNNING.
  - It calls the gateway outside any transaction, then writes the step result in a new transaction with the run row locked. If the run is no longer RUNNING, it discards the result.
  - It increments `done`.
  - The end state is DONE with the event `ai_finished`. A read run also sets `scan_mode="RULES_AND_AI"`.
  - A `GatewayError` makes the run FAILED with that message and writes the event `ai_failed`. Rows already written stay.
- Read step, per original page in order:
  - Payload `{module: "quality_gate", job_ref, round_id, consent_scope, file_key, filename, page}`.
  - Insert one PENDING suggestion per item, with `source_file=filename` and `page`.
- Check step, per `redline_verification` check:
  - Find the task and the original doc by `source_file` among the ORIGINAL docs.
  - No such doc, or a page outside 1..pages → `ai_result="SKIPPED"`, `ai_explanation="Not checked: no markup page for this change."`.
  - Otherwise match revised pages. With no match → `ai_result="REVIEW"`, `ai_explanation="Unsure: no matching revised sheet found."`.
  - Otherwise call the gateway and store `ai_result`, `ai_explanation`, `ai_evidence` (newline-joined), `ai_model`, `ai_compared` (`"revised.pdf p.2; revised.pdf p.3"`) and `ai_at`.
  - The check's own `result` is never changed.
- `ai_worker`:
  - `submit(run_id)` puts the id on a queue served by one daemon thread that runs `ai.execute`.
  - `SYNC = False`; when True, `submit` runs `ai.execute` inline (tests).
  - `start()` is idempotent.
- Hooks in `rounds.py`:
  - `scan` and `verify` call `ai.start_*(…, auto=True)`.
  - `request_approval` calls `ai.close_pending`.
  - Each of these, and the new routes, appends started run ids to `conn.info.setdefault("ai_submit", [])`.
  - `main._then_detail` (and `create_round`) reads that list after the `with` block commits and calls `ai_worker.submit`. This guarantees the worker sees committed rows.
- Routes, each returning the round detail:
  - `POST /api/rounds/{rid}/ai/read` (qg.intake, status INTAKE_REVIEW and scanned).
  - `POST /api/rounds/{rid}/ai/check` (`require_any("qg.draft","qg.lead")`, status READY_FOR_LEAD or READY_FOR_QA).
  - `POST /api/rounds/{rid}/ai/stop` (`require_any("qg.intake","qg.draft","qg.lead")`; the kind check lives in `ai.stop`).
  - `POST /api/rounds/{rid}/suggestions/{sid}/add` and `/dismiss` (qg.intake).
- App startup runs `ai.recover`, then `ai_worker.start()`.
- `detail()` adds `"ai": ai.round_ai(conn, rnd)`. `_check_out` adds `ai_result`, `ai_explanation`, `ai_evidence`, `ai_model`, `ai_compared` and `ai_at`. `summary()` and the RDMS export are unchanged.
- Event kinds: `ai_started`, `ai_finished`, `ai_failed`, `ai_stopped`, `suggestion_added`, `suggestion_dismissed`, `suggestions_closed`.

- [ ] **Step 1: Write failing tests.** In conftest, `fake_gateway` monkeypatches `ai_client.gateway` with a fake that has `status()` (configurable location and ready), `read_redlines` (returns a queued `{items}` or raises `GatewayError`), `check_change` (queued) and a record of payloads. It sets `ai_worker.SYNC = True` and clears the status cache. Rounds use the sample PDFs (`original_markup_DEMO.pdf`, `revised_DEMO.pdf`).
  - `test_sheet_ids_*`:
    - `"DWG NO: A-102"` → `{"A102"}`.
    - `"SHEET 3 OF 7"` → `{"3"}`.
    - `"A101 FLOOR PLAN"` → `{"A101"}`.
    - `"R30 density LOT 101"` → `set()`.
  - `test_match_revised`:
    - Sheet-ID match picks the matching page over the same page number.
    - With no IDs it falls back to the same page number.
    - An image revised file matches only page 1.
    - No match gives `[]`.
    - The result never has more than 2 entries.
  - `test_scan_starts_read_when_allowed`: scope LOCAL, local fake, 2 items per page. After scan, `ai.runs.read.status == "DONE"`, the PENDING suggestions number 2 × pages, `scan_mode == "RULES_AND_AI"`, and every payload has `consent_scope == "LOCAL"`.
  - `test_scan_no_read_without_consent`: scope NONE means no run, `available False`, and the reason `"AI not allowed for this round: the client did not approve AI."`.
  - `test_scan_no_read_local_scope_external_provider`: scope LOCAL with an EXTERNAL fake means no run and the reason `"AI not allowed for this round: the client approved AI on our own machines only."`.
  - `test_scan_works_when_gateway_absent`: no fake and no URL. The scan succeeds as today and there is no run.
  - `test_add_and_dismiss`:
    - Add creates a task with `source == "ai"`, and the suggestion becomes ADDED with `task_id`.
    - Dismiss sets DISMISSED.
    - Adding the same suggestion again gives 409.
    - A user without `qg.intake` (via `platform_as`) gets 403.
  - `test_rerun_keeps_decided`: add one, dismiss one, then `POST ai/read`. The decided rows remain, and the old PENDING rows are replaced by the new run's.
  - `test_stop_between_pages`: the fake's first `read_redlines` call runs `ai.stop` in its own transaction before returning. The run ends STOPPED, `done == 0` (the first result is discarded), and no further gateway calls are made.
  - `test_run_fails_cleanly_when_gateway_errors`: page 1 returns items and page 2 raises `GatewayError("The local model took longer than 10 minutes on this page.")`. The run is FAILED with that error, page 1's suggestions remain, and the round status is unchanged.
  - `test_recover_marks_running_failed`: insert a RUNNING run and call `ai.recover`. The run is FAILED with `"The engine restarted; run AI again."`.
  - `test_request_approval_stops_read_and_closes_pending`: with pending suggestions and a RUNNING read run inserted directly, request approval moves the round to AWAITING_CLIENT_APPROVAL, the suggestions become CLOSED, the run is STOPPED, and a `suggestions_closed` event records the count.
  - `test_verify_writes_ai_opinions`:
    1. Drive the round to verify with existing fixtures.
    2. The fake returns `{result:"FAIL", explanation:"Door not moved", evidence:["Original (...)"], ...}`.
    3. Each `redline_verification` check now has `ai_result == "FAIL"`, its `result` is still `"REVIEW"`, `ai_compared` is not empty, and the round is `READY_FOR_LEAD`.
    4. The lead and QA decisions still work as before.
  - `test_check_skips_when_no_markup_page`: a manual task whose `source_file` is not an original doc gives `ai_result == "SKIPPED"` and no gateway call for it.
  - `test_recheck_stops_old_check_run`: insert a RUNNING check run, then `POST ai/check`. The old run is STOPPED and the new run is DONE.
- [ ] **Step 2: Run** `python -m pytest tests/test_sheets.py tests/test_ai_runs.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full QG suite. Expected: all pass, and the existing flow tests are unchanged.
- [ ] **Step 5: Commit** with `feat(quality-gate): AI read-redlines suggestions and change-check opinions`.

### Task 7: Web app: types, proxy, consent form, AI notice, suggestions, opinions, polling

**Files:**
- Create:
  - `apps/web/src/lib/qgAi.ts` (pure helpers).
  - `apps/web/src/components/qualitygate/{AiStatusNotice.tsx, AiSuggestions.tsx, AiOpinion.tsx, useAiPolling.ts}`.
- Delete: `apps/web/src/components/qualitygate/AiNotConnected.tsx`.
- Modify:
  - `apps/web/src/lib/{qgTypes.ts, qgProxy.ts}` and `apps/web/src/app/api/quality-gate/intake/route.ts`.
  - `NewRoundForm.tsx`, `ChangeRegister.tsx`, `ChecksPanel.tsx`, `SignoffPanel.tsx`, `RoundWorkspace.tsx` (header scope and scan-mode label), the request-approval dialog (in `ChangeRegister` or `NextStepPanel`, wherever it lives), and `app/(shell)/quality-gate/page.tsx`.
- Test: `apps/web/tests/unit/{qgAi.test.ts, qgProxy.test.ts (extend), qgSteps.test.ts (fixture field)}`

**Interfaces:**
- Consumes: the detail shape from Task 6 and `GET ai/status` from Task 5.
- `qgTypes.ts`:
  - `ConsentScope = "NONE" | "LOCAL" | "EXTERNAL"`.
  - `AiStatus { configured?: boolean; provider?: string; model?: string; location?: "LOCAL" | "EXTERNAL"; ready: boolean; reason?: string | null; month_spend_usd?: number; cap_usd?: number | null }`.
  - `AiRun { id; kind: "READ_REDLINES" | "CHECK_CHANGES"; status: "RUNNING" | "DONE" | "FAILED" | "STOPPED"; total: number; done: number; provider; model; error: string | null; started_by: string; started_at: string; finished_at: string | null }`.
  - `AiSuggestion { id; source_file; page; description; evidence; location; confidence: number; status: "PENDING" | "ADDED" | "DISMISSED" | "CLOSED"; decided_by: string | null; decided_at: string | null; task_id: string | null }`.
  - `RoundAi { available: boolean; provider; model; location; reason: string | null; runs: { read: AiRun | null; check: AiRun | null }; suggestions: AiSuggestion[] }`.
  - `RoundDetail` replaces `ai_consent` with `ai_consent_scope: ConsentScope` and adds `ai: RoundAi`.
  - The check type gains `ai_result: "PASS" | "FAIL" | "REVIEW" | "SKIPPED" | null`, `ai_explanation`, `ai_evidence`, `ai_model`, `ai_compared` and `ai_at`.
- `qgAi.ts`:
  - `aiNotice(status: AiStatus | null) -> { tone: "off" | "local" | "claude"; title: string; body: string }`. These are the three spec states:
    - Not connected: title `"AI assist: not connected"`, body = the reason.
    - Local: title `"AI assist: local model on this machine"`, body `"Free; slower (about 1–3 minutes a page). Drawings never leave this machine."`.
    - Claude: title `"AI assist: Claude (<model>)"`, body `"$<spend> of $<cap> used this month."`.
  - `scopeLabel(scope) -> string`: NONE → `"No AI"`, LOCAL → `"AI on our machines only"`, EXTERNAL → `"AI on our machines or Claude"`.
  - `opinionLabel(r) -> string`: PASS → `"AI opinion: looks done"`, FAIL → `"AI opinion: looks missed"`, REVIEW → `"AI opinion: unsure"`, SKIPPED → `"AI opinion: not checked"`.
  - `runProgress(run: AiRun) -> string`: for example `"AI reading page 3 of 12"` or `"AI checking change 2 of 5"`. Use `done + 1` while RUNNING, capped at `total`.
  - `anyRunning(ai: RoundAi | undefined) -> boolean`.
- `qgProxy.ts` new rules:
  - `GET ai/status` with qg.view.
  - `POST ${R}/ai/read` with qg.intake.
  - `POST ${R}/ai/(check|stop)` with qg.view; the engine enforces the fine permissions.
  - `POST ${R}/suggestions/${ID}/(add|dismiss)` with qg.intake.
- Intake route: sends `ai_consent_scope` from form field `ai_consent_scope`, accepting only the three values (anything else → `"NONE"`).
- `NewRoundForm`:
  - Two checkboxes with the spec's exact labels.
  - Ticking "outside provider" also ticks "own machines", and unticking "own machines" unticks both.
  - It shows `AiStatusNotice` from a server-fetched `ai/status`; if the fetch fails, it falls back to the not-connected state.
- `AiSuggestions` sits at the top of `ChangeRegister`, shown when `round.ai.suggestions.length` is above 0 or a read run exists.
  - Progress line with a Stop button.
  - One row per PENDING suggestion: page, file, description, evidence, a confidence chip (`High` ≥ 0.8, `Medium` ≥ 0.5, `Low` otherwise), and Add / Dismiss buttons via `useRoundAction`.
  - Decided suggestions collapse into a count line, e.g. `"2 added, 1 dismissed"`.
  - `"Read again with AI"` shows when `ai.available`, the status is INTAKE_REVIEW, and no run is RUNNING.
  - A FAILED run shows its error and `"Read again with AI"`.
  - Tasks with `source === "ai"` show the chip `"From AI"`.
- `AiOpinion` sits under each `redline_verification` check in `ChecksPanel` and `SignoffPanel`. It shows the label, explanation, evidence lines and `"Compared: <ai_compared>"`, or the progress while a check run is RUNNING. The check's own result chip and the QA evidence box stay unchanged. It renders nothing when there is no `ai_result` and no run.
- Request-approval dialog: when `pending > 0` or a read run is RUNNING, it adds the warning `"<n> AI suggestions are still undecided. Sending now closes them."`.
- `useAiPolling(id, active, onRound)`: while `active`, it fetches `GET /api/quality-gate/rounds/<id>` every 5000 ms and calls `onRound`. It clears the timer when inactive or unmounted.
- `RoundWorkspace` header facts:
  - `AI consent: scopeLabel(...)`.
  - `Checks:` → `"Rule-based"` for RULES_ONLY and `"Rules + AI suggestions (decided by people)"` for RULES_AND_AI.
  - The home page (`quality-gate/page.tsx`) uses `AiStatusNotice` with the server-fetched status.

- [ ] **Step 1: Write failing unit tests**
  - `qgAi.test.ts`:
    - `aiNotice(null)` gives tone off.
    - `aiNotice({ready:false, reason:"The local model is not downloaded yet."})` gives that body.
    - The local ready state gives tone local.
    - Claude with spend 1.234 and cap 20 gives the body `"$1.23 of $20.00 used this month."`.
    - Each `opinionLabel` value.
    - `runProgress({status:"RUNNING", kind:"READ_REDLINES", done:2, total:12})` gives `"AI reading page 3 of 12"`.
    - `anyRunning` is true or false as expected.
  - `qgProxy.test.ts`:
    - The new rules match, and `suggestions/<id>/add` needs qg.intake.
    - `ai/stop` with GET has no rule.
  - Update the `qgSteps.test.ts:11` fixture to `ai_consent_scope: "NONE"` and add `ai`.
- [ ] **Step 2: Run** `cd apps/web; npm test -- qgAi qgProxy qgSteps`. Expected: FAIL.
- [ ] **Step 3: Implement** the helpers and components. Follow the existing component styling: CSS variables, `Chip`, `ActionDialog` and `suppressHydrationWarning` on time text.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck` and `npm run lint`. Expected: all clean.
- [ ] **Step 5: Commit** with `feat(web): Quality Gate AI suggestions, opinions, consent scope`.

### Task 8: Docker, env, docs, smoke script, full verification

**Files:**
- Modify: `docker-compose.yml`, `.env.example`, `CLAUDE.md`, `services/quality_gate/README.md`
- Create: `services/ai_gateway/scripts/smoke_read.py`

**Interfaces:**
- Compose service `ai_gateway`:
  - Build `./services/ai_gateway`.
  - Env: `AI_HOST=0.0.0.0`, `AI_PORT=8780`, `AI_SERVICE_TOKEN=${ENGINE_SERVICE_TOKEN}`, `AI_DATABASE_URL` (db `rcn`), `AI_FILE_STORE=/data/files`, `AI_PROVIDER=${AI_PROVIDER:-off}`, `AI_LOCAL_URL=http://ollama:11434`, `AI_LOCAL_MODEL=${AI_LOCAL_MODEL:-qwen3-vl:4b-instruct}`, `AI_CLAUDE_MODEL=${AI_CLAUDE_MODEL:-claude-haiku-5-5}`, `AI_CLAUDE_VIA=${AI_CLAUDE_VIA:-api}`, `ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY:-}`, `AI_MONTHLY_CAP_USD=${AI_MONTHLY_CAP_USD:-20}`.
  - Mount `files:/data/files:ro`. Depends on `db` being healthy. No ports.
- `quality_gate` gets `QG_AI_GATEWAY_URL: http://ai_gateway:8780` and `depends_on ai_gateway`.
- Compose service `ollama`:
  - `profiles: ["ai-local"]`, `image: ollama/ollama`.
  - Volume `ollama-models:/root/.ollama`, `ports: ["127.0.0.1:11434:11434"]`.
- Root `.env.example`: commented `AI_PROVIDER=off` with a line on each value. Add `# ANTHROPIC_API_KEY=` with the note "set only after Bill/IT approve the data policy; never commit". Add `AI_TEST_DATABASE_URL` in `services/ai_gateway/.env.example`.
- `smoke_read.py [pdf]`:
  - Default PDF: `services/quality_gate/samples/original_markup_DEMO.pdf`.
  - It builds `OllamaProvider` from `config.settings()` (needs `AI_LOCAL_URL`). For each page it renders, runs `prompts.read_prompt` with `READ_SCHEMA`, cleans the output and prints the items and seconds per page.
  - It does not use the DB or the file store. It ends with `Expected 3 redlines; found N`.
- CLAUDE.md:
  - Add the ai_gateway Commands line (`cd services/ai_gateway; python run.py`, port 8780; tests need `AI_TEST_DATABASE_URL`; local model `docker compose --profile ai-local up -d` + pull).
  - Add an Architecture entry for `services/ai_gateway/` (providers, consent scope, call log, cap).
  - Replace the QG sentence "No LLM calls (scan mode always `RULES_ONLY`)" with "AI through the gateway only (`QG_AI_GATEWAY_URL`): suggestions and opinions, decided by people; scan mode `RULES_ONLY` or `RULES_AND_AI`".
  - Add the `ai_gateway` service to the docker-compose line.

- [ ] **Step 1: Edit** compose, the env examples, CLAUDE.md and the README.
- [ ] **Step 2: Verify the engines and gateway (PowerShell).**
  - `cd services/ai_gateway; python -m pytest -q`
  - `cd services/quality_gate; python -m pytest -q`
  - `cd services/designguard; python -m pytest -q`
  - Expected: all green.
- [ ] **Step 3: Verify the web app.** In `cd apps/web`, run `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` and `npx playwright test`. Expected: all green, and e2e is unchanged with AI off.
- [ ] **Step 4: Verify the stack.**
  1. Run `docker compose up -d --build`. Expected: `ai_gateway` is Up, and `GET /api/quality-gate/ai/status` through the web returns `ready:false` with reason "AI is switched off on the gateway."
  2. Run `docker compose --profile ai-local up -d`, then `docker compose --profile ai-local exec ollama ollama pull qwen3-vl:4b-instruct`. This is a free download of about 3.3 GB.
  3. Set `AI_PROVIDER=local` in `.env` and restart `ai_gateway`. The status is then ready.
  4. Run `python scripts/smoke_read.py` against `127.0.0.1:11434` and record the pages found and the time.
- [ ] **Step 5: Commit** with `feat(ai-gateway): compose services, docs, smoke script`. Then update the Roadmap doc: mark the QG platform row as merged on 2026-12-12, and add the AI gateway status.
