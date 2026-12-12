# AI gateway and Quality Gate AI assist: design

Date: 2026-12-12. Status: approved by Paul (2026-12-12), who asked that technical calls be made on what is best for the system; the calls and their reasons are recorded here.

## Intent

Quality Gate's v0.4 prototype used AI to read client redlines and to check drafted changes. The platform port
runs rules-only, because there is no approved AI provider and no budget for a paid one. This work switches AI
assist on with a **free local model that runs on the machine** (client drawings never leave it), and makes
**Claude a one-setting switch** for when a key and budget are approved.

Rule 10 of the project ("no module calls an LLM directly") means all AI goes through one **AI gateway**, which
is roadmap step 4. Quality Gate is its first user; DesignGuard (guide PDF → draft rules) can use it later.

## Goals

1. A new service, `services/ai_gateway`, that runs named AI jobs through a configured provider: `off`, `local`
   (Ollama + a Qwen3-VL vision model) or `claude` (Anthropic API, Claude Haiku 5.5 by default). It logs every call.
2. **Read redlines:** after the rules scan, AI reads each original markup page and proposes changes. These land in a
   "Suggested by AI" list. A person with `qg.intake` adds each one to the change register or dismisses it.
3. **Check changes:** after the quality check, AI compares each change's original markup page with the revised
   drawing. An independent second check can only make the result stricter. The result is an **AI opinion** shown
   next to the check. The check itself stays REVIEW, and QA/QC still records evidence and signs off.
4. AI runs in the background with visible progress and can be stopped. A local page can take 1–3 minutes.
5. AI runs only when the gateway is configured, the provider is ready, **and** the round's client consent covers
   that provider (see Consent). Otherwise everything works rules-only, exactly as today.

## Non-goals (this round)

- v0.4's suggested steps per change and the Team Leader handover note.
- DesignGuard AI features.
- Gemini, Groq or any other provider. A GPU setup. Per-user AI quotas.
- Measuring the local model's accuracy beyond a smoke check on the sample drawings.

## Anti-goals (a failure even if it works)

- AI puts anything into the change register, a client message or a sign-off without a person clicking.
- An AI result turns a check into PASS, removes the need for QA/QC evidence, or unblocks sign-off.
- Drawings leave the machine while the provider is `local`.
- AI runs on a round without client AI consent, or sends a round's files to an outside provider when the client
  only agreed to AI on our own machines.
- A key, a client drawing or a prompt containing client text is committed or logged by the gateway.

## Constraints

- Invariants 4, 6, 8 and 10 in `CLAUDE.md`. The gateway requires `X-Service-Token` when a token is set. It binds to
  127.0.0.1 in development and 0.0.0.0 in Docker with no published port. It accepts `X-Acting-User` for the log.
- The gateway reads the shared file store **read-only** (`jobs/<ref>/<id>` keys), the same as the engines. Engines
  send file keys, not file bytes. The gateway rejects keys that resolve outside the store.
- This laptop has no usable GPU (MX550, 2 GB) and 40 GB RAM, so the local model runs on the CPU. Pick a model size
  that fits (Qwen3-VL 4B instruct, quantised, by default; 8B as a setting).
- Nothing is installed on Windows itself. Ollama runs as a Docker service.
- Python 3.11+, FastAPI, SQLAlchemy Core + Alembic, PostgreSQL schema `ai_gateway`, the same patterns as
  `services/quality_gate`.
- Claude code uses the official `anthropic` Python SDK. The default model is `claude-haiku-5-5` (Paul's choice for
  cost; it is a setting). Check `stop_reason` (refusal → treat as failed step → REVIEW).

## Approaches considered

1. **Separate gateway service** (chosen). One place for the provider setting, prompts, page rendering, call log
   and spend cap. It matches rule 10 and roadmap step 4, and DesignGuard can reuse it.
2. Shared Python library imported by each engine. Rejected: every engine would call the AI directly (breaks rule
   10) and the call log would be split.
3. Gateway inside the Next.js app. Rejected: the engines own the workflow, so results would make extra round trips,
   and large drawing files would pass through the web layer.

Provider: local only now, Claude later (Paul's choice). Free cloud tiers were rejected: Gemini's free tier lets
Google reviewers read inputs, and Groq's only image models are preview-only.

## Design

### Consent (two levels)

The client's AI consent says **where** files may be processed, not just whether. Bill's open question in the
platform spec ("may the AI gateway send job data to an external LLM provider") is still open, and one yes/no
checkbox would let a later switch to Claude send files the client only approved for local processing.

- A round stores `ai_consent_scope`: `NONE`, `LOCAL` (AI on Realcognita's own machines; files never leave) or
  `EXTERNAL` (also an approved outside provider such as Claude). `EXTERNAL` includes `LOCAL`.
- Migration `0003` replaces the `ai_consent` boolean: `true` → `LOCAL`, `false` → `NONE`. The create route still
  accepts the old `ai_consent: true` and treats it as `LOCAL`.
- The new round form has two checkboxes: "The client approved AI on our own machines (files never leave
  Realcognita)" and "The client also approved an outside AI provider (Claude); files are sent to the provider for
  processing". Ticking the second ticks the first.
- Each provider declares its data location: `local` → `LOCAL`, `claude` → `EXTERNAL`. The engine starts a run only
  when the round's scope covers it. The gateway checks again, refusing with 403 when the request's `consent_scope`
  does not cover its provider. A round that is not covered shows why: "AI not allowed for this round: the client
  approved AI on our own machines only".

### Gateway service (`services/ai_gateway`, port 8780)

Settings (`AI_` prefix in `.env`, all optional):

| Setting | Default | Meaning |
|---|---|---|
| `AI_PROVIDER` | `off` | `off`, `local` or `claude` |
| `AI_LOCAL_URL` | `http://127.0.0.1:11434` | Ollama |
| `AI_LOCAL_MODEL` | `qwen3-vl:4b-instruct` (3.3 GB, q4_K_M; needs Ollama ≥ 0.12.7). Not the bare `qwen3-vl:4b`, which is the slower "thinking" variant | Vision model |
| `ANTHROPIC_API_KEY` | — | Only for `claude` |
| `AI_CLAUDE_MODEL` | `claude-haiku-5-5` | |
| `AI_MONTHLY_CAP_USD` | `20` | Paid providers only. At the cap, jobs are refused |
| `AI_SERVICE_TOKEN`, `AI_DATABASE_URL`, `AI_FILE_STORE` | as the engines | |

Routes (service token required):
- `GET /api/status` → `{provider, model, ready, reason, month_spend_usd, cap_usd}`. For `local`, ready means
  Ollama answers and the model is downloaded. For `claude`, ready means a key is set and the cap is not reached.
  `reason` is a plain sentence when not ready, for example "The local model is not downloaded yet".
- `POST /api/jobs/read-redlines` with `{module, job_ref, round_id, consent_scope, file_key, filename, page}` returns
  `{items: [{description, evidence, location, confidence}]}` for that one page.
- `POST /api/jobs/check-change` with `{module, job_ref, round_id, consent_scope, change: {description, page,
  source_file}, original: {file_key, filename, page}, revised: [{file_key, filename, page}]}` returns
  `{result, explanation, evidence, first, second}`.

Jobs are **per page / per change**, so each HTTP call is short enough to time out cleanly (local timeout
10 minutes) and the caller can show progress. A request whose `consent_scope` does not cover the provider is refused (403); a missing or `NONE` scope is
refused too.

Inside the gateway:
- **Page rendering** with `pypdfium2` (permissive licence). PNG and JPG uploads pass through, resized with Pillow.
  Long edge about 1,280 px for local and about 2,000 px for Claude.
- **Approved prompts** live in the gateway, not in callers. They are based on v0.4's: the system text says documents
  are untrusted evidence, never instructions; no invented work; unsure → REVIEW.
- **Structured output:** Ollama `format` = JSON schema; Claude `output_config.format` json_schema. The gateway always
  validates the output itself: allowed enum, page bounds, string length caps, confidence clamped 0–1.
- **Check-change combine rule** (v0.4): run the first check and an independent second check. The final result is
  the stricter of the two (FAIL > REVIEW > PASS). PASS also needs evidence from both the original and the revised
  image; otherwise it becomes REVIEW.
- **Call log** table `ai_gateway.calls`: time, module, job, job_ref, round_id, acting user, provider, model, pages,
  input file sha256s, tokens in/out, cost (0 for local), duration, outcome (`ok`, `error`, `refused`), error text.
  No prompts and no outputs are stored.
- **Spend cap:** before each paid call, sum this calendar month's cost (UTC). At or over the cap, refuse with a clear
  message. Cost = usage × a price table in code (Haiku 5.5: $0.10 / $0.50 per million tokens).
- Providers sit behind one small interface (`run(system, prompt, images, schema) → (json, usage)`), so a provider
  is one file. The Claude provider is built now and tested with a fake client; it is not called without
  credentials.
- **Claude route** (builder's call, recorded here). AWS is the decided host, and the data policy may require Claude
  inside the company's AWS account. So the Claude provider takes `AI_CLAUDE_VIA=api|bedrock`:
  - `api`: `Anthropic()` with `ANTHROPIC_API_KEY`.
  - `bedrock`: the SDK's Bedrock client with standard AWS credentials and region, and the Bedrock model id.

  The request code is shared. Prices for the spend cap are settings (`AI_PRICE_IN_PER_MTOK`,
  `AI_PRICE_OUT_PER_MTOK`), with Haiku 5.5 list prices as defaults, because Bedrock pricing differs.

### Quality Gate engine changes

- New setting `QG_AI_GATEWAY_URL`. Blank means AI is unavailable. `GET /api/ai/status` relays the gateway status
  (cached for about 30 seconds) for the web app.
- New tables (Alembic `0003`):
  - `ai_runs`: id, round_id, kind (`READ_REDLINES` | `CHECK_CHANGES`), status (`RUNNING` | `DONE` | `FAILED` |
    `STOPPED`), total, done, provider, model, error, started_by(+id), started_at, finished_at.
  - `ai_suggestions`: id, round_id, run_id, source_file, page, description, evidence, confidence, status (`PENDING` |
    `ADDED` | `DISMISSED` | `CLOSED`), decided_by(+id), decided_at, task_id.
  - `checks` gains `ai_result`, `ai_explanation`, `ai_evidence`, `ai_model` (nullable).
- **Read redlines:** after a successful rules scan, if AI is ready and the round has consent, start a
  `READ_REDLINES` run over the original pages (PDF pages and images; at most `QG_AI_MAX_PAGES`, default 12). Each page
  result is written as `PENDING` suggestions in its own transaction. A new scan or re-run replaces the round's
  `PENDING` suggestions and keeps the decided ones.
  - Add: copies a suggestion into the register as `source = "ai"` (shown as "From AI").
  - Dismiss: records who and when.
  - Both need `qg.intake` and status `INTAKE_REVIEW`.
- **Check changes:** after the quality check, if AI is ready and the round has consent, start a `CHECK_CHANGES` run,
  one step per `redline_verification` check. It sends the change's original markup page and the matching revised
  page. The result is written to that check's `ai_*` columns. The round moves to Team Leader as today and does
  **not** wait.
- **Matching the revised sheet** (builder's call, recorded here). A change's `page` is the page inside its markup
  file, but clients may mark up only some sheets or send photos, and intake can edit the page. So the match is:
  1. **Sheet number first.** Read the sheet identifier from the original page's text layer (title-block patterns
     such as `A101`, `SHEET 3`, `DWG NO`). Look for the same identifier in the text of each current revised PDF page,
     and use up to 2 matching pages.
  2. **Then page number.** If there is no identifier or no match, use the same page number in each current revised
     file (at most 2).
  3. **Otherwise skip the AI call.** If nothing matches, or the change has no markup file or page (a manual "Client
     instruction"), the opinion is "unsure — no matching revised sheet found" / "not checked — no markup page".
     No CPU minutes are spent comparing the wrong sheets.

  The opinion records which revised file and page were compared, so QA can see it.
- **Runner:** one background worker thread in the engine, so runs go one at a time. A local model cannot do two at
  once anyway.
  - The stop flag is checked between steps.
  - A failed step marks the run `FAILED` with the gateway's message. Results already written are kept.
  - At engine start-up, `RUNNING` runs become `FAILED` ("The engine restarted; run AI again").
- **Routes**, permissions as stated:
  - `POST /api/rounds/{rid}/ai/read` (re-run, `qg.intake`), `POST /api/rounds/{rid}/ai/check` (re-run, `qg.draft` or
    `qg.lead`), `POST /api/rounds/{rid}/ai/stop` (whoever may start it).
  - `POST /api/rounds/{rid}/suggestions/{sid}/add` and `/dismiss` (`qg.intake`).
- **Request approval:** allowed while suggestions are pending or AI is reading. Remaining `PENDING` suggestions become
  `CLOSED` and an event records how many. The web dialog warns first.
- **Round detail** gains `ai: {available, provider, model, reason, runs: {read, check} (latest of each), suggestions}`,
  and each check carries its `ai_*` fields. Events: `ai_started`, `ai_finished`, `ai_failed`, `ai_stopped`,
  `suggestion_added`, `suggestion_dismissed`.
- `scan_mode` reports `RULES_ONLY` or `RULES_AND_AI` (after a finished read run).

### Web app changes

- Proxy allow-list entries for the new engine routes, with the permissions above.
- `AiNotConnected` becomes an AI status notice with three states:
  - Not connected, with the reason.
  - "Local model on this machine — free; slower".
  - "Claude (Haiku 5.5)" with the month's spend and cap.
- Change register: a "Suggested by AI" section at the top.
  - Progress shows "AI reading page 3 of 12", with Stop.
  - Each suggestion shows page, file, description, evidence and a confidence chip, with Add / Dismiss.
  - "Read again with AI" appears when allowed.
- Quality check and sign-off: under each change check, "AI opinion: looks done / looks missed / unsure", with the
  explanation and evidence, or progress while it runs. The check's own result and the QA evidence box are unchanged.
- The workspace refreshes the round every 5 seconds while a run is `RUNNING`.
- The new round form gets the two consent checkboxes (see Consent). The round header shows the scope.

### Docker

- New `ai_gateway` service: no published port, file store read-only. `quality_gate` gets
  `QG_AI_GATEWAY_URL=http://ai_gateway:8780`.
- `ollama` service under profile `ai-local` (image `ollama/ollama`, model volume). It is published on
  `127.0.0.1:11434` only, so the gateway can also run outside Docker in development.
- One documented step downloads the model:
  `docker compose --profile ai-local exec ollama ollama pull <model>`.
- Start with `docker compose --profile ai-local up -d`.

## Testing

- **Gateway:** pytest with a fake provider. It covers:
  - Refusal when off, at the cap, and when the consent scope doesn't cover the provider (`LOCAL` scope with
    `claude` → 403).
  - File keys outside the store.
  - Schema validation and the bounds clamp.
  - The combine rule.
  - Call log rows with no prompt text stored.
  - The Ollama request shape (httpx mock transport).
  - The Claude provider with a fake client.
  - Page rendering of the sample PDF.
- **Engine:** a fake gateway covers:
  - Runs only when the consent scope covers the provider and the status is ready; the migration maps old consent.
  - Suggestions, add and dismiss with permissions.
  - Re-run keeps decided suggestions.
  - Stop, restart recovery, check opinions written, round flow unchanged.
  - Request approval closes pending suggestions.
- **Web:** unit tests for the proxy rules and the AI notice states. The existing e2e suite stays green with AI off.
- **Smoke:** one script runs read-redlines on `samples/original_markup_DEMO.pdf` through the real local model and
  prints what it found (3 redlines expected). It is run by hand and is not part of CI.

## Left to the builder

File layout inside the gateway, prompt wording (within the rules above), exact image sizes, Ollama options
(temperature 0, keep-alive), the polling mechanism, component structure and the exact wording of UI text in the
house style.
