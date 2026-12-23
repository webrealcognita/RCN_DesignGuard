const INPUT = "Missing/invalid ";
const RATE = "Missing/invalid rate: ";

const group = (n: number, noun: string, names: string[]) =>
  `${n} ${noun}${n === 1 ? "" : "s"} (${names.slice(0, 3).join(", ")}${n > 3 ? ` and ${n - 3} more` : ""})`;

/** Why a concept option has no price, in one readable line: missing figures are counted, everything else is kept as written. */
export function rapidIssueText(issues: string[]): string {
  const rates = issues.filter((i) => i.startsWith(RATE)).map((i) => i.slice(RATE.length));
  const inputs = issues.filter((i) => i.startsWith(INPUT) && !i.startsWith(RATE)).map((i) => i.slice(INPUT.length));
  const other = issues.filter((i) => !i.startsWith(INPUT)).map((i) => (/[.!?]$/.test(i) ? i : `${i}.`));
  const missing = [
    ...(inputs.length ? [group(inputs.length, "option input", inputs)] : []),
    ...(rates.length ? [group(rates.length, "element rate", rates)] : []),
  ];
  return [...(missing.length ? [`Not priced yet. Still to enter: ${missing.join(" and ")}.`] : []), ...other].join(" ");
}
