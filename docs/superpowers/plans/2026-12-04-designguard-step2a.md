# DesignGuard on the Platform — Step 2a (data plumbing) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** DesignGuard keeps its data in PostgreSQL (`designguard` schema) keyed by RDMS job ref, drawings are uploaded through RDMS Modules into a shared file store, and every DesignGuard decision is made by the signed-in user under their permissions.

**Architecture:** The engine's project document (today a `project.json` per folder) moves unchanged into a JSONB column, behind the existing `storage.py` interface, so `engine.py`, `reporting.py` and `annotate.py` do not change. One DesignGuard project per job. The web app writes drawing bytes to a file store (`jobs/{job_ref}/{file_id}`, local folder now, S3 in step 5), records `core.files`, then asks the engine to read the file by key. The engine checks the acting user's permissions on every `/api/*` route in platform mode. A minimal DesignGuard panel on the job page proves the flow end to end; the full screens are step 2b.

**Tech Stack:** Python 3.11+, FastAPI, SQLAlchemy 2 (Core), Alembic, psycopg 3; Next.js 14, Prisma 7, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-03-rcn-platform-design.md` (§5.2–5.5, §6 item 2). Step 2b (DesignGuard screens rebuilt in the shell) is a separate plan.

## Global Constraints

- Product name in all copy: **RDMS Modules**.
- Never output "compliant". Best outcome text: "No breaches found against the configured rules" (the engine already produces it — do not reword).
- FAIL only when `rule.validated` is true and evidence is consistent; missing or conflicting evidence → VERIFY (engine logic unchanged by this plan).
- Validation needs a named human reviewer: in platform mode that is the signed-in user; AI never approves rules.
- Module schema `designguard`, owned by the engine (SQLAlchemy + Alembic, `version_table_schema="designguard"`). Engines do not join across schemas; the web layer passes the job details they need. Every module record carries `job_ref` (directly or through its project).
- File keys: `jobs/{job_ref}/{file_id}` with a row in `core.files`. Drawings: PDF or DXF only, max 50 MB.
- Job ref format (same as `apps/web/src/lib/jobRef.ts`): `^[A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?$`.
- Browsers never call engines. Engines require `X-Service-Token` when `DG_SERVICE_TOKEN` is set. Access checks read permissions, never role names.
- Servers bind 127.0.0.1 (in Docker the engine binds 0.0.0.0 with no published port). Sample/sanitised data only; seed data labelled "(training)". No secrets in the repo.
- Test databases: only names ending `_test` or `_e2e` may be emptied. Never `prisma migrate reset`.
- New Python dependencies allowed: `sqlalchemy>=2.0`, `alembic>=1.13`, `psycopg[binary]>=3.2`. No others.
- `python -m pytest -q` (engine), `npm test`, `npm run test:db`, `npm run test:e2e`, typecheck, lint and build stay green.

## Review Focus

1. Engine cannot read a drawing the web already stored (corrupt PDF → 422), or the engine is unreachable mid-upload → the user sees the reason, and neither a `core.files` row nor stored bytes are left behind. (Task 5 tests `upload cleans up when engine rejects` / `…when engine unreachable`)
2. Two first uploads for the same job at the same moment → exactly one DesignGuard project for that job. (Task 3 `test_second_project_for_job_is_409`; Task 5 `ensureJobProject retries GET after 409`)
3. A caller with a valid service token but without the permission (drafter publishing a guide, estimator uploading) → engine answers 403; the web refuses with 403 before calling. (Task 4 `test_permission_matrix`; Task 5 route 403 tests)
4. A key or job ref crafted for traversal (`jobs/../../x`, `jobs/A1-0001-26/../../x`, lowercase ref, absolute path) → rejected; nothing outside the file store is read or written. (Task 3 `test_filestore_rejects_bad_keys`; Task 5 `jobFileKey rejects bad refs`)
5. Platform-mode request carrying a typed `by` / `signed_off_by` of someone else → the recorded reviewer is the acting user, never the typed name. (Task 4 `test_typed_reviewer_ignored_in_platform_mode`)

## Calls made in this plan (for Paul to check)

- Project document stored as JSONB, not normalised tables: engine logic stays untouched; normalising can follow if reporting needs it.
- One DesignGuard project per job (unique `job_ref`). Revisions are separate jobs, so each revision gets its own assessment.
- The old standalone UI (`python run.py` with no token) keeps working until 2b, now on PostgreSQL. Typed reviewer names are accepted **only** in standalone mode; in platform mode the signed-in user is the reviewer. Standalone mode is removed in 2b.
- Guides, published rules and the R-Codes verification stay file-based in 2a (they get the acting-user reviewer now); their storage moves with their screens in 2b.
- New permission `designguard.action.signoff` (reviewer role only) for closing tracked actions.
- The engine applies its Alembic migrations on start (`run.py`), so Docker, dev and e2e need no extra step.

---

### Task 1: Engine database foundation

**Files:**
- Modify: `services/designguard/requirements.txt` (add the three allowed deps)
- Create: `services/designguard/app/db.py`
- Create: `services/designguard/alembic.ini`, `services/designguard/alembic/env.py`, `services/designguard/alembic/versions/0001_designguard_schema.py`
- Modify: `services/designguard/run.py` (call `db.migrate()` before serving)
- Modify: `services/designguard/tests/conftest.py`
- Modify: `services/designguard/.env.example`, `services/designguard/README.md`
- Test: `services/designguard/tests/test_db.py`

**Interfaces:**
- Produces (`app/db.py`):
  - `normalise_url(url: str) -> str` — `postgresql://…` / `postgres://…` → `postgresql+psycopg://…`; already-`+psycopg` unchanged.
  - `get_engine() -> sqlalchemy.Engine` — cached; from `DG_DATABASE_URL`; `RuntimeError("DG_DATABASE_URL is required")` if unset. Importing `app.main` must not connect.
  - `migrate(url: str | None = None) -> None` — Alembic `upgrade head` (defaults to `DG_DATABASE_URL`).
  - `assert_test_database(url: str) -> None` — `RuntimeError` unless the database name ends `_test` or `_e2e`.
  - `truncate_all() -> None` — `TRUNCATE` the three tables `RESTART IDENTITY CASCADE`.
  - `metadata` and Core tables, schema `designguard`:
    - `projects(id text pk, job_ref text null unique, created_at timestamptz, updated_at timestamptz, doc jsonb not null)`
    - `file_texts(project_id text fk→projects.id on delete cascade, file_id text, page_text jsonb not null, pk(project_id, file_id))`
    - `activity(id bigserial pk, ts timestamptz not null, actor_id text null, actor_name text not null, kind text not null, text text not null, project_id text null, project text null, job_ref text null, extra jsonb not null default '{}')`, index on `ts desc`.
- Test env: `DG_TEST_DATABASE_URL` (read from the environment or `services/designguard/.env` with `dotenv_values`, without loading the rest of that file). Missing → `pytest.exit("Set DG_TEST_DATABASE_URL (see README): engine tests need the compose db", 2)`.

- [ ] **Step 1: Write the failing tests** in `tests/test_db.py`:

```python
def test_normalise_url():
    assert normalise_url("postgresql://u:p@h:5433/rcn_test") == "postgresql+psycopg://u:p@h:5433/rcn_test"
    assert normalise_url("postgres://u:p@h/x") == "postgresql+psycopg://u:p@h/x"
    assert normalise_url("postgresql+psycopg://u@h/x") == "postgresql+psycopg://u@h/x"

def test_guard_refuses_non_test_database():
    for bad in ("postgresql://u@h/rcn", "postgresql://u@h/rcn_test_old", "postgresql://u@h/prod"):
        with pytest.raises(RuntimeError):
            assert_test_database(bad)
    assert_test_database("postgresql://u@h/rcn_test")
    assert_test_database("postgresql://u@h/rcn_e2e")

def test_migration_creates_designguard_tables():
    names = set(sqlalchemy.inspect(get_engine()).get_table_names(schema="designguard"))
    assert {"projects", "file_texts", "activity", "alembic_version"} <= names
```

- [ ] **Step 2: Run** `cd services/designguard; python -m pytest tests/test_db.py -q` — Expected: FAIL (`app.db` missing).

- [ ] **Step 3: Implement** `app/db.py`, the Alembic setup (`script_location = alembic`, `env.py` takes the URL from `db.normalise_url(os.environ["DG_DATABASE_URL"])` or the `-x url=` / config attribute, `version_table_schema="designguard"`, `include_schemas=True`) and migration `0001` (`CREATE SCHEMA IF NOT EXISTS designguard` + the three tables).

- [ ] **Step 4: Update `tests/conftest.py`**: set `DG_DATABASE_URL` to the test URL; set `DG_FILE_STORE` to a temp dir; session-scoped autouse fixture runs `assert_test_database` then `migrate()`; function-scoped autouse fixture calls `truncate_all()` before each test. Keep the existing env defaults.

- [ ] **Step 5: `run.py`** calls `db.migrate()` after loading `.env` and before `uvicorn.run`. **`.env.example`** gains `DG_DATABASE_URL=postgresql://rcn:change-me@127.0.0.1:5433/rcn` and `DG_TEST_DATABASE_URL=postgresql://rcn:change-me@127.0.0.1:5433/rcn_test`. **README**: engine needs `docker compose up -d db` first, for running and for tests.

- [ ] **Step 6: Run** `python -m pytest -q` — Expected: all pass (84 + 3 new, 2 skipped).

- [ ] **Step 7: Commit** `feat(designguard): PostgreSQL schema with Alembic and test database guard`

---

### Task 2: Projects and activity in PostgreSQL

**Files:**
- Modify: `services/designguard/app/storage.py` (rewrite over `db`)
- Modify: `services/designguard/app/activity.py` (rewrite over `db`)
- Modify: `services/designguard/app/main.py` (`_ingest`, `upload`, `delete_file`, `annotated`, `original`, `demo`: stop using `storage.pdir`; page text via `storage.save_text`/`delete_text`)
- Create: `services/designguard/app/filestore.py`
- Modify: `services/designguard/tests/test_activity.py`
- Test: `services/designguard/tests/test_storage.py`

**Interfaces:**
- Consumes: `db.get_engine()`, tables from Task 1.
- Produces (`app/storage.py`, same names as today minus `pdir`):
  - `create(data: dict) -> dict` (id format unchanged: `YYYYmmddHHMMSS-xxxxxx`; doc gets `files: [], manual: {}, results: None`; `job_ref` column = `data.get("job_ref")`)
  - `save(p: dict) -> None`, `load(pid: str) -> dict` (`KeyError` if missing or id fails `^[A-Za-z0-9_-]{6,64}$`), `list_all() -> list[dict]` (same summary keys as today plus `job_ref`, newest first), `delete(pid: str) -> None`
  - `find_by_job(job_ref: str) -> dict | None`
  - `texts(p: dict) -> dict[str, list]` (file name → page text), `save_text(pid: str, fid: str, page_text: list) -> None`, `delete_text(pid: str, fid: str) -> None`
  - `class DuplicateJob(Exception)` — raised by `create` when `job_ref` already has a project.
- Produces (`app/activity.py`):
  - `record(kind: str, text: str, project: dict | None = None, actor: dict | None = None, **extra) -> dict` — `actor` is `{"id", "name"}`; default name `"Local session"`, id `None`. Returned/listed entry keys: `ts, actor, actor_id, kind, text, project_id, project, job_ref` + extras (extras stored in `extra`, flattened on read).
  - `recent(limit: int = 100) -> list[dict]` newest first.
- Produces (`app/filestore.py`):
  - `root() -> Path` — `DG_FILE_STORE`, default `<repo root>/data/files` (`BASE_DIR.parent.parent / "data" / "files"`).
  - `job_key(job_ref: str, file_id: str) -> str` → `jobs/{job_ref}/{file_id}`; `standalone_key(pid: str, fid: str) -> str` → `standalone/{pid}/{fid}`.
  - `path_for(key: str) -> Path` — `ValueError` unless the key fully matches `^jobs/[A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?/[0-9a-f-]{8,36}$` or `^standalone/[A-Za-z0-9_-]{6,64}/[0-9a-f]{8}$`, and the resolved path is inside `root()`.
  - `write(key: str, data: bytes) -> None`, `delete(key: str) -> None` (missing file is fine).
- File records in the project doc replace `"stored"` with `"key"`.

- [ ] **Step 1: Write the failing tests** in `tests/test_storage.py`:

```python
def test_project_round_trip_and_list():
    p = storage.create({"name": "Lot 1 (training)", "state": "WA", "job_ref": "A1-0001-26"})
    p["manual"] = {"site_area": 450.0}
    storage.save(p)
    assert storage.load(p["id"])["manual"] == {"site_area": 450.0}
    assert storage.find_by_job("A1-0001-26")["id"] == p["id"]
    assert [x["id"] for x in storage.list_all()] == [p["id"]]
    assert storage.list_all()[0]["job_ref"] == "A1-0001-26"

def test_duplicate_job_ref_raises():
    storage.create({"state": "WA", "job_ref": "A1-0001-26"})
    with pytest.raises(storage.DuplicateJob):
        storage.create({"state": "WA", "job_ref": "A1-0001-26"})

def test_texts_follow_files_and_delete_cascades():
    p = storage.create({"state": "WA"})
    p["files"] = [{"id": "abcd1234", "name": "plan.pdf"}]
    storage.save(p)
    storage.save_text(p["id"], "abcd1234", [{"page": 1, "text": "SITE AREA 450"}])
    assert storage.texts(p) == {"plan.pdf": [{"page": 1, "text": "SITE AREA 450"}]}
    storage.delete(p["id"])
    with pytest.raises(KeyError):
        storage.load(p["id"])

def test_load_rejects_bad_ids():
    for bad in ("", "../x", "a" * 65):
        with pytest.raises(KeyError):
            storage.load(bad)

def test_activity_actor_defaults_and_named_actor():
    storage_p = storage.create({"name": "Lot 2 (training)", "state": "WA", "job_ref": "A1-0002-26"})
    activity.record("assess", "Ran", storage_p, outcome="REVIEW_REQUIRED")
    activity.record("guide_publish", "Published", actor={"id": "u-1", "name": "Riley Reviewer (training)"})
    feed = activity.recent()
    assert feed[0]["actor"] == "Riley Reviewer (training)" and feed[0]["actor_id"] == "u-1"
    assert feed[1]["actor"] == "Local session" and feed[1]["job_ref"] == "A1-0002-26"
    assert feed[1]["outcome"] == "REVIEW_REQUIRED"
```

Update `test_activity.py` only where it reads the JSONL file; its assertions on kinds, order and `"Local session"` stay.

- [ ] **Step 2: Run** `python -m pytest tests/test_storage.py -q` — Expected: FAIL.

- [ ] **Step 3: Implement** `storage.py`, `activity.py`, `filestore.py`; switch `main.py` file handling to `filestore` (standalone upload and demo write to `filestore.standalone_key(pid, fid)`; `annotated`/`original` read `filestore.path_for(rec["key"])`; `delete_project` deletes `standalone/…` keys of its files; `delete_file` deletes the bytes only for `standalone/` keys). Remove the `DG_ACTIVITY_LOG` default from conftest and the JSONL code.

- [ ] **Step 4: Run** `python -m pytest -q` — Expected: all pass (existing API tests unchanged: `test_api_flow`, `test_action_tracking_needs_named_signoff`, `test_actions_are_logged_newest_first`).

- [ ] **Step 5: Commit** `feat(designguard): projects, page text and activity stored in PostgreSQL; file store by key`

---

### Task 3: Projects become jobs; files read by key

**Files:**
- Modify: `services/designguard/app/main.py`
- Modify: `services/designguard/tests/conftest.py` (platform-mode fixtures)
- Test: `services/designguard/tests/test_jobs_api.py`

**Interfaces:**
- Consumes: `storage.find_by_job`, `storage.DuplicateJob`, `filestore.*` (Task 2).
- Produces (test fixtures in `conftest.py`, used by Tasks 3–4):
  - `ALL_DG_PERMS = ["jobs.view", "designguard.view", "designguard.assess", "designguard.action.signoff", "designguard.guide.verify", "designguard.guide.publish"]`
  - `platform_as(perms: list[str], name: str = "Riley Reviewer (training)", uid: str = "u-1") -> TestClient` — factory fixture: sets `DG_SERVICE_TOKEN` (32+ chars) via `monkeypatch`, and the client sends `X-Service-Token` and `X-Acting-User` (base64url UTF-8 JSON, no padding).
  - `platform` — `platform_as(ALL_DG_PERMS)`.
  - `platform_no_user` — token set, no `X-Acting-User`.
- Produces (engine HTTP):
  - `ProjectIn.job_ref: str = ""` — must match the job-ref regex when not empty. In platform mode (token configured) it is required: 422 `"job_ref is required"`.
  - `POST /api/projects` with a `job_ref` that already has a project → 409 `{"detail": "This job already has a DesignGuard project"}`.
  - `GET /api/jobs/{job_ref}/project` → the project doc, or 404 `"No DesignGuard project for this job"`; bad ref → 404.
  - `POST /api/projects/{pid}/stored-files` body `StoredFileIn{file_id: str (UUID), key: str, name: str ≤200}` → 400 unless `key == filestore.job_key(project.job_ref, file_id)`; 404 if the file is missing in the store; otherwise extracts like `upload` (`.pdf`/`.dxf` by `name`, else 400 "Upload a PDF or DXF drawing."; parser failure → 422 `"Could not read {name}: …"`) and returns the file record (`id == file_id`).
  - Platform mode: `POST /api/projects/{pid}/files` (multipart) and `POST /api/demo` → 403 `"Upload drawings through RDMS Modules"`.

- [ ] **Step 1: Write the failing tests** in `tests/test_jobs_api.py` (platform-mode tests set `DG_SERVICE_TOKEN` via `monkeypatch` and send a reviewer acting user built with a helper `headers(perms)`; reuse `ACTING_USER_FIXTURE` style encoding):

```python
def test_create_and_find_project_by_job(platform):          # platform = token + reviewer headers
    r = platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26", "name": "Single storey home (training)"})
    assert r.status_code == 200
    assert platform.get("/api/jobs/A1-0001-26/project").json()["id"] == r.json()["id"]
    assert platform.get("/api/jobs/A1-0009-26/project").status_code == 404
    assert platform.get("/api/jobs/a1-0001-26/project").status_code == 404

def test_second_project_for_job_is_409(platform):
    body = {"state": "WA", "job_ref": "A1-0001-26"}
    assert platform.post("/api/projects", json=body).status_code == 200
    assert platform.post("/api/projects", json=body).status_code == 409

def test_job_ref_required_and_validated_in_platform_mode(platform):
    assert platform.post("/api/projects", json={"state": "WA"}).status_code == 422
    assert platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-1-26"}).status_code == 422

def test_stored_file_is_read_by_key(platform):
    pid = platform.post("/api/projects", json={"state": "VIC", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4())
    key = filestore.job_key("A1-0001-26", fid)
    filestore.write(key, (SAMPLES_DIR / "RCN_training_drawings.pdf").read_bytes())
    rec = platform.post(f"/api/projects/{pid}/stored-files", json={"file_id": fid, "key": key, "name": "RCN_training_drawings.pdf"}).json()
    assert rec["id"] == fid and rec["key"] == key and rec["pages"] >= 1
    assert platform.post(f"/api/projects/{pid}/assess").json()["outcome"] in {"ACTION_REQUIRED", "REVIEW_REQUIRED", "NO_BREACHES"}

def test_stored_file_key_must_match_job(platform):
    pid = platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4())
    for key in (filestore.job_key("A1-0002-26", fid), "jobs/A1-0001-26/../../x", "/etc/passwd"):
        assert platform.post(f"/api/projects/{pid}/stored-files", json={"file_id": fid, "key": key, "name": "a.pdf"}).status_code == 400

def test_unreadable_stored_file_is_422(platform):
    pid = platform.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26"}).json()["id"]
    fid = str(uuid.uuid4()); key = filestore.job_key("A1-0001-26", fid)
    filestore.write(key, b"%PDF-1.4 not really a pdf")
    assert platform.post(f"/api/projects/{pid}/stored-files", json={"file_id": fid, "key": key, "name": "bad.pdf"}).status_code == 422

def test_direct_upload_and_demo_refused_in_platform_mode(platform):
    assert platform.post("/api/demo").status_code == 403

def test_filestore_rejects_bad_keys():
    for bad in ("jobs/../../x", "jobs/A1-0001-26/../../x", "jobs/a1-0001-26/abcd1234", "/abs/path", "standalone/../x/abcd1234", ""):
        with pytest.raises(ValueError):
            filestore.path_for(bad)
```

- [ ] **Step 2: Run** `python -m pytest tests/test_jobs_api.py -q` — Expected: FAIL.

- [ ] **Step 3: Implement** the routes and `ProjectIn.job_ref` validation in `main.py`; map `storage.DuplicateJob` to 409.

- [ ] **Step 4: Run** `python -m pytest -q` — Expected: all pass.

- [ ] **Step 5: Commit** `feat(designguard): one project per job; drawings read from the file store by key`

---

### Task 4: Signed-in reviewer and permissions in the engine

**Files:**
- Create: `services/designguard/app/identity.py`
- Modify: `services/designguard/app/main.py` (every `/api/*` route except `/api/meta`)
- Test: `services/designguard/tests/test_identity.py`

**Interfaces:**
- Consumes: `request.state.acting_user` (set by the existing `service_token_guard`), `service_auth.configured_token()`, `activity.record(..., actor=…)`.
- Produces (`app/identity.py`):
  - `require(perm: str)` → FastAPI dependency returning the acting user dict or `None` (standalone mode). Platform mode without acting user → 403 `"Signed-in user required"`; acting user lacks `perm` → 403 `"Missing permission: {perm}"`.
  - `reviewer_name(user: dict | None, typed: str) -> str` — platform: `user["name"]` (typed ignored); standalone: `typed.strip()`.
  - `actor(user: dict | None) -> dict | None` → `{"id", "name"}` for `activity.record`.
- Permission per route:

| Permission | Routes |
|---|---|
| none | `GET /api/meta` |
| `designguard.view` | every other `GET` (projects, jobs/…/project, rules, measurements, reports, annotated, files, actions, activity, reference, guides, guide file) |
| `designguard.assess` | create/update/delete project, upload, stored-files, delete file, `PUT` measurements, assess, create action, update action (not closing), `POST /api/activity` |
| `designguard.action.signoff` | update action to `Closed` — `signed_off_by` = `reviewer_name(user, body.signed_off_by)` |
| `designguard.guide.verify` | upload guide, edit guide, delete guide, confirm rows, compare, review cell, verify R-Codes reference |
| `designguard.guide.publish` | publish guide |

  Guide/reference functions keep their `by` parameter; `main.py` passes `reviewer_name(user, body.by)`. Every `activity.record` call passes `actor=actor(user)`.

- [ ] **Step 1: Write the failing tests** in `tests/test_identity.py`:

```python
def test_permission_matrix(platform_as):                     # platform_as(perms) -> TestClient with token + acting user
    est = platform_as(["jobs.view"])
    assert est.get("/api/meta").status_code == 200
    assert est.get("/api/projects").status_code == 403
    drafter = platform_as(["jobs.view", "designguard.view", "designguard.assess"])
    pid = drafter.post("/api/projects", json={"state": "WA", "job_ref": "A1-0001-26"}).json()["id"]
    assert drafter.post(f"/api/projects/{pid}/assess").status_code == 200
    assert drafter.post("/api/reference/wa-rcodes/verify", json={"by": "x"}).status_code == 403
    assert drafter.post("/api/guides/g-missing/publish", json={"by": "x"}).status_code == 403

def test_signed_in_user_required_in_platform_mode(platform_no_user):
    assert platform_no_user.get("/api/projects").json()["detail"] == "Signed-in user required"
    assert platform_no_user.get("/api/meta").status_code == 200

def test_typed_reviewer_ignored_in_platform_mode(platform_as):
    rev = platform_as(ALL_DG_PERMS, name="Riley Reviewer (training)")
    lib = rev.post("/api/reference/wa-rcodes/verify", json={"by": "Someone Else"}).json()
    assert lib["verified_by"] == "Riley Reviewer (training)"
    assert rev.get("/api/activity").json()[0]["actor"] == "Riley Reviewer (training)"

def test_closing_action_needs_signoff_permission(platform_as):
    # demo is refused in platform mode: build the project in standalone mode, then switch to platform clients
    ...  # create project + stored file + assess + action as drafter; drafter closing → 403; reviewer closing → 200,
         # action["signed_off_by"] == reviewer name even when body.signed_off_by == "Someone Else"

def test_standalone_mode_keeps_typed_names():
    c = TestClient(app)                                      # no token
    lib = c.post("/api/reference/wa-rcodes/verify", json={"by": "Training Reviewer"}).json()
    assert lib["verified_by"] == "Training Reviewer"
```

Write `test_closing_action_needs_signoff_permission` in full (the `...` above is the plan's outline, not the test).

- [ ] **Step 2: Run** `python -m pytest tests/test_identity.py -q` — Expected: FAIL.

- [ ] **Step 3: Implement** `identity.py` and add `user = Depends(require("…"))` to each route per the table. Update action closing uses `designguard.action.signoff` (check inside the handler when `body.status == "Closed"`, since the route itself needs `designguard.assess`).

- [ ] **Step 4: Run** `python -m pytest -q` — Expected: all pass (standalone tests unchanged).

- [ ] **Step 5: Commit** `feat(designguard): signed-in user is the reviewer; permissions checked on every engine route`

---

### Task 5: Web upload and assessment plumbing

**Files:**
- Modify: `apps/web/src/lib/permissions.ts` (add `designguard.action.signoff`, label "Sign off DesignGuard actions")
- Modify: `apps/web/src/lib/engine.ts` (`engineFetch(path, user, init = {}, timeoutMs = 5000)`)
- Create: `apps/web/src/lib/fileStore.ts`
- Create: `apps/web/src/lib/designguard.ts`
- Create: `apps/web/src/app/api/jobs/[ref]/designguard/route.ts` (GET)
- Create: `apps/web/src/app/api/jobs/[ref]/designguard/files/route.ts` (POST)
- Create: `apps/web/src/app/api/jobs/[ref]/designguard/assess/route.ts` (POST)
- Modify: `apps/web/.env.example` (`FILE_STORE_DIR=` with comment), `.gitignore` (`data/files/`)
- Test: `apps/web/tests/unit/fileStore.test.ts`, `apps/web/tests/unit/designguard.test.ts`, `apps/web/tests/db/designguardRoutes.test.ts`

**Interfaces:**
- Consumes: engine routes from Tasks 3–4; `requireSession`/`getSession`, `can`, `jobRefFromParam`, `audit`, `db` from step 1.
- Produces:
  - `fileStore.ts`: `fileStoreRoot(): string` (`FILE_STORE_DIR` or `path.resolve(process.cwd(), "../../data/files")`); `jobFileKey(jobRef: string, fileId: string): string` (throws on a bad ref or a non-UUID id); `writeStoredFile(key: string, data: Uint8Array): Promise<void>`; `deleteStoredFile(key: string): Promise<void>` (missing is fine). Resolved paths must stay inside the root.
  - `designguard.ts`:
    - `type DgFile = { id: string; name: string; type: string; pages: number; warnings: string[] }`
    - `type DgResults = { outcome: string; outcome_text: string; summary: Record<string, number> }`
    - `type DgProject = { id: string; job_ref: string; files: DgFile[]; results: DgResults | null }`
    - `class EngineError extends Error { status: number }` (status 503 when unreachable)
    - `getJobProject(jobRef: string, user: ActingUser): Promise<DgProject | null>` — 404 → `null`.
    - `ensureJobProject(job: { jobRef: string; title: string; state: string; address: string; suburb: string; lot: string | null }, user): Promise<DgProject>` — GET; if null, POST `/api/projects` `{job_ref, name: title, state, address, suburb, lot}`; on 409 GET again.
    - `addStoredDrawing(projectId: string, fileId: string, key: string, name: string, user): Promise<DgFile>` (timeout 120 000 ms)
    - `runAssessment(projectId: string, user): Promise<DgResults>` (timeout 120 000 ms)
  - Routes (all: no session → 401; bad/unknown ref → 404 `{"error": "No job with that reference."}`):
    - `GET /api/jobs/[ref]/designguard` — needs `designguard.view`; `{ project: DgProject | null }`.
    - `POST /api/jobs/[ref]/designguard/files` — needs `designguard.assess`; multipart field `file`; not `.pdf`/`.dxf` → 400 "Upload a PDF or DXF drawing."; > 50 MB → 413 "File is larger than 50 MB."; then `ensureJobProject` → `randomUUID()` → `jobFileKey` → `writeStoredFile` → `core.files` row (`contentType` from the upload or `application/octet-stream`, `uploadedById` = session user) → `addStoredDrawing`. If the engine fails: delete the row and the bytes, answer with the engine's status and `{"error": detail}` (unreachable → 503 "DesignGuard engine not reachable."). Success: `audit("designguard.upload", …)` and `{ file: DgFile }`.
    - `POST /api/jobs/[ref]/designguard/assess` — needs `designguard.assess`; no project or no files → 409 "Upload a drawing first."; `{ results: DgResults }`.

- [ ] **Step 1: Write the failing unit tests**:

```ts
// fileStore.test.ts
it("builds job keys", () => expect(jobFileKey("A1-0001-26", UUID)).toBe(`jobs/A1-0001-26/${UUID}`));
it("jobFileKey rejects bad refs", () => {
  for (const ref of ["a1-0001-26", "A1-1-26", "../x", "A1-0001-26/../.."]) expect(() => jobFileKey(ref, UUID)).toThrow();
  expect(() => jobFileKey("A1-0001-26", "../../etc")).toThrow();
});
it("writes inside the root and deletes", async () => { /* FILE_STORE_DIR = tmp; write, read back, delete, delete again ok */ });

// designguard.test.ts (fetch stubbed)
it("ensureJobProject retries GET after 409", async () => { /* GET 404 → POST 409 → GET 200: returns that project, 3 calls */ });
it("getJobProject returns null on 404 and throws EngineError(503) when unreachable", async () => { /* … */ });
```

- [ ] **Step 2: Write the failing db tests** in `tests/db/designguardRoutes.test.ts` (seeded training data, engine `fetch` stubbed, `FILE_STORE_DIR` = tmp):

```ts
it("upload stores bytes, records core.files and calls the engine with the key", ...);
it("upload cleans up when engine rejects", ...);        // engine 422 → response 422 with detail; no core.files row; no file on disk
it("upload cleans up when engine unreachable", ...);    // fetch throws → 503 "DesignGuard engine not reachable."; no row; no file
it("upload refuses without designguard.assess", ...);   // estimator → 403 and fetch never called
it("upload refuses non-drawing files", ...);            // .docx → 400
it("assess needs a drawing first", ...);                // no project → 409 "Upload a drawing first."
```

- [ ] **Step 3: Run** `cd apps/web; npm test; npm run test:db` — Expected: the new tests FAIL.

- [ ] **Step 4: Implement** the files above. Route handlers use `export const dynamic = "force-dynamic"`.

- [ ] **Step 5: Run** `npm test; npm run test:db; npm run typecheck; npm run lint` — Expected: all pass.

- [ ] **Step 6: Commit** `feat(web): DesignGuard upload and assessment through the file store`

---

### Task 6: Job page DesignGuard panel, Docker and e2e wiring

**Files:**
- Create: `apps/web/src/components/designguard/DesignGuardPanel.tsx` (client)
- Modify: `apps/web/src/app/(shell)/jobs/[ref]/page.tsx` (render the panel when `can(session, "designguard.view")`)
- Modify: `docker-compose.yml`, `apps/web/Dockerfile`, `services/designguard/Dockerfile` (if the CMD changes)
- Modify: `apps/web/playwright.config.ts`, `apps/web/e2e/global-setup.ts`
- Modify: `README.md`, `CLAUDE.md` (architecture lines for `designguard` schema, file store, engine `.env` keys)
- Test: `apps/web/e2e/designguard.spec.ts`

**Interfaces:**
- Consumes: Task 5 routes and types.
- Panel (heading "DesignGuard"):
  - No project or no files: "No drawings uploaded yet."
  - Files list: name and pages.
  - With results: `outcome_text` plus counts for FAIL, REVIEW, VERIFY, PASS (`summary[s] ?? 0`), using the existing status tag colours (`--fail`, `--review`, `--verify`, `--pass`).
  - With `designguard.assess`:
    - file input labelled "Upload drawing (PDF or DXF)";
    - "Run assessment" button, disabled until there is a file;
    - errors from the routes shown in an `Alert`;
    - `router.refresh()` after each action.
- Docker:
  - A named volume `files` mounted at `/data/files`: read-write in `web`, read-only (`:ro`) in `designguard`.
  - `web` sets `FILE_STORE_DIR=/data/files`; `designguard` sets `DG_FILE_STORE=/data/files` and `DG_DATABASE_URL=postgresql://rcn:${POSTGRES_PASSWORD}@db:5432/rcn`, and depends on `db` being healthy.
  - The web Dockerfile creates `/data/files` owned by `node` before `USER node`.
- e2e:
  - The engine webServer gets `DG_DATABASE_URL: process.env.E2E_DATABASE_URL` and `DG_FILE_STORE` = `path.join(os.tmpdir(), "rcn-platform-e2e", "files")`. The web webServer gets `FILE_STORE_DIR` set to that same path.
  - `global-setup.ts` empties the `designguard` tables when the schema exists:

    ```sql
    DO $$ BEGIN IF to_regclass('designguard.projects') IS NOT NULL THEN TRUNCATE designguard.projects, designguard.activity RESTART IDENTITY CASCADE; END IF; END $$;
    ```

    It uses the same `_e2e` name guard.

- [ ] **Step 1: Write the failing e2e tests** in `e2e/designguard.spec.ts`:

```ts
test("reviewer uploads the training drawing and runs an assessment", async ({ page }) => {
  await signInAs(page, "reviewer@rcn.test");
  await page.goto("/jobs/A1-0001-26");
  await expect(page.getByText("No drawings uploaded yet.")).toBeVisible();
  await page.getByLabel("Upload drawing (PDF or DXF)").setInputFiles("../../services/designguard/samples/RCN_training_drawings.pdf");
  await expect(page.getByText("RCN_training_drawings.pdf")).toBeVisible();
  await page.getByRole("button", { name: "Run assessment" }).click();
  await expect(page.getByText(/Action required|Review required|No breaches found against the configured rules/)).toBeVisible();
  await expect(page.getByText(/compliant/i)).toHaveCount(0);
});
test("estimator does not see the DesignGuard panel", async ({ page }) => { /* heading "DesignGuard" count 0 on /jobs/A1-0001-26 */ });
test("upload of a non-drawing shows the reason", async ({ page }) => { /* setInputFiles a .txt buffer → "Upload a PDF or DXF drawing." */ });
```

- [ ] **Step 2: Run** `npm run test:e2e -- designguard` — Expected: FAIL.

- [ ] **Step 3: Implement** the panel, the job page change, the compose and Dockerfile changes, and the e2e wiring.

- [ ] **Step 4: Run** the whole suite:
  - Engine: `python -m pytest -q`.
  - Web: `npm test`, `npm run test:db`, `npm run test:e2e`, `npm run typecheck`, `npm run lint`, `npm run build`.

  Expected: all pass, 22 e2e tests.

- [ ] **Step 5: Docker check.** Run `docker compose up -d --build` and wait for "Ready" in `docker compose logs web`. Then:
  1. Seed.
  2. Sign in as reviewer at http://127.0.0.1:3000.
  3. Upload the training PDF on `A1-0001-26` and run the assessment.

  Expected: the outcome appears, and `docker compose exec designguard ls /data/files/jobs/A1-0001-26` lists one file. Then stop `web` and `designguard`.

- [ ] **Step 6: Commit** `feat: DesignGuard panel on the job page; shared file store in Docker and e2e`
