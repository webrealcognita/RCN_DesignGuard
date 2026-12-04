# WA Compliance Review — design

Status: draft for approval (2026-12-03)

## Intent and why

Realcognita's team keeps residential compliance reference guides (one PDF per council or estate: City of
Armadale, Rockingham, Wanneroo, Stockland WA estates, a WA-wide guide; Victoria later). Each guide is a table of
deemed-to-comply figures per density code (R20, R40, R60 …) with a design-principle note, a source reference and a
review-status column. The boss wants these guides checked without reading the R-Codes manually for every row.

Today the guides are typed by hand and contain errors. A spot check of the Wanneroo guide against R-Codes Vol 1
found: R40 primary street setback 4.0m (R-Codes Table 3.3a: 3m); R20 heights 6.0/7.0/9.0m (Table 3 Category B:
7/8/10m); R60 heights 9/10/12m (Table 3.2a R50–60: 10/11/13m); R40 "minimum" lot 220m² (Table D: min 180, avg 220).

Flow wanted:
1. **DesignGuard checks** each guide row against the R-Codes.
2. **Output**: a per-row result the reviewer can scan.
3. **Human verification**: a named reviewer accepts or corrects each row.

Only after a guide is verified does it feed drawing assessments. WA guides sit in their own navigation section,
reviewed before the drawing assessment step.

## Goals

- New sidebar section **WA Compliance** (label: "Compliance guides"), separate from projects.
- Upload a guide PDF → rows extracted → reviewer confirms rows → automatic comparison against an R-Codes reference
  library → per-row result → reviewer verifies → verified rows become validated rules usable in assessments.
- Comparison is value-against-value per density code, with the R-Codes table, clause and printed page shown.
- Official reference links shown on each guide and on the R-Codes library page.
- Re-run the comparison when the R-Codes reference library changes; rows whose result changes go back to
  "needs review".

## Non-goals (v1)

- Council LPPs and estate LDPs as sources. Rows whose figure differs from the R-Codes because a council/estate
  instrument varies it are marked **Source needed** for the reviewer (sources added later, no rebuild).
- Victoria guide (same flow later with Victorian sources).
- AI matching or AI extraction.
- Geometry extraction from drawings (existing measurement flow unchanged).
- Auth/roles (backlog item 1); reviewer is a typed name as today.

## Anti-goals (failure even if it works)

- DesignGuard ever labels a guide row or guide "accurate", "correct" or "compliant". It reports evidence only.
- A guide row becomes a validated rule without a named reviewer and date.
- A text "found on page" match is treated as a match (the false-match problem: "4m" exists on the R40 page for R30).
- Silent overwrite of a reviewer's decision when the comparison is re-run.

## Constraints (from CLAUDE.md invariants)

- Validation requires `validated_by` + `validated_on`. Unverified guide rows → REVIEW in assessments, never FAIL.
- Missing/conflicting evidence → VERIFY.
- Server on 127.0.0.1; sample/sanitised data only. Guide PDFs in `docs/wa_compliance/` and the R-Codes PDF are
  public/internal reference documents, but uploaded files are stored under `data/` (gitignored), not committed.
- No new heavy dependencies. pdfplumber already used.
- `pytest -q` stays green.

## Approaches

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Text search: look for each guide figure on the cited R-Codes page | Quick; code exists in backup zip. Only "found/not found"; false matches across density columns | Rejected |
| B | R-Codes tables encoded once as structured data, keyed by density code; guide rows compared value-against-value | More upfront work; reference data needs one-off human verification. Gives "Guide 4.0m vs R-Codes 3m (Table 3.3a, p.91)" | **Chosen by Paul** |
| C | AI reads guide + R-Codes and proposes matches | Off by default, non-deterministic, cannot validate under invariant 4 | Rejected (possible later as a row-extraction helper) |

## Decided how

### 1. R-Codes reference library (new file `rules/reference/wa_rcodes_vol1.json`)

One JSON file holding the numeric tables of R-Codes Vol 1, keyed by density code. Each value carries its source.

```json
{
  "library": {"id": "WA-RCODES-V1", "name": "R-Codes Volume 1 (WA)", "edition": "Version 3, Aug 2023 (confirm operative Planning Code version)",
              "source_url": "https://www.wa.gov.au/government/document-collections/residential-design-codes-volume-1-including-medium-density",
              "validated_by": null, "validated_on": null},
  "items": [
    {"key": "primary_street_setback_m", "code": "R40", "value": 3, "unit": "m", "op": "min",
     "table": "Table 3.3a", "clause": "Part C 3.3 C3.3.1", "page": 91, "dwelling": "single_grouped"}
  ]
}
```

Tables covered in v1:

| Item key | Part B source (R25 and below) | Part C source (R30 and above) |
|---|---|---|
| site_area_min_m2, site_area_avg_m2, min_frontage_m | Table D (p.122) | Table D (p.122) |
| primary_street_setback_m, secondary_street_setback_m | Table B (p.43) | Table 3.3a (p.91) |
| garage_setback_m | 5.2.1 C1.1 (p.21) | Table 3.3b (p.92) |
| boundary_setback_no_major_openings_m / with_major_openings_m | Tables 2a/2b (p.44), lookup by wall height × length | Table 3.4a (p.93), by wall height |
| boundary_wall_height_max_m | 5.1.3 C3.2 (p.17) | Table 3.4b (p.95) |
| wall_height_max_m, building_height_skillion_concealed_m, building_height_pitched_m | Table 3 Category B (p.45) | Table 3.2a (p.90) |
| open_space_min_pct, outdoor_living_min_m2 | Table B (p.43) | — (Part C uses site cover + primary garden) |
| site_cover_max_pct | — | Table 3.1a (p.89) |
| primary_garden_area_min_m2 | — | Table 1.1a (p.65), by site area band |
| soft_landscaping_min_pct | — | C1.2.1 / Table C (p.67, 116) |
| garage_width_max_pct | 5.2.2 C2 (p.22) | C3.6.5 (p.98) |
| front_fence_solid_max_m | 5.2.4 C4.1 (p.23) | C3.6.7 (p.99) |
| visual_privacy_cone_m (bed/study, other habitable, outdoor) | 5.4.1 C1.1 (p.35) | Table 3.10a (p.107) |
| overshadow_max_pct (by adjoining code) | 5.4.2 C2.1 (p.36) | Table 3.9a (p.105) |

Part selection rule: R25 and below → Part B; R30 and above → Part C (R-Codes 1.4, Table 1.4a). R-MD codes
(e.g. R-MD40) map to their base code for R-Codes comparison and are flagged **Source needed** (R-MD standards come
from council policy, e.g. Wanneroo LPP 4.19).

The reference library is entered by the builder from the attached PDF, then shown on its own page with a
"Verify reference library" action. Until it carries `validated_by`/`validated_on`, every comparison result shows a
banner "R-Codes reference not yet verified" and guide rows cannot be verified.

Wall-height/length lookups (Tables 2a/2b) follow the R-Codes rule "take the nearest higher value". Where a guide row
states the conditions (e.g. "wall height ≤3.5m, length ≤9.0m") the lookup uses them; otherwise the row is
**Needs judgement**.

### 2. Guide model (stored per guide in `data/guides/<guide_id>.json`, PDF in `data/guides/<guide_id>.pdf`)

```json
{
  "id": "wanneroo-v7", "name": "City of Wanneroo Residential Compliance Guide v7", "authority": "council",
  "state": "WA", "uploaded_on": "...", "file": "...", "links": [{"label": "Wanneroo LPPs", "url": "..."}],
  "codes": ["R20", "R40", "R60"],
  "rows": [
    {"id": "r12", "item": "Street Setbacks", "sub": "Primary Street", "key": "primary_street_setback_m",
     "values": {"R20": "6.0m", "R40": "4.0m", "R60": "2.0m"}, "principle": "Establishes a consistent streetscape…",
     "reference": "WA R-Codes Vol 1 / City of Wanneroo LPP 3.1 & LPP 4.19", "page": 1,
     "row_confirmed_by": null,
     "results": {"R40": {"status": "mismatch", "guide": 4.0, "rcodes": 3, "table": "Table 3.3a", "page": 91}},
     "review": {"R40": {"decision": null, "by": null, "on": null, "note": null}}}
  ]
}
```

Each (row × density code) cell is checked and reviewed independently.

### 3. Pipeline

1. **Upload** guide PDF (sidebar → Compliance guides → Upload). Name, authority (council/estate/state), state.
2. **Extract rows** with pdfplumber table extraction; cells wrapped across lines are joined. Each row gets a
   proposed `key` from a keyword map (e.g. "Primary Street" under "Street Setbacks" → `primary_street_setback_m`).
   Unknown rows get no key.
3. **Confirm rows** — reviewer screen shows the PDF page beside the extracted rows; reviewer edits item/sub/values/
   key and clicks "Rows confirmed". Required because extraction garbles some cells (e.g. Wanneroo outdoor living).
   PDFs whose text is unreadable (WA_Residential guide, glyph-encoded fonts) show "Text not readable — re-export the
   PDF from its source file" and stop here. No OCR in v1.
4. **Compare** each keyed cell against the reference library for that density code:
   - `match` — guide value equals R-Codes value (numeric, unit-normalised, tolerance 0.001).
   - `mismatch` — differs; show both values, table, clause, page.
   - `source_needed` — row reference cites a council/estate instrument (LPP, LDP, Design Guidelines, R-MD) and the
     value differs from R-Codes, or the code is R-MD; the reviewer must check the cited instrument.
   - `needs_judgement` — no key, text-only value, conditional value the lookup can't resolve, or design-principle
     wording.
   - `not_in_reference` — key exists but the reference library has no value for that code.
5. **Review** — per cell: Accept guide value / Correct to value (with note) / Mark not applicable. Reviewer name
   required (typed, as today) and saved with date. Accepting a guide value on a `mismatch` or `source_needed` cell
   requires a citation of the instrument that varies the R-Codes (e.g. "Wanneroo LPP 4.19 App 1, cl 2.1"); without
   one, the only options are Correct to the R-Codes value or Not applicable. The guide's own "Review Status" column
   (Meets requirement / Needs review / N/A) is shown read-only; it is not trusted as a decision.
6. **Publish to rule library** — partial publish allowed: "Publish verified rules" writes every decided cell whose
   key maps to a drawing measure (table below); undecided cells stay out and are listed on the publish screen.
   Output: `data/rules/WA/<authority_slug>.json` (gitignored), loaded by `catalog()` alongside `rules/`. Existing
   rule JSON shape: one rule per (key, code), `validated: true`, `validated_by`, `validated_on`, `clause` (guide
   reference + R-Codes table/page), `applies_when: {"density_code": ["R40"]}`. Re-publishing replaces the file;
   prior file kept as `.bak`.
7. **Invalidation** — editing the reference library clears its own verification. When a re-run of the comparison
   changes a cell's result, that cell's review is cleared and its published rule is rewritten with
   `validated: false` (assessments show REVIEW) until re-decided and re-published.

Key → drawing measure map for v1 publish (existing `MEASURES`/`DERIVED`; anything else stays in the verified guide
as a reviewer checklist, not a rule):

| Guide key | Measure | Rule type |
|---|---|---|
| primary_street_setback_m | front_setback_m | min |
| boundary_setback_no_major_openings_m | side_setback_m | min (prototype: governing side wall) |
| wall_height_max_m | wall_height_m | max |
| building_height_pitched_m / building_height_skillion_concealed_m | building_height_m | max (roof type not on drawings → the lower of the two is used and noted; reviewer can untick) |
| site_area_min_m2 | site_area_m2 | min |
| min_frontage_m | frontage_m | min |
| site_cover_max_pct | site_coverage_pct | max |
| open_space_min_pct | site_coverage_pct | max (100 − value) |
| garage_width_max_pct | garage_frontage_pct | max |

### 4. UI (vanilla JS, existing styles)

```
Sidebar: Dashboard | New assessment | Compliance guides | Rule library | Actions | Reports | Settings

Compliance guides
 ┌ R-Codes reference library   [Not verified]  View · Verify ┐
 │ Guide                      Rows  Match  Mismatch  Source needed  Judgement  Reviewed │
 │ City of Wanneroo v7          24    11       6          4             3      0/24     │
 │ City of Armadale             …                                                        │
 └ [Upload guide]                                                                       ┘

Guide page: header (name, links, status) → tabs: Rows (confirm) | Check results | Review | Publish
Check results table: Item · Sub · Code · Guide · R-Codes · Source (table, p.) · Result chip · Decision
Filter chips: Mismatch, Source needed, Needs judgement, Undecided
```

Wording: result chips say "Matches R-Codes", "Differs from R-Codes", "Source needed", "Needs judgement". Never
"accurate", "correct" or "compliant".

### 5. Link into assessments

Project form gains a **Density code** field (R2 … R80, R-MD codes) shown when state = WA; the engine's existing
`applies_when` key matching uses it. Published WA libraries appear as council/estate options via `catalog()`.

Library identity: each guide has an `authority_slug` (e.g. `wanneroo`, `stockland-wa`) separate from its
`guide_id` (version). Projects select the slug; publishing a newer guide version for the same slug replaces the
library for all projects. Stockland "All WA Communities" is one estate library (`stockland-wa`).

If a project's council/estate slug has a guide uploaded but not published, the Drawings step shows: "Guide for
<authority> not yet verified — its rules are not applied."

### 6. Reference links (shown in UI)

- R-Codes Vol 1 collection: https://www.wa.gov.au/government/document-collections/residential-design-codes-volume-1-including-medium-density
- Planning codes (confirm operative version): https://www.wa.gov.au/government/document-collections/planning-codes-and-state-planning-policies
- Explanatory Guidelines Aug 2023: https://www.wa.gov.au/system/files/2023-08/spp-7.3-explanatory-guidelines-august-2023.pdf
- PlanWA (lot R-Code lookup): https://www.planning.wa.gov.au/planwa
- Per guide: council/estate policy pages entered at upload (e.g. https://www.wanneroo.wa.gov.au/localplanningpolicies).

### 7. API (under `/api/guides`)

`GET /api/guides`, `POST /api/guides` (upload), `GET /api/guides/{id}`, `PUT /api/guides/{id}/rows`,
`POST /api/guides/{id}/compare`, `PUT /api/guides/{id}/review`, `POST /api/guides/{id}/publish`,
`GET /api/reference/wa-rcodes`, `POST /api/reference/wa-rcodes/verify`. Every write records an activity entry.

## Left to the builder

- Module split (suggested `app/guides.py`, `app/rcodes_ref.py`), keyword map contents, extraction heuristics.
- Unit normalisation details (m/mm/m²/%), parsing of ranges like "1.5m–2.5m" (→ needs_judgement unless a single value).
- Exact UI layout within existing styles; mobile behaviour follows current pages.
- Tests: reference lookups (incl. Tables 2a/2b nearest-higher), comparison statuses using the four Wanneroo spot-check
  mismatches as fixtures, publish refuses undecided/unnamed, unverified reference blocks verification.

## Calls made by Claude (check these)

1. Only 9 keys run on drawings in v1 (map above); the rest stay a verified checklist. Adding more = new measures later.
2. Accepting a value that differs from R-Codes needs a cited instrument.
3. Partial publish allowed.
4. Re-run changes → cell review cleared, published rule downgraded to draft (REVIEW).
5. Library per authority slug; new guide version replaces old for all projects; Stockland = one library.
6. Published WA rules go to `data/rules/` (gitignored), not committed; reference library JSON in `rules/reference/`
   is committed (public R-Codes values).
7. Density code added to project form (WA only).

## Open items (not blocking v1)

- Confirm operative R-Codes version (attached PDF is stamped "Gazettal deferred"; Planning Code operational
  10 April 2024). Builder enters values from the attached PDF; reviewer confirms edition at verification.
- Part C Section 4 transitional provisions expired 1 Sept 2025; rows citing them → `needs_judgement` with that note.
- Randwick DA Guide (NSW) is not a WA source and is not loaded.
