# RCN Land-to-Home V4 — Design Compliance

## Run
Open the standalone HTML in a desktop browser, or unzip the developer package and run `python server.py` (Python 3.10+) from this directory, then open http://127.0.0.1:8765. Optional map services require internet access; optional V3 feasibility AI explanation requires OPENAI_API_KEY and RCN_AI_MODEL configured in the environment. The new compliance module is deterministic and does not transmit drawing attachments or call an LLM.

## Workflow
1. Create an assessment and enter the actual lot, setbacks, coverage, permeability, height and source. Add title/estate exclusion zones and confirm review. Enter the non-building impermeable area in Site allowances.
2. Add terrain and regional cost allowances where available. Go to tab 7, Floor plan review.
3. Enter the drawing name, revision, height and storeys. Attach a reference file (local image preview; PDF/CAD file name only). Enter measured component rectangles in metres using a common coordinate origin, street at top. The engine normalises to the front-left of the overall footprint. Include applicable projections; use conservative screening where component-specific rules differ. If using the selected catalogue footprint, it is a bounding rectangle, not a measured floor plan. Confirm measurements only after independently checking them.
4. Find possible fit or enter fixed left/front offsets. Optionally test mirroring where allowed. Review plan, rule comparisons, and any earthworks estimate. Auto mode searches edge-aligned candidate positions, not terrain-optimal positioning. Terrain uses the bounding platform at the chosen position, not a detailed irregular footprint earthworks design.
5. Record evidence or rationale for each manual technical checklist item; export review JSON. Save project JSON retains form inputs but not local reference file bytes; reattach on reopening. Re-run review after changes. Existing V3 project files remain compatible.

## Validation
`node test_engine.js`, `node test_terrain.js`, `node test_compliance.js`: 16 + 21 + 12 assertions. Desktop browser smoke tests: `python test_builder_ui.py /path/to/standalone.html` and `python test_compliance_ui.py /path/to/standalone.html` (Playwright + Chromium required; external HTTPS blocked in tests).

## Scope and safety
Prototype only. All statutory controls supplied by authorised users; no universal numeric defaults, automated jurisdiction selection, automatic PDF/CAD/BIM extraction, code certification or statutory approvals. Rectangular parcels and axis-aligned rectangular component unions only. Coverage and permeability are conservative screening proxies; use reviewer-defined components and verify statutory definitions. Manual checklist evidence is not approval. No automatic overlooking, shadow, daylight, garage/driveway, room-level NCC, upper-floor or structural checks. No live provider, LLM or RDMS integration testing. Real data, licensing, role-based access, rule registry and sign-off workflow required before production.

## Production roadmap
Add CAD/BIM geometry and scale-verified PDF extraction, irregular parcel polygon geometry, component- and level-specific setbacks, rule registry with jurisdiction/effective date/clause/precedence, evidence-linked automated checks, GIS/DEM connectors, developer-approved estate rules, technical reviewer redlines and RDMS version history. AI should extract candidate measurements and rules and suggest corrections; validated deterministic calculations govern findings and qualified specialists retain approval authority. Keep plan content and provider data within contractual privacy and licensing boundaries.
