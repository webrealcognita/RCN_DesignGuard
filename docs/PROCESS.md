# RCN DesignGuard — end-to-end process

## 1. Drafter workflow (what the app does today)
1. **Project** — state, suburb, address, lot, council, zone, overlays, estate, client/builder.
2. **Rules selected** — national + state + council + estate + client libraries; `applies_when` filters by zone/overlay.
3. **Drawings** — upload PDF/DXF; labelled values extracted with page + position.
4. **Measurements** — confirm extracted values, fill gaps manually; conflicts and drawing/manual mismatches flagged.
5. **Assess** — each rule → FAIL / REVIEW / VERIFY / PASS with clause, required vs design, location, explanation, action.
6. **Outputs** — PDF report, CSV, redline mark-up PDF (boxes on the drawing + summary sheet).

## 2. Engine pipeline
`extract → resolve evidence (aggregate, conflict, manual override) → derive ratios → applicability → evaluate → sort → outcome`

## 3. Rule governance lifecycle (production)
`candidate (AI or manual, with source citation) → draft → reviewer validation (named, dated) → validated (versioned, effective date) → superseded`
Only validated rules can produce FAIL. Qualified reviewers own applicability and interpretation.

## 4. Stage 1 test plan (brief section 4)
**A. Functionality** — install on a clean Windows test machine; run `pytest -q`; create project, upload PDF + DXF,
manual inputs, assessment, PDF/CSV, mark-up. Log defects in a shared tracker.
**B. Drawing assessment** — training sample + `samples/test_cases.json`; drafting leads add 10–15 fictional cases
covering setbacks, height, site coverage, missing info, conflicting info, missing details. Record expected vs actual.
**C. Reporting** — drafters score each finding: issue clear? rule cited? design value? action usable? location findable?
Confirm missing evidence always shows VERIFY.
**D. UX** — 3–5 drafters complete the flow unaided; time on task; note confusion points.
**E. Architecture** — review against section 6 below; security review before any non-sample data.

Exit criteria: all tests green, every test case classified correctly or logged, drafter feedback captured, gap list agreed.

## 5. Roadmap
| Stage | Scope | Indicative duration | Core team |
|---|---|---|---|
| 1 Evaluate prototype | Install, test A–E, code review, gap list | 2–4 weeks | 1 developer, drafting leads (part-time), Luch |
| 2 Victorian pilot | Auth, DB, rule governance UI, validated VIC library (selected councils + estates), geometry extraction, AI candidate-rule extraction | 3–5 months | 2 developers, 1 QA/BA, qualified planning/building reviewer (part-time), drafting SMEs |
| 3 Integrate | Revit/AutoCAD/Archicad export paths, revision compare, client libraries, dashboards, workflow actions | 4–6 months | + 1 CAD/BIM developer |
| 4 National | All jurisdictions, regulatory update process, production security, cross-client reporting, commercial service | 9–12+ months | Product team + regulatory content team |

Costs: estimate as team × duration at Realcognita rates, plus reviewer fees, Azure hosting and AI API usage (usage-based).
The largest ongoing cost is **validating and maintaining rule content**, not software.

## 6. Target production architecture
- **Keep:** FastAPI, layered rule JSON concept, status semantics, extraction-with-location, report structure.
- **Change:** JSON files → PostgreSQL; local files → Azure Blob (encrypted, per-client containers); add background job
  queue for extraction/AI; React or similar UI once flows stabilise.
- **Identity & security:** Microsoft Entra ID SSO, role-based access (drafter / reviewer / admin / client), audit log of
  every assessment, rule change and sign-off; tenant separation; data retention policy; Australian data residency.
- **AI layer:** LLM via API used to (a) read guideline PDFs into *draft* rules with page citations, (b) extract drawing
  data from text/vectors/images, (c) explain findings in plain language, (d) compare revisions and documents.
  Deterministic engine makes the decision; AI output is always evidence-linked and reviewable.
- **CAD/BIM:** DXF/DWG via ezdxf/ODA, IFC via IfcOpenShell, Revit/Autodesk via Autodesk Platform Services.
- **Workflow & Microsoft:** findings → tracked actions (owner, status, resolution, sign-off) pushed via webhooks to the
  job-tracking system, Planner/Teams notifications, SharePoint for issued reports, Power BI on the assessment database.

## 7. Technical assessment template (brief section 7)
1. Does it run / functions verified  2. Code & architecture assessment  3. Retain / improve / rebuild
4. Recommended technologies & AI architecture  5. Regulatory & technical resources for libraries
6. Microsoft / drafting software / workflow integration  7. Security, data governance, approvals
8. Priorities, team, costs, timeframes  9. Pilot approach with the residential drafting team
