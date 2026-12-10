import { expect, test } from "vitest";
import {
  buildAppliesWhen, buildingClassLabel, buildingTypeLabel, buildNewRule, buildSource, buildValueBy, diffRuleEdit, emptyNewRule, emptySource, filterRules, fmtFieldValue,
  libraryStates, rangeText, sourceChanges, sourceLine, sourceToForm, suggestSourceId, tableRowText, tableValueText, valueByToRows,
  type EditState,
} from "@/lib/dgRules";
import type { DgLibraryRule, DgMeta, DgSource, DgValueTable } from "@/lib/dgTypes";

const rule = (over: Partial<DgLibraryRule>): DgLibraryRule => ({
  id: "R", library_id: "VIC", rule_version: null, open_version: null, title: "T", layer: "state", library: "Victoria",
  library_status: "draft", library_version: 1, validated: false, validated_by: null, validated_on: null, clause: null, source: null,
  type: "max", source_id: null, source_ref: null, edition: null, last_verified_on: null, last_verified_by: null, stale: false,
  stale_reason: null, archived: null, db_only: false, value: 1, value_by: null, applies_when: null, ...over,
});

const meta = {
  states: { VIC: "Victoria", WA: "Western Australia" },
  libraries: { councils: { VIC: [{ id: "sample-city-council" }], WA: [{ id: "perth" }] }, estates: { VIC: [{ id: "riverbend" }] }, clients: [{ id: "demo" }] },
} as unknown as DgMeta;

test("fmtFieldValue shows objects, booleans and empties readably", () => {
  expect(fmtFieldValue(null)).toBe("none");
  expect(fmtFieldValue(true)).toBe("yes");
  expect(fmtFieldValue({ key: "zone", values: { "NRZ*": 60, "GRZ*": 65 } })).toBe("by zone: NRZ* 60, GRZ* 65");
  expect(fmtFieldValue({ zone: ["GRZ*", "NRZ*"], state: ["VIC"] })).toBe("zone: GRZ*, NRZ*; state: VIC");
  expect(fmtFieldValue(8.5)).toBe("8.5");
});

test("building class and type labels", () => {
  expect(buildingClassLabel("1a")).toBe("Class 1a");
  expect(buildingClassLabel("")).toBe("Not set");
  expect(buildingTypeLabel("small-second-dwelling")).toBe("Small second dwelling");
  expect(buildingTypeLabel(undefined)).toBe("Not set");
});

test("sourceLine falls back to the id", () => {
  expect(sourceLine(null, "x-1")).toBe("x-1");
  expect(sourceLine({ id: "a", title: "R-Codes", issuer: "", edition: "V3", status: "current", superseded_by: null, url: null })).toBe("R-Codes (V3)");
});

test("buildValueBy: numbers, duplicates, empty rows", () => {
  expect(buildValueBy("zone", [{ pattern: "", value: "" }])).toEqual({ none: true });
  expect(buildValueBy("zone", [{ pattern: "NRZ*", value: "60" }, { pattern: "GRZ*", value: "65" }])).toEqual({
    value_by: { key: "zone", values: { "NRZ*": 60, "GRZ*": 65 } },
  });
  expect(buildValueBy("zone", [{ pattern: "NRZ*", value: "x" }])).toEqual({ error: "The limit for NRZ* must be a number." });
  expect(buildValueBy("zone", [{ pattern: "A", value: "1" }, { pattern: "A", value: "2" }])).toEqual({ error: "A appears twice." });
  expect(buildValueBy("", [{ pattern: "A", value: "1" }])).toEqual({ error: "Choose what the limit depends on." });
  expect(valueByToRows({ key: "zone", values: { "A*": 1 } })).toEqual({ key: "zone", rows: [{ pattern: "A*", value: "1" }] });
});

test("buildAppliesWhen splits values and rejects gaps", () => {
  expect(buildAppliesWhen([{ key: "zone", values: "GRZ*, NRZ1" }])).toEqual({ applies_when: { zone: ["GRZ*", "NRZ1"] } });
  expect(buildAppliesWhen([{ key: "", values: "x" }])).toEqual({ error: "Choose a field for every condition." });
  expect(buildAppliesWhen([{ key: "zone", values: " , " }])).toEqual({ error: "Give at least one value for zone." });
  expect(buildAppliesWhen([])).toEqual({ applies_when: {} });
});

const start = (over: Partial<EditState> = {}): EditState => ({
  vals: { value: "9", title: "T", severity: "high" }, archived: false, table: null, tableVals: [], vbKey: "zone", vbRows: [], applies: [], ...over,
});

const M = { measures: { site_area_m2: { label: "Site area", unit: "m²" }, building_height_m: { label: "Building height", unit: "m" } }, derived: {} };
const TABLE: DgValueTable = { rows: [
  { when: { site_area_m2: { from: 200, upto: 250 } }, value: "0.78 * site_area_m2" },
  { when: { site_area_m2: { over: 300, upto: 900 }, building_height_m: { over: 4.5 } }, value: 8, on_breach: "VERIFY", firm: 3 },
] };

test("limit table rows read like the clause", () => {
  expect(rangeText({ from: 200, upto: 250 }, "m²")).toBe("200 to 250 m²");
  expect(rangeText({ over: 300, upto: 900 }, "m²")).toBe("over 300 up to 900 m²");
  expect(rangeText({ upto: 4.5 }, "m")).toBe("up to 4.5 m");
  expect(rangeText({ over: 1500 }, "m²")).toBe("over 1500 m²");
  expect(tableRowText(TABLE.rows[1], M)).toBe("site area over 300 up to 900 m², building height over 4.5 m");
  expect(tableValueText("0.25 * site_area_m2 + 150", "m²", M)).toBe("0.25 × site area + 150");
  expect(tableValueText(8, "m", M)).toBe("8 m");
  expect(fmtFieldValue(TABLE)).toBe("limit table: 0.78 * site_area_m2 | 8");
});

test("diffRuleEdit sends an edited limit table with numbers and formulas, keeping each row's conditions", () => {
  const s = start({ table: TABLE, tableVals: ["0.78 * site_area_m2", "8"] });
  expect(diffRuleEdit(["value_table"], s, s)).toEqual({ changes: {} });
  const out = diffRuleEdit(["value_table"], { ...s, tableVals: ["0.8 * site_area_m2", "8.5"] }, s);
  expect(out).toEqual({ changes: { value_table: { rows: [{ ...TABLE.rows[0], value: "0.8 * site_area_m2" }, { ...TABLE.rows[1], value: 8.5 }] } } });
  expect(diffRuleEdit(["value_table"], { ...s, tableVals: ["", "8"] }, s)).toEqual({ error: "Give a figure for table row 1." });
});

test("diffRuleEdit sends only changed fields, including a revert", () => {
  const editable = ["title", "value", "severity", "applies_when", "value_by", "archived"];
  expect(diffRuleEdit(editable, start(), start())).toEqual({ changes: {} });
  expect(diffRuleEdit(editable, start({ vals: { value: "9", title: "T", severity: "low" }, archived: true }), start())).toEqual({
    changes: { severity: "low", archived: true },
  });
  expect(diffRuleEdit(editable, start({ vals: { value: "x", title: "T", severity: "high" } }), start())).toEqual({ error: "Value must be a number." });
  expect(diffRuleEdit(editable, start({ applies: [{ key: "zone", values: "GRZ*" }] }), start())).toEqual({ changes: { applies_when: { zone: ["GRZ*"] } } });
});

test("diffRuleEdit: zone limits, and not both a value and zone limits", () => {
  const editable = ["value", "value_by"];
  const rows = [{ pattern: "NRZ*", value: "60" }];
  expect(diffRuleEdit(editable, start({ vbRows: rows }), start())).toEqual({ changes: { value_by: { key: "zone", values: { "NRZ*": 60 } } } });
  expect(diffRuleEdit(editable, start({ vbRows: rows, vals: { value: "5" } }), start())).toEqual({
    error: "Set either a single value or zone limits, not both.",
  });
  // unchanged rows are not resent
  expect(diffRuleEdit(editable, start({ vbRows: rows }), start({ vbRows: rows }))).toEqual({ changes: {} });
});

test("buildNewRule: required fields in order, min/max and text rules", () => {
  const f = emptyNewRule();
  expect(buildNewRule(f)).toEqual({ error: "The rule ID needs 2 to 40 capital letters, digits or hyphens, such as VIC-A2-1." });
  Object.assign(f, { id: "vic-x-1", title: "Min thing", clause: "54.02", corrective_action: "Fix", source_id: "s-1", measure: "front_setback_m", value: "6", note: "n", type: "min" });
  expect(buildNewRule(f)).toEqual({
    rule: { id: "VIC-X-1", title: "Min thing", type: "min", clause: "54.02", source_id: "s-1", corrective_action: "Fix", severity: "medium", measure: "front_setback_m", value: 6 },
    note: "n",
  });
  expect(buildNewRule({ ...f, source_id: "" })).toEqual({ error: "Choose the source this rule comes from." });
  expect(buildNewRule({ ...f, value: "" })).toEqual({ error: "The limit must be a number." });
  expect(buildNewRule({ ...f, note: " " })).toEqual({ error: "Say why you are adding this rule." });
  const t = buildNewRule({ ...f, type: "text_present", patterns: "North point\n\nScale" });
  expect(t).toMatchObject({ rule: { type: "text_present", patterns: ["North point", "Scale"] } });
  expect("rule" in t && "measure" in t.rule).toBe(false);
  expect(buildNewRule({ ...f, type: "text_present", patterns: "" })).toEqual({ error: "Enter at least one search pattern, one per line." });
  const z = buildNewRule({ ...f, limit: "value_by", vbRows: [{ pattern: "NRZ*", value: "60" }], applies: [{ key: "state", values: "VIC" }] });
  expect(z).toMatchObject({ rule: { value_by: { key: "zone", values: { "NRZ*": 60 } }, applies_when: { state: ["VIC"] } } });
  expect("rule" in z && "value" in z.rule).toBe(false);
});

test("filterRules by status, layer and state", () => {
  const states = libraryStates(meta);
  const rules = [
    rule({ id: "A", validated: true }),
    rule({ id: "B", stale: true, validated: true }),
    rule({ id: "C", archived: true }),
    rule({ id: "D", library_id: "sample-city-council", layer: "council", open_version: 2 }),
    rule({ id: "E", library_id: "perth", layer: "council" }),
    rule({ id: "F", library_id: "national", layer: "national" }),
    rule({ id: "G", library_id: "demo", layer: "client" }),
  ];
  const ids = (f: Partial<Parameters<typeof filterRules>[1]>) => filterRules(rules, { seg: "all", layer: "all", state: "all", ...f }, states).map((r) => r.id);
  expect(ids({ seg: "stale" })).toEqual(["B"]);
  expect(ids({ seg: "archived" })).toEqual(["C"]);
  expect(ids({ seg: "open" })).toEqual(["D"]);
  expect(ids({ seg: "validated" })).toEqual(["A", "B"]);
  expect(ids({ state: "VIC" })).toEqual(["A", "B", "C", "D"]);
  expect(ids({ state: "WA" })).toEqual(["E"]);
  expect(ids({ state: "national" })).toEqual(["F"]);
  expect(ids({ state: "other" })).toEqual(["G"]);
  expect(ids({ layer: "council", state: "VIC" })).toEqual(["D"]);
});

const saved: DgSource = {
  id: "s-1", title: "T", issuer: "I", jurisdiction: "VIC", edition: "E", status: "current", superseded_by: null, url: null,
  published_on: "2026-04-10", in_force_from: null, notes: "", checked_on: null, checked_by: null, created_at: "", created_by: "", updated_at: "", updated_by: "",
};

test("buildSource validates and nulls empty fields", () => {
  const f = { ...emptySource(), id: "s-1", title: "T", issuer: "I", jurisdiction: "VIC", edition: "E" };
  expect(buildSource(f, true)).toEqual({ body: { id: "s-1", title: "T", issuer: "I", jurisdiction: "VIC", edition: "E", published_on: null, in_force_from: null, url: null, notes: "" } });
  expect(buildSource({ ...f, id: "S 1" }, true)).toMatchObject({ error: expect.stringContaining("ID") });
  expect(buildSource({ ...f, url: "ftp://x" }, true)).toEqual({ error: "The link must start with http:// or https://." });
  expect(buildSource({ ...f, edition: "" }, true)).toEqual({ error: "Enter the edition." });
});

test("sourceChanges lists only edited fields; suggestSourceId slugs a title", () => {
  expect(sourceChanges(sourceToForm(saved), saved)).toEqual({});
  expect(sourceChanges({ ...sourceToForm(saved), edition: "E2", url: "https://x.test" }, saved)).toEqual({ edition: "E2", url: "https://x.test" });
  expect(suggestSourceId("R-Codes Vol 1 (2026)!")).toBe("r-codes-vol-1-2026");
});
