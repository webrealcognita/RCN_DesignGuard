# Ready-to-use prompts (Claude Code / Antigravity)

Run from the project root. Each prompt assumes CLAUDE.md / AGENTS.md is loaded. Keep `pytest -q` green.

**1. Orientation**
> Read CLAUDE.md, run the tests and start the app. Summarise the architecture in 10 lines and list the top 5 risks you see in the code.

**2. Add test cases**
> Add 10 fictional VIC test cases to samples/test_cases.json covering setbacks, height, site coverage, missing info and conflicting info. Each needs expected statuses. Make all tests pass without weakening the status invariants.

**3. Authentication + roles**
> Add Microsoft Entra ID (OIDC) login with roles drafter, reviewer, admin. Keep a dev-mode bypass behind an env flag that only works on 127.0.0.1. Add an audit log table for assessments and rule changes.

**4. Database**
> Replace app/storage.py with PostgreSQL via SQLAlchemy + Alembic (projects, files, measurements, assessments, findings, rules, rule_versions). Keep the API contract unchanged. Use SQLite for tests.

**5. Rule governance**
> Build a rule library screen: list rules by layer, edit drafts, and a reviewer-only "validate" action recording validated_by, validated_on and version. Only validated rules may produce FAIL. Add tests.

**6. AI candidate rules from guidelines**
> Add an endpoint that takes an estate design-guideline PDF, calls the Claude API to extract candidate rules in our JSON schema with page citations, and saves them as validated:false drafts for reviewer approval. Never auto-validate. Add a review UI showing each candidate next to its source text.

**7. Geometry extraction**
> Extend extraction to read DXF DIMENSION entities and closed polylines (lot boundary, building footprint) and compute setbacks and areas from geometry. Flag disagreements between geometry and text labels as conflicts.

**8. Revision comparison**
> Add drawing revisions per project. Compare two revisions' extracted measurements and findings, and report changes that affect compliance (new FAIL, resolved FAIL, changed values).

**9. Workflow integration**
> Turn each FAIL/REVIEW/VERIFY finding into a tracked action (owner, status, resolution note, sign-off). Add an outbound webhook so our job-tracking system and Teams can receive new and resolved actions.
