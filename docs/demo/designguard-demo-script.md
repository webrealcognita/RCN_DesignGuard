# DesignGuard demo script (about 10 minutes)

All rule libraries, jobs, names and drawings are fictional training data.

## Before the demo

```powershell
docker compose up -d --build                   # db, engine, web on http://127.0.0.1:3000
docker compose --profile demo run --rm demo    # seeds users + jobs, loads A1-0101-26 .. A1-0106-26 (safe to repeat)
```

Sign in with the password in `SEED_PASSWORD`: `reviewer@rcn.test` (all permissions), `drafter@rcn.test` (assess, no sign-off).

After a rehearsal, make `A1-0107-26` clean again for the live upload:

```powershell
$env:DEMO_ARGS = "--reset"; docker compose --profile demo run --rm demo; Remove-Item Env:DEMO_ARGS
```

To start all seven demo jobs over (clears A1-0101-26 .. A1-0107-26, reloads 0101 to 0106, leaves 0107 empty), use `--reset-all` instead of `--reset`.

## Walk-through

1. **Workflow (brief section 1), 2 min.** Sign in as the drafter. Open `A1-0107-26` (clean package), then **Open DesignGuard**.
   Property & rules: choose Sample City Council, Riverbend Estate, Demo Builder, zone GRZ1, **Save details** and note the rules preview.
   Drawings: upload `services/designguard/samples/demo/A1-0107-26.pdf`. Measurements: values read from the drawing, each with its source.
   Results: **Run assessment**. The outcome reads "Review required": every VIC job shows **VERIFY** for VIC-A2-1, because a council zone schedule can require a street setback over 6 m (r 74(1)) and DesignGuard has no schedule data. Everything else on this package passes. It never says "compliant".
   Report: open the PDF report.
2. **Layered, validated rules (section 2), 2 min.** On the Property & rules step show the layers (state, council, estate, client)
   and the validated/draft counts. The Victorian state rules are drafts: a breach of a draft rule is **REVIEW**, never FAIL.
   Estate, council and client rules here are training libraries treated as validated, so a breach is **FAIL**.
3. **The 4B cases (section 4B), 4 min.** Sign in as the reviewer and open each job's Results step.

   | Job | What the drawing shows | Result |
   | --- | --- | --- |
   | `A1-0101-26` setback | Front setback 4.0 m, estate minimum 4.5 m | **FAIL** RB-3.1 (validated). Council minimum 4.0 m passes. **VERIFY** VIC-A2-1: under 6 m, the state street setback depends on the abutting buildings. |
   | `A1-0102-26` height | Building height 9.6 m, council maximum 9.0 m | **FAIL** SCC-H-01 |
   | `A1-0103-26` site coverage | 320 m² on 500 m² = 64% | **FAIL** RB-2.4 (estate 55%). VIC-A5 passes: the GRZ maximum is 65% (Table A2-5). |
   | `A1-0104-26` missing measurements | No building or wall height on the drawing | **VERIFY**, never PASS |
   | `A1-0105-26` conflicting information | Site area 500 m² on one sheet, 512 m² on the other | **VERIFY** SYS-CONFLICT |
   | `A1-0106-26` design details | Ceiling 2440 mm (builder standard 2550); no labelled north point | **FAIL** DB-02, **VERIFY** DB-04 |

   For one finding show the card: rule, clause, required, design value, location on the drawing, why, corrective action.
   On `A1-0105-26` enter a manual measurement: it overrides the drawing but the difference stays flagged.
4. **Actions and AI roadmap (section 5), 2 min.** As the reviewer, create a tracked action from a FAIL finding on `A1-0101-26`
   (owner required), move it along the Actions board and close it. Only a user with sign-off permission can close it: the
   drafter is not offered Closed. Point to the AI card: "AI-assisted guideline reading - next stage, needs the AI gateway".

## What is not real yet

- Rule libraries are fictional training sets; none is a validated Victorian pilot library.
- No AI is built or called anywhere. Guideline reading is the next stage.
- Sign-in is local email and password, not Microsoft Entra ID single sign-on.
- Drawing reading is text and PDF/DXF only: no geometry, no scanned drawings (OCR).
