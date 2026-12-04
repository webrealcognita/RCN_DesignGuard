# DesignGuard MVP (Step 2b) — short design

Date: 2026-12-04. Source: Bill's brief "RCN DesignGuard – Residential Design Compliance & Governance Platform"
(sections 1, 2, 4, 5); platform spec `2026-12-03-rcn-platform-design.md` §5.8 and §6 item 2.

## Intent
A working DesignGuard MVP inside RDMS Modules for an internal team demo next week. A drafter signs in, opens a job,
sets the property and rule layers, uploads drawings, checks measurements, runs the assessment, reads findings with
rule, clause, actual value, location and corrective action, downloads the report and marked-up drawing, and turns
findings into tracked actions that a reviewer signs off. After the demo, team feedback lands screen by screen.

## Goals
- Bill §1 drafter workflow end to end, in the shell, using the existing engine.
- Bill §2: layered rules (national → state → council → estate → client) visible per job; validated vs draft obvious;
  FAIL only on validated rules, REVIEW for draft rules, VERIFY for missing/conflicting evidence.
- Bill §4B demo cases: setback, height, site coverage, missing measurements, conflicting values, incorrect/missing
  details — each shown on a fictional Victorian job.
- Bill §5 workflow hook: finding → action (owner, status, resolution, reviewer sign-off).

## Non-goals (this MVP)
- Real regulatory content. Libraries stay fictional/training and are labelled so.
- AI features (guideline reading, explanations). Shown as a labelled roadmap item — needs approved provider, key and
  the shared AI gateway (platform step 4).
- Microsoft sign-in, AWS, CAD/BIM integration, OCR, revision comparison, Quality Gate screens.

## Anti-goals
- Any screen that says "compliant". Best outcome text: "No breaches found against the configured rules".
- Buttons that do nothing. Every visible control works or is not shown.
- Browser calling the engine, or access checks by role name.

## Approaches
- **A. Rebuild DesignGuard screens in RDMS Modules (chosen).** Matches the one-platform decision; screens reuse engine
  routes through server-side web routes; feedback lands incrementally. Cost: most UI work.
- B. Polish the standalone engine UI for the demo. Fastest, but it is thrown away at transfer and has no platform
  sign-in, jobs or permissions.
- C. Embed the standalone UI in an iframe. Breaks invariant 8 (browser calls engine) and the look.

## Design
- **Job assessment** (`/jobs/[ref]/designguard`), five steps: Property & rules (state from job; council, estate, client
  pickers from engine meta; preview of applicable rules by layer) → Drawings (upload, list, values read) →
  Measurements (drawing vs manual, difference flagged) → Results (outcome banner, finding cards grouped and filterable
  by FAIL/REVIEW/VERIFY/PASS) → Report (PDF, CSV, marked-up drawing).
- **Actions**: create from a finding; owner, status, resolution; sign-off needs `designguard.action.signoff` and
  records the signed-in user. Job-level list plus a cross-job actions page.
- **Rule library**: browse layers, rule detail (clause, requirement, source, validated by/on or Draft).
- **Compliance guides**: guideline PDF → rows → review → publish as draft rules; validation needs a named person.
- **DesignGuard home**: totals (jobs assessed, open FAIL/VERIFY, open actions) and recent assessments.
- **Demo pack**: seeded fictional VIC jobs with drawings per §4B case, an e2e test of the full flow, a demo script.
- Web routes under `/api/jobs/[ref]/designguard/**` and `/api/designguard/**` proxy existing engine routes with the
  service token and acting user; engine changes only where a screen needs data the engine does not yet return.

## Left to the builder
Component breakdown, exact layout within the DesignGuard look (spec §5.8), route names beyond those above.
