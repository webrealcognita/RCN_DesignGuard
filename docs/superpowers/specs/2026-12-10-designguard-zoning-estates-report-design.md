# DesignGuard: zoning/density codes, estate/developer guidelines, guide comparison PDF

Date: 2026-12-10. Asked by Paul (meeting brief "Required functionalities", A. Compliance Database and B. Regulatory Sources).

## Why
The brief asks the compliance database to tell national, state, local planning and project-specific requirements apart, and
not to assume every requirement applies to every project. Two kinds of requirement drive most residential checks and are
not yet visible as their own registers: the zone or density code of the lot, and the estate or developer guideline.
Paul's director also wants a PDF that compares a human-made compliance guide with the system's reference.

The engine already has most of the plumbing: job details carry `zone`, `density_code`, `council`, `estate`; rules use
`applies_when` and `value_by` on those keys; rule layers are national, state, council, estate, client; compliance guides
can be council or estate guides. This work makes that a visible, sourced part of the database and adds the report.

## Part 1: regulatory category (Compliance Database + Regulatory Sources)
- Sources get a `category`, one of: `ncc` (National Construction Code / ABCB), `state_regulation` (state building
  regulations), `planning_scheme` (state planning provisions and zones, e.g. VPP), `density_code` (density codes, e.g.
  WA R-Codes, R-MD), `local_policy` (council local planning policy), `estate_guideline` (estate / developer design
  guidelines), `standard` (Australian Standards, cited only, no licensed text). Empty = uncategorised.
- Alembic 0004 adds the column. `rules/sources.json` entries get their category; the seed fills an empty category on an
  existing row from the seed (it never overwrites a category someone set), so existing databases get it.
- Sources page: category column, filter by category, category select on add/edit (rules.edit, as today).
- Rule library: filter by category (from the rule's register source; no source = uncategorised). Rule page shows it.

## Part 2: Zoning and density codes register
- Read-only page `/designguard/zoning` (tab "Zoning & density"), built from data already in the engine, no new table:
  - VIC zones from `config.ZONES` (code, full name, e.g. GRZ = General Residential Zone), WA density codes R2 to R160 and
    R-MD codes, with the R-Codes part that applies (Part B / Part C as in `rcodes_ref`).
  - Per code: number of active rules that are limited to it (`applies_when`) or set a value for it (`value_by`), with a
    link to the rule library filtered to those rules, and the source (register entry) they cite.
- Engine endpoint `GET /api/zoning` (designguard.view). Unknown or "Other" zone keeps today's behaviour (VERIFY).
- Add the missing VIC zones TZ and HCTZ (review minor M4) so VIC-A5's limits for them can be reached.

## Part 3: Estate and developer guidelines register
- Read-only page `/designguard/estates` (tab "Estates"): every estate library (files under `rules/estates/**` and
  published estate guides): estate name, developer (new optional library field `developer`), state, status
  (draft / validated / training), rule count, source, last verified. Link to the rule library filtered to that estate.
- Job Details: the estate field becomes a select of known estates for the job's state (plus "None"; keep free entry out:
  an estate with no library adds nothing). Same for council if it is free text today.
- Engine endpoint `GET /api/estates` (designguard.view).

## Part 4: Download comparison report (PDF)
- `GET /api/guides/{gid}/report.pdf` (designguard.view), built with reportlab like `reporting.py`.
- Content: title "Compliance guide check: <guide name>"; authority, state, uploaded / rows confirmed dates; R-Codes
  reference edition and whether it is verified (by, on); generated date and by whom; totals (matches, differs, source
  needed, needs judgement, decided n/m); a table of every checked value: item, sub-item, code, guide value, R-Codes value,
  clause / reference, result, reviewer decision with name and citation; a footer on every page: "First-pass check for a
  qualified reviewer, not an approval. Never read as 'compliant'." Brand colours from the web tokens (midnight, teal).
- Web: "Download report (PDF)" button on the guide page (header and Results tab), through the existing proxy (allow-list
  entry, `designguard.view`). Works before decisions are made (decisions show as "Not decided").

## Invariants (CLAUDE.md)
Never output "compliant" as a verdict; unknown zone/code/estate never turns into PASS; access checks read permissions;
browsers never call the engine; sample data only.

## Tests
Engine: category validation and seed fill; `/api/zoning` and `/api/estates` content; report PDF returns application/pdf,
contains the guide name, the totals and the disclaimer (extract text with pdfplumber), 403 without designguard.view.
Web: unit tests for new lib functions, proxy allow-list test, one e2e per new page plus the download, screenshots at
375/1440 light and dark.
