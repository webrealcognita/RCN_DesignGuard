# DesignGuard compliance database upgrade — design

Date: 2026-12-10. Approved by Paul ("go"). Meeting Phase 1 / Development Phase 2.

## Why
The 2026-12-07/10 source checks found DesignGuard's WA reference values were taken from a superseded R-Codes edition and VIC-A5 used one site-coverage value for every zone. The system had no way to record which edition a rule came from, when it was last checked, or to flag rules whose source was replaced. The meeting plan asks for a maintained compliance database with sources, versions, verification dates and an admin module.

## Goals
1. Source register: official documents with edition and status (current / superseded).
2. Rule metadata: source, edition, last verified; rules restricted by building class and building type.
3. Admin through the existing rule-version workflow: add a rule, edit, archive, re-verify. Draft → reviewed → validated, validator ≠ author, full history, activity log.
4. Stale protection: a rule whose source is superseded or that has not been verified within the limit is treated as a draft rule (breach → REVIEW), with the reason shown.
5. Zone-dependent values (`value_by`), so VIC-A5 can carry 60/65/70 % by zone.
6. First real content: VIC-A5 by zone, two VIC clause references, VIC street setback, WA reference values to the April 2026 edition.

## Non-goals
AI; human-assessment upload (next feature); moving the rule libraries into the database; other states' content; storing the official PDFs.

## Anti-goals (failure even if it works)
- Any path that turns an unknown into PASS: unknown zone for a `value_by` rule, unknown building class/type, a stale rule.
- Any way for one person to author and validate the same content.
- Invented regulatory values, clause numbers, dates or URLs.
- Gate 2 false passes > 0.

## Approach (chosen: overlay + register)
Keep the library JSON files as the base; everything new lives in the database and the existing `rule_versions` overlay. Alternatives rejected: move all rules into DB tables (≈2× work, migration risk); edit JSON only (no admin module).

## Design

### 1. Source register (engine)
- Alembic `0003`: table `designguard.sources`: `id` text PK (slug, `^[a-z0-9][a-z0-9-]{1,79}$`), `title`, `issuer`, `jurisdiction` (`national` or a state code), `edition`, `published_on` date null, `in_force_from` date null, `url` text null, `status` (`current` | `superseded`), `superseded_by` text null (FK-ish to another id, checked in code), `notes`, `checked_on` date null, `checked_by` text null, `created_at/by`, `updated_at/by`.
- `app/sources.py`: `list_sources()`, `get(id)`, `create(data, by)`, `update(id, changes, by)`, `mark_checked(id, by)`, `supersede(id, by, superseded_by, note)`. Validation errors → ValueError (422); unknown → LookupError (404). Every write recorded with `activity.record`.
- Seed: `rules/sources.json`; on engine start insert ids that are missing (never overwrite DB edits). Seed only documents verified this week (see §6); URL left empty unless confirmed from the document itself or an existing repo link — never guessed.
- Permissions: create/update/mark_checked need `designguard.rules.edit`; `supersede` needs `designguard.rules.validate`.

### 2. Rule metadata and new editable fields
- `rule_versions.EDITABLE` gains: `source_id` (must exist in the register), `edition` (text ≤200), `applies_when` (dict of list[str]; keys limited to project fields), `value_by` (see §4), `archived` (bool). Existing validation style kept.
- Rule fields shown/returned: `source_id`, `source` (title + edition + status joined from the register), `edition`, `last_verified_on`, `last_verified_by`, `stale` (bool), `stale_reason`.
- `last_verified_on` = latest of the live version's `validated_on` and its re-verification date (§3).

### 3. Admin actions (engine API + web)
- **Add a rule:** `POST` creates version 1 of a new `rule_id` inside an existing library. Required: `id` (unique across all loaded rules, `^[A-Z0-9][A-Z0-9-]{1,39}$`), `title`, `type` ∈ {`min`, `max`, `text_present`}, `measure` (from `MEASURES`) for min/max, `value` (finite number) or `value_by`, `clause`, `source_id`, `corrective_action`, `severity`, optional `applies_when`, change note. It is a draft (`validated: false`) until validated through the normal flow. The loader adds DB-only rules to their library (live validated version, else open version).
- **Archive:** a version with `archived: true` (normal propose → submit → validate). Archived rules are not applied to projects; libraries list them as archived; history kept.
- **Re-verify:** `POST …/verify` with a note, by a user with `designguard.rules.validate`, on a rule that has a live validated version and a `source_id` whose source is `current`: records `verified_on`/`verified_by` (new nullable columns on `rule_versions`, plus a `verify` log entry). It does not change content. Library-file rules with no live version are validated the normal way (propose a change, a different person validates).
- All review actions keep `expected_log` (409 on stale pages).

### 4. Zone-dependent values (`value_by`)
- Rule field `value_by: {"key": "zone", "values": {"NRZ*": 60, "TZ*": 60, "GRZ*": 65, ...}}` (patterns use the existing `applies_when` matching: exact or trailing `*`, case-insensitive).
- In `engine.assess`, before evaluating, the value is resolved from the project. No match or project value empty → finding `VERIFY`, explanation "The limit depends on the <key>; set the <key> in the job details", action "Set the <key>". Never PASS.
- `value` and `value_by` are mutually exclusive on a rule.

### 5. Building class and type; stale protection
- Project details gain `building_class` (NCC class: `1a 1b 2 3 4 5 6 7a 7b 8 9a 9b 9c 10a 10b 10c`) and `building_type` (`single-dwelling`, `small-second-dwelling`, `two-or-more-dwellings`, `other`). Engine `meta` exposes both lists; web Details step gets two selects and shows them in the summary.
- `applies_when` keys `building_class` / `building_type`: when the project value is empty, the rule **still applies** (conservative; unknown never removes a check). Existing keys keep current behaviour.
- **Stale:** a rule is stale when it is validated (file or version), its library status is not `training`, and (its source is `superseded`) or (`last_verified_on` is empty or older than `DG_RULE_VERIFY_MAX_DAYS`, default 365). A stale rule is evaluated exactly as a draft rule (breach → REVIEW) and the finding explanation adds the reason ("Source X was replaced by Y" / "Not verified since <date>"). Training libraries are exempt so the demo and Gate 2 stay stable.

### 6. First content (Paul's ruling at "go": drafts for a qualified reviewer)
VIC library is `draft`, so content changes go straight into the library files in git (reviewable diff); the rules stay draft (breach → REVIEW) until a reviewer validates them in the app. Values only from the official PDFs in `RCN_DesignGuard/docs/articles` (read-only, never copied into the repo), with page/clause cited:
- **VIC-A5** → `value_by` zone: NRZ/TZ 60, GRZ 65, RGZ/MUZ/HCTZ 70 (VPP 54.02-5 Standard A2-5, Table A2-5; Building Regulations 2018 r 76(2)). Clause reference updated.
- **VIC-A6, VIC-A10** clause references updated to the current numbering (values unchanged).
- **New VIC street setback rule** from Standard A2-1 (vpp_54_02.pdf) / r 74, expressed only as faithfully as existing measures allow; cases that need data DesignGuard does not have become VERIFY with a clear request. No invented values.
- **`rules/reference/wa_rcodes_vol1.json`** items updated to R-Codes Volume 1, Version 3, 10 April 2026 (Part B now single houses R40 and below), `edition` updated, `verified_*` left null for the reviewer.
- `rules/sources.json` seed: R-Codes V1 10 Apr 2026 (current), R-Codes V1 Aug 2023 (superseded by it), VPP 54 and 55 parent and sub-clauses with the dates/amendments printed on them, Building Regulations 2018 Authorised Version 032 (to 27 Oct 2026). Rules in VIC and the WA reference get `source_id`.
- Gate 2 and `samples/test_cases.json`: update expectations that change because of the intended content (A1-0103-26 GRZ 64 % → PASS; TC-07 likewise; jobs with no zone → VERIFY on VIC-A5). False passes must stay 0.

### 7. Web
- Rules area: library table shows source/edition, last verified, a `Stale` / `Archived` tag; filter by state and status.
- Rule page: new fields in the edit form (source select, edition, applies_when, value_by rows, archive toggle), source panel with link and status, "Re-verify" button (validate permission) with note.
- "New rule" form on the library page (edit permission).
- New **Sources** page (`/designguard/sources`, tab beside Rules/Accuracy): list, add, edit, mark checked, mark superseded (validate permission). Proxy allow-list entries for the new engine routes; long timeout not needed.
- Responsive at 375/768/1024/1440 as the other DesignGuard pages; never the word "compliant".

## Left to the builder
Exact route paths (follow existing `/api/rules/...` style), component split, table/column names beyond those listed, test names.

## Tests (must stay green)
Engine pytest (new: sources CRUD/permissions/seed idempotent, new rule, archive, verify, stale paths, value_by incl. unknown zone → VERIFY, building class unknown → applies); web unit + typecheck + lint + build; Playwright designguard (new: add rule → validate by second user; sources page; stale tag); Gate 2: 0 false passes.
