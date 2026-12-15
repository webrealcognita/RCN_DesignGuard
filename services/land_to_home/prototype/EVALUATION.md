# RCN Land-to-Home V4: engine and code evaluation

Roadmap phase 1, "Deploy and evaluate V4". The files in this folder are the V4 prototype exactly as received
(standalone `RCN_Land_to_Home_V4.html` and the developer package). They are kept as the reference the platform engine
was ported from. They are not run by the platform, not built into Docker (`.dockerignore`) and not collected by pytest
(`pytest.ini`). All products, rates and lots in them are fictional.

## What the prototype does

A browser-only tool: a builder's product range matched to one rectangular lot (setbacks, coverage, permeability,
height, storeys, no-build zones, budget), an indicative earthworks estimate from four corner levels or a grid, a floor
plan check made of rectangles, maps from OpenStreetMap / Esri / Vicmap, and an optional AI explanation through a small
Python server that calls the OpenAI Responses API directly.

## Kept (ported to Python, same numbers)

| V4 file | Platform | Proof |
|---|---|---|
| `engine.js` (screening, placement, scoring, costs) | `app/screening.py` | the 16 assertions of `test_engine.js` in `tests/test_calculators.py` |
| `terrain.js` (formation level, cut/fill, retaining, rates) | `app/terrain.py` | the 21 assertions of `test_terrain.js` |
| `compliance.js` (plan union, siting, rule rows) | `app/plan_check.py` | the 12 assertions of `test_compliance.js` |

Rounding follows the JavaScript (`Math.round`, two-decimal rounding), so results match the prototype to the cent.

## Improved

- Words and outcomes follow the platform's rules: never "compliant"; a breach is a Fail only against a validated
  DesignGuard rule with confirmed inputs; anything unconfirmed is Verify; a draft or manual limit is Review. Best
  outcome text: "No breaches found against the supplied limits (preliminary; not an approval)".
- Blank limits are not silently treated as zero: the result says "No … limit entered: not checked". Blank allowances
  are counted as zero and listed.
- Every input is range-checked (no infinities, booleans or text where numbers belong); rates have bounds.
- Each limit keeps its source: typed by a person, or taken from a DesignGuard rule (rule id, clause, validated or draft).
  Changing a DesignGuard value turns it back into a manual entry.
- Earthworks rates can come from a reviewed AI Estimating rate library (excavation and imported fill), with the label.
- Product ranges are stored, versioned and used on real lots only after a second person reviews them. The V4
  demonstration range and lot are the fictional training example and never feed a real job.
- Results, plan checks and chosen designs are marked out of date when the assessment changes (optimistic versions).
- History of who did what; audited platform events (design chosen, report exported, concept estimate, job created).

## Rebuilt

- AI explanation: `server.py` calls OpenAI directly with a key in the environment. The platform never calls a model
  from a module: the engine asks the AI gateway (`POST /api/jobs/explain-feasibility`) with the numbers only (no
  address, client or drawings), per-assessment consent (NONE / LOCAL / EXTERNAL), the call log and the spend cap.
  The answer is checked (best design must be one that fits) and shown as an opinion.
- Screens: the single HTML page became platform pages (`/land-to-home`, product ranges, estate batch) with sign-in,
  permissions (`l2h.view`, `l2h.edit`, `l2h.review`) and the job page.
- Storage: browser storage and JSON files became the `land_to_home` schema in PostgreSQL.
- Next steps the prototype could not take: a chosen design starts an AI Rapid Estimate concept estimate; the lot
  becomes a job (then DesignGuard, Quality Gate and AI Estimating work on it); many lots run as an estate batch;
  product ranges appear in the AI Intelligence Engine.

## Not taken (yet)

- Maps and parcel lookup (OpenStreetMap, Esri, Vicmap from the browser): needs a decision on data sources and
  licences first. Lots are typed in from the title or the developer's lot details.
- Reference file attachments and the manual checklist (V4 tab 7) and the project JSON export: replaced by the PDF
  feasibility report and the shortlist CSV.
- The Playwright UI tests (`test_builder_ui.py`, `test_compliance_ui.py`) test the prototype page; the platform has
  its own end-to-end test (`apps/web/e2e/land-to-home.spec.ts`).

## Limits that remain (from V4, stated in every result)

Rectangular lots and axis-aligned rectangles only; coverage and permeability are screening proxies; earthworks are a
formation-level estimate, not an engineered design; costs are indicative, not a quote. Survey, title, geotechnical
data and a full statutory assessment are still required.
