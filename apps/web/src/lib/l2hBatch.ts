/** Estate batch input: a pasted table (CSV with a header row) as lot records for `POST /api/batch` (browser-safe). */

export const BATCH_COLUMNS = [
  "ref", "width", "depth", "facing", "front", "rear", "left", "right", "coverage", "permeable", "height", "maxStoreys",
  "budget", "bedrooms", "siteBase", "slopeRate", "fall", "contingency",
] as const;

export const BATCH_EXAMPLE = [
  BATCH_COLUMNS.join(","),
  "Lot 101 (fictional),12.5,32,N,4,3,1,1,60,20,9,2,380000,3,18000,10000,0.4,8",
  "Lot 102 (fictional),14,30,E,4.5,3,1,1,60,20,9,2,420000,4,18000,10000,0.8,8",
  "Lot 103 (fictional),10.5,28,S,4,3,0.9,0.9,60,20,9,2,350000,3,18000,10000,0.2,8",
].join("\n");

const MAX_LOTS = 200;

/** Split one CSV line (quotes allowed, `""` inside quotes). */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === "\t") { out.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** The pasted text as lot records, or a plain-sentence problem. Unknown columns are left out; blank cells are not sent. */
export function parseBatch(text: string): { ok: true; lots: Record<string, string | number>[] } | { ok: false; error: string } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { ok: false, error: "Paste a header row and at least one lot." };
  const head = cells(lines[0]);
  const known = new Set<string>(BATCH_COLUMNS);
  if (!head.includes("width") || !head.includes("depth")) return { ok: false, error: "The header row needs width and depth columns." };
  const rows = lines.slice(1);
  if (rows.length > MAX_LOTS) return { ok: false, error: `At most ${MAX_LOTS} lots at a time.` };
  const lots = rows.map((line) => {
    const v = cells(line);
    const lot: Record<string, string | number> = {};
    head.forEach((h, i) => {
      const t = v[i] ?? "";
      if (!known.has(h) || t === "") return;
      const n = Number(t.replace(/[$,]/g, ""));
      lot[h] = h === "ref" || h === "facing" || !Number.isFinite(n) ? (h === "facing" ? t.toUpperCase() : t) : n;
    });
    return lot;
  });
  return { ok: true, lots };
}
