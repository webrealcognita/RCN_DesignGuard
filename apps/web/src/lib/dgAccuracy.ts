/** "97.4%" for part of a whole; "—" when there is nothing to score. Never rounds up to 100% while anything is wrong. */
export function pct(part: number, whole: number): string {
  if (!whole) return "—";
  const p = Math.floor((part / whole) * 1000) / 10;
  return `${p % 1 === 0 ? p.toFixed(0) : p.toFixed(1)}%`;
}
