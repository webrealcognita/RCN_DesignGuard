import type { EngineStatus } from "@/lib/engine";

const ZERO = { councils: 0, estates: 0 };

export function engineStatusLine(s: Extract<EngineStatus, { ok: true }>, state?: string): string {
  const entries = state ? [[state, s.states[state] ?? ZERO] as const] : Object.entries(s.states);
  const parts = entries.map(([k, v]) => `${k}: ${v.councils} council libraries, ${v.estates} estate libraries`);
  return `DesignGuard engine connected · v${s.version}${parts.length ? ` · ${parts.join(" · ")}` : ""}`;
}
