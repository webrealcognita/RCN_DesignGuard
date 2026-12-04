# WA Compliance Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Compliance guides" section where a WA council/estate guide PDF is uploaded, its rows confirmed, compared value-against-value with an R-Codes Vol 1 reference library, decided by a named reviewer, and published as validated rules that drawing assessments use.

**Architecture:** `rules/reference/wa_rcodes_vol1.json` holds R-Codes table values by density code; `app/rcodes_ref.py` loads/looks up/verifies it. `app/guides.py` extracts, stores, compares, reviews and publishes guides (JSON per guide under `data/guides/`). Published rules go to `data/rules/WA/<slug>.json`, which `app/rules.py` reads as a second root. Projects gain `density_code`, matched by the engine's existing `applies_when`.

**Tech Stack:** Python 3.11+, FastAPI, pdfplumber, reportlab (tests only), vanilla JS in `static/`.

**Spec:** `docs/superpowers/specs/2026-12-03-wa-compliance-review-design.md`

## Global Constraints

- Never output "compliant", "accurate" or "correct" for a guide or row. Result labels: "Matches R-Codes", "Differs from R-Codes", "Source needed", "Needs judgement", "Not in reference".
- A published rule has `validated: true` only with `validated_by` and `validated_on`; otherwise `validated: false` (engine shows REVIEW).
- Guide verification is blocked until the reference library is verified (`verified_by`, `verified_on`, unchanged hash).
- Uploaded guides, PDFs and published rules live under `data/` (gitignored). `rules/reference/wa_rcodes_vol1.json` is committed.
- Server binds 127.0.0.1; no new dependencies.
- `pytest -q` green after every task. Commits only when Paul asks (CLAUDE.md); each task ends with a green-test checkpoint instead.
- Every write endpoint records an activity entry via `activity.record(kind, text)`.

## Review Focus

1. Guide cell empty or merged across density columns → value `None`, result `needs_judgement`, no exception (Task 2, Task 3 tests).
2. Units in guides: "750mm", "1,000m²", "0.75 m", "50 %" normalise to m / m² / % before comparing (Task 3 test).
3. Unreadable PDF (`(cid:` glyph text) → upload succeeds, `readable: false`, zero rows, message shown (Task 2 test).
4. Re-uploading a newer guide for the same `authority_slug` → new `guide_id`, publish replaces library, previous file kept as `.bak` (Task 5 test).
5. WA project with a published library but blank `density_code` → WA guide rules do not apply and the Drawings step shows "Set the density code" notice (Task 5 test for skip; Task 7 UI).

---

### Task 1: R-Codes reference library

**Files:**
- Create: `rules/reference/wa_rcodes_vol1.json`
- Create: `app/rcodes_ref.py`
- Modify: `app/config.py` (add `REFERENCE_FILE = RULES_DIR / "reference" / "wa_rcodes_vol1.json"`, overridable by env `DG_REFERENCE_FILE`)
- Modify: `tests/conftest.py` (copy reference file to a temp path, set `DG_REFERENCE_FILE`)
- Test: `tests/test_rcodes_ref.py`

**Interfaces:**
- Produces:
  - `load() -> dict` — `{"library": {...}, "items": [item, ...]}`; item = `{"key", "code", "value", "unit", "op", "table", "clause", "page", "conditions"?}`
  - `part_for(code: str) -> str` — `"B"` for R2–R25, `"C"` for R30+; `R-MDxx` → base `Rxx`
  - `base_code(code: str) -> str` — `"R-MD40"` → `"R40"`, `"R40"` → `"R40"`
  - `lookup(key: str, code: str, wall_height: float | None = None, wall_length: float | None = None) -> dict | None`
  - `is_verified() -> bool`
  - `verify(name: str) -> dict` — sets `library.verified_by`, `verified_on` (ISO date), `verified_hash` (sha256 of canonical JSON of `items`); raises `ValueError` if name blank
  - `save(data: dict) -> None`

- [ ] **Step 1: Enter the reference data.** From `spp7.3-r-codes-volume-1.pdf` (Version 3, Aug 2023) fill items for every code in Table B (R2–R25) and Table C/3.x (R30, R35, R40, R50, R60, R80) for the keys and tables in the spec's "Tables covered in v1" table, with the printed page number. Tables 2a/2b: one item per (height row × length column) with `conditions: {"wall_height": h, "wall_length": l, "major_openings": bool}`. Library block: `id "WA-RCODES-V1"`, `edition`, `source_url` (spec §6), `verified_by: null`, `verified_on: null`, `verified_hash: null`.

- [ ] **Step 2: Write failing tests** in `tests/test_rcodes_ref.py`:

```python
from app import rcodes_ref as R

def test_spot_check_values():
    assert R.lookup("primary_street_setback_m", "R40")["value"] == 3
    assert R.lookup("primary_street_setback_m", "R40")["page"] == 91
    assert [R.lookup(k, "R20")["value"] for k in ("wall_height_max_m", "building_height_skillion_concealed_m", "building_height_pitched_m")] == [7, 8, 10]
    assert [R.lookup(k, "R60")["value"] for k in ("wall_height_max_m", "building_height_skillion_concealed_m", "building_height_pitched_m")] == [10, 11, 13]
    assert R.lookup("site_area_min_m2", "R40")["value"] == 180
    assert R.lookup("site_area_avg_m2", "R40")["value"] == 220

def test_parts_and_rmd():
    assert R.part_for("R25") == "B" and R.part_for("R30") == "C" and R.part_for("R-MD40") == "C"
    assert R.base_code("R-MD60") == "R60"

def test_table_2a_takes_nearest_higher():
    # Table 2a: height 4.2 -> row 4.5; length 9.5 -> column 10 -> 1.5
    assert R.lookup("boundary_setback_no_major_openings_m", "R20", wall_height=4.2, wall_length=9.5)["value"] == 1.5

def test_verify_needs_name_and_edit_clears():
    import pytest
    with pytest.raises(ValueError):
        R.verify("  ")
    R.verify("Test Reviewer")
    assert R.is_verified()
    d = R.load(); d["items"][0]["value"] += 1; R.save(d)
    assert not R.is_verified()
```

- [ ] **Step 3: Run** `pytest tests/test_rcodes_ref.py -q` — expect FAIL (module missing).
- [ ] **Step 4: Implement `app/rcodes_ref.py`.** `lookup` for Table 2a/2b keys picks the smallest `wall_height >= h` and smallest `wall_length >= l` ("Over 25" stored as `wall_length: 999`); returns `None` if `h`/`l` missing for those keys.
- [ ] **Step 5: Run** `pytest -q` — expect all PASS.

---

### Task 2: Guide extraction and storage

**Files:**
- Create: `app/guides.py`
- Modify: `app/config.py` (`GUIDES_DIR = BASE_DIR / "data" / "guides"`, env `DG_GUIDES`)
- Modify: `tests/conftest.py` (temp `DG_GUIDES`)
- Modify: `.gitignore` (add `data/guides/`, `data/rules/`)
- Test: `tests/test_guides.py`

**Interfaces:**
- Consumes: `rcodes_ref.base_code`
- Produces:
  - `KEY_MAP: list[tuple[str, str, str]]` — `(item_regex, sub_regex, key)`, e.g. `("street setback", "primary", "primary_street_setback_m")`
  - `extract(pdf_path: Path) -> dict` — `{"readable": bool, "codes": [str], "rows": [row]}`; row = `{"id": "r<n>", "item", "sub", "key": str|None, "values": {code: str|None}, "principle", "reference", "guide_status", "page", "results": {}, "review": {}}`
  - `create(name: str, authority: str, authority_slug: str, state: str, pdf_bytes: bytes, links: list[dict]) -> dict` — stores `<guide_id>.pdf` + `<guide_id>.json`; `guide_id = f"{authority_slug}-{YYYYmmddHHMMSS}"`
  - `get(guide_id) -> dict`, `list_all() -> list[dict]` (summary counts per status), `save(guide) -> None`
  - `confirm_rows(guide_id, rows: list[dict], by: str) -> dict` — replaces rows, sets `rows_confirmed_by/on`; `by` required

- [ ] **Step 1: Failing tests** (build PDFs with reportlab in the test; real file test skipped if absent):

```python
def test_extract_table_rows(tmp_path):        # synthetic table: header R20 R40 R60; row "Street Setbacks | Primary Street | 6.0m | 4.0m | 2.0m"
    g = guides.extract(make_table_pdf(tmp_path))
    assert g["readable"] and g["codes"] == ["R20", "R40", "R60"]
    row = next(r for r in g["rows"] if r["key"] == "primary_street_setback_m")
    assert row["values"] == {"R20": "6.0m", "R40": "4.0m", "R60": "2.0m"}

def test_unreadable_pdf(tmp_path):            # text "(cid:1)(cid:2)..." only
    g = guides.extract(make_cid_pdf(tmp_path))
    assert g["readable"] is False and g["rows"] == []

def test_empty_cell_is_none(tmp_path):        # R60 cell blank
    row = guides.extract(make_table_pdf(tmp_path, blank="R60"))["rows"][0]
    assert row["values"]["R60"] is None

def test_confirm_rows_needs_name(tmp_path): ...  # ValueError on blank `by`

@pytest.mark.skipif(not WANNEROO.exists(), reason="team guide not present")
def test_wanneroo_real_pdf():
    g = guides.extract(WANNEROO)
    assert "R40" in g["codes"] and any(r["key"] == "primary_street_setback_m" for r in g["rows"])
```

- [ ] **Step 2: Run** `pytest tests/test_guides.py -q` — FAIL.
- [ ] **Step 3: Implement.** `extract`: unreadable when >30% of extracted characters belong to `(cid:N)` tokens; density codes found by regex `R-?MD\d+|R\d+(\.\d)?` in header rows; rows via `page.extract_tables()`, cells joined with spaces; item carried down when blank (merged cells).
- [ ] **Step 4: Run** `pytest -q` — PASS.

---

### Task 3: Comparison

**Files:**
- Modify: `app/guides.py`
- Test: `tests/test_guides_compare.py`

**Interfaces:**
- Consumes: `rcodes_ref.lookup`, `rcodes_ref.base_code`
- Produces:
  - `parse_value(text: str | None) -> tuple[float, str] | None` — `("4.0m")→(4.0,"m")`, `"750mm"→(0.75,"m")`, `"1,000m²"→(1000.0,"m2")`, `"50 %"→(50.0,"%")`; ranges/multiple numbers/text → `None`
  - `compare(guide: dict) -> dict` — fills `row["results"][code] = {"status", "guide", "rcodes", "table", "clause", "page", "note"}`; when a cell's status changes from a previous run, clears `row["review"][code]` and sets `guide["changed_cells"]`
  - statuses: `match | mismatch | source_needed | needs_judgement | not_in_reference`

- [ ] **Step 1: Failing tests** with a guide dict fixture mirroring the Wanneroo rows:

```python
def test_wanneroo_spot_check_mismatches():
    g = guides.compare(wanneroo_fixture())
    assert cell(g, "primary_street_setback_m", "R40")["status"] == "mismatch"
    assert cell(g, "primary_street_setback_m", "R40")["rcodes"] == 3
    for k, code in [("wall_height_max_m", "R20"), ("building_height_pitched_m", "R60"), ("site_area_min_m2", "R40")]:
        assert cell(g, k, code)["status"] == "mismatch"

def test_match():                     assert cell(compare(...), "primary_street_setback_m", "R20")["status"] == "match"     # 6.0m
def test_source_needed_when_lpp_cited_and_differs(): ...   # reference "LPP 4.19", value differs → source_needed
def test_rmd_code_is_source_needed(): ...                  # code "R-MD60" → source_needed
def test_range_needs_judgement(): ...                       # "1.5m–2.5m" → needs_judgement
def test_no_key_needs_judgement(): ...
def test_not_in_reference(): ...                            # key with no item for R2 → not_in_reference
def test_units_normalised(): assert guides.parse_value("750mm") == (0.75, "m") and guides.parse_value("1,000m²") == (1000.0, "m2")
def test_rerun_clears_changed_review(): ...                 # review set, ref value edited, compare again → review cleared
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Equality tolerance `0.001`. `source_needed` when the value differs and `row["reference"]` matches `LPP|LDP|Design Guideline|R-MD|Local Development Plan`, or the code starts with `R-MD`. Rows whose reference cites "Part C section 4" / "transitional" → `needs_judgement`, note "Transitional provisions ceased 1 Sept 2025".
- [ ] **Step 4: Run** `pytest -q` — PASS.

---

### Task 4: Review decisions

**Files:**
- Modify: `app/guides.py`
- Test: `tests/test_guides_review.py`

**Interfaces:**
- Produces: `decide(guide_id: str, row_id: str, code: str, decision: str, by: str, value: str | None = None, citation: str | None = None, note: str | None = None) -> dict`
  - `decision ∈ {"accept", "correct", "not_applicable"}`; stores `{"decision", "value", "citation", "note", "by", "on"}`
  - `ValueError` when: `by` blank; reference not verified; `accept` on `mismatch`/`source_needed` without `citation`; `correct` without `value` that `parse_value` accepts

- [ ] **Step 1: Failing tests:** `test_decide_needs_name`, `test_blocked_until_reference_verified`, `test_accept_mismatch_needs_citation` (no citation → ValueError; with `"Wanneroo LPP 4.19 App 1"` → stored), `test_correct_needs_parsable_value`, `test_accept_match_without_citation_ok`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement `decide`.**
- [ ] **Step 4: Run** `pytest -q` — PASS.

---

### Task 5: Publish to rule library + rule loading

**Files:**
- Modify: `app/guides.py`
- Modify: `app/config.py` (`PUBLISHED_RULES_DIR = BASE_DIR / "data" / "rules"`, env `DG_PUBLISHED_RULES`)
- Modify: `app/rules.py` (`catalog()`, `library_files()`, `load_all()` also read `PUBLISHED_RULES_DIR/{councils,estates}/<STATE>/*.json`)
- Modify: `app/main.py` (`ProjectIn.density_code: str = Field("", pattern=r"^(R-MD\d+|R\d+(\.\d)?)?$", max_length=10)`)
- Modify: `tests/conftest.py` (temp `DG_PUBLISHED_RULES`)
- Test: `tests/test_guides_publish.py`

**Interfaces:**
- Produces:
  - `PUBLISH_MAP: dict[str, tuple[str, str, Callable[[float], float]]]` — guide key → (measure, rule type, transform), exactly the spec's 9-row table; `open_space_min_pct` → `("site_coverage_pct", "max", lambda v: 100 - v)`
  - `publish(guide_id: str, by: str) -> Path` — writes `PUBLISHED_RULES_DIR/{"councils"|"estates"}/WA/<authority_slug>.json`, library `{"id": slug, "name", "layer", "status": "validated", "version": guide_id}`; rule id `f"{slug.upper()}-{key}-{code}"`, `applies_when: {"density_code": [code]}`, `clause = f"{row['reference']}; R-Codes {table} p.{page}"`, `validated_by/on` from the decision; previous file renamed `.bak`
  - Building height: both height keys present for a code → publish the lower value, `explanation: "Roof type not on drawings; lower of the two heights applied"`
  - Cells in `guide["changed_cells"]` that were previously published → kept with `validated: false`

- [ ] **Step 1: Failing tests:**

```python
def test_publish_only_decided_mapped_cells(): ...      # 1 decided (front setback R40 corrected to 3), 1 undecided → 1 rule, value 3, validated True, validated_by set
def test_publish_open_space_becomes_site_cover(): ...  # 50% open space → site_coverage_pct max 50
def test_project_density_code_applies():
    p = {"state": "WA", "council": "wanneroo", "density_code": "R40"}
    assert any(r["id"] == "WANNEROO-primary_street_setback_m-R40" for r in rules.load_for_project(p))
def test_blank_density_code_skips_wa_rules(): ...      # engine.applies(rule, {"density_code": ""}) is False
def test_republish_keeps_bak(): ...
def test_changed_cell_downgraded_to_draft(): ...        # after re-compare change → rule validated False
def test_publish_needs_name(): ...
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `publish`, rules second root, `density_code` field.
- [ ] **Step 4: Run** `pytest -q` — PASS (existing engine/API tests unchanged).

---

### Task 6: API

**Files:**
- Modify: `app/main.py`
- Test: `tests/test_guides_api.py`

**Interfaces:**
- Consumes: Tasks 1–5
- Produces (JSON unless noted):
  - `GET /api/reference/wa-rcodes` → `{library, items, verified: bool}`
  - `POST /api/reference/wa-rcodes/verify` body `{by}`
  - `GET /api/guides` → list summaries; `POST /api/guides` multipart `file`, form `name, authority (council|estate|state), authority_slug (SLUG), state, links (JSON string)`; 400 if not `%PDF`; 413 over `MAX_UPLOAD_MB`
  - `GET /api/guides/{id}`; `GET /api/guides/{id}/file` (PDF)
  - `PUT /api/guides/{id}/rows` body `{rows, by}`
  - `POST /api/guides/{id}/compare`
  - `PUT /api/guides/{id}/review` body `{row_id, code, decision, by, value?, citation?, note?}`
  - `POST /api/guides/{id}/publish` body `{by}`
  - `ValueError` → 422 with message; unknown id → 404; each write → `activity.record("guide_*", ...)`

- [ ] **Step 1: Failing test** `test_guide_api_flow`: upload synthetic PDF → confirm rows → verify reference → compare → decide (correct R40 to 3) → publish → `GET /api/rules`-backed `load_for_project` sees rule; plus `test_upload_rejects_non_pdf` (400) and `test_accept_mismatch_without_citation_422`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement endpoints** (thin wrappers; pydantic bodies).
- [ ] **Step 4: Run** `pytest -q` — PASS.

---

### Task 7: UI

**Files:**
- Modify: `static/index.html` (nav button `data-view="guides"` titled "Compliance guides", between New assessment and Rule library)
- Modify: `static/app.js` (`views.guides = renderGuides`; `renderGuide(id)`; `renderReference()`; density code select in `detailsForm()` when state = WA; Drawings-step notices)
- Modify: `static/styles.css` (result chips; reuse `.tag` classes)

**Interfaces:**
- Consumes: Task 6 endpoints

- [ ] **Step 1: Guides list** — reference library card with "Verified by X on D" or "Not verified" + View/Verify; guide table columns: Guide, Rows, Matches, Differs, Source needed, Judgement, Decided `n/m`; Upload dialog (name, authority, slug, state, links).
- [ ] **Step 2: Guide page** — header with links; tabs Rows (PDF page via `/file` beside editable rows + "Rows confirmed"), Check results (table: Item · Sub · Code · Guide · R-Codes · Source (table, p.) · chip · Guide's own status (read-only) · Decision; filter chips Differs / Source needed / Needs judgement / Undecided), Publish (lists undecided cells, button). Unreadable guide shows "Text not readable — re-export the PDF from its source file." Banner "R-Codes reference not yet verified" when applicable. Decision dialog uses `dgAsk`; citation field required when accepting a Differs/Source needed cell.
- [ ] **Step 3: Project form + notices** — Density code select (R2…R80, R-MD25…R-MD60) shown for WA; Drawings step notice "Guide for <authority> not yet verified — its rules are not applied." when an unpublished guide exists for the project's slug; "Set the density code so WA guide rules apply." when WA + library + blank code.
- [ ] **Step 4: Verify** — `node --check static/app.js`; restart `python run.py`; Playwright (msedge, sign in via `/signin.html` → `#enter`) upload the Wanneroo PDF, confirm rows, verify reference, compare, see "Differs from R-Codes" on Primary Street R40, decide, publish; screenshot light 1440px + dark 390px; no horizontal overflow; grep UI strings for "compliant|accurate|correct" (only the "Correct to value" action label allowed).
- [ ] **Step 5: Run** `pytest -q` — PASS.
