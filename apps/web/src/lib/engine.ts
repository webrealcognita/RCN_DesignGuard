import "server-only";
import type { Session } from "@/lib/auth/session";

export type ActingUser = { id: string; name: string; permissions: string[] };

export function actingUser(s: Session): ActingUser {
  return { id: s.userId, name: s.name, permissions: s.permissions };
}

export function encodeActingUser(u: ActingUser): string {
  const json = JSON.stringify({ id: u.id, name: u.name, permissions: u.permissions });
  return Buffer.from(json, "utf8").toString("base64url");
}

export function engineFetch(path: string, user: ActingUser, init: RequestInit = {},
  timeoutMs = 5000,
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("X-Service-Token", process.env.ENGINE_SERVICE_TOKEN ?? "");
  headers.set("X-Acting-User", encodeActingUser(user));
  return fetch(`${process.env.DESIGNGUARD_URL}${path}`, {
    ...init,
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export type EngineStatus =
  | { ok: true; version: string; states: Record<string, { councils: number; estates: number; stateRules: boolean }> }
  | { ok: false; reason: "unreachable" | "rejected" | "error" };

type Libs = Record<string, unknown[]> | undefined;
const count = (m: Libs, k: string) => (Array.isArray(m?.[k]) ? m![k].length : 0);

export async function designguardStatus(user: ActingUser): Promise<EngineStatus> {
  let res: Response;
  try {
    res = await engineFetch("/api/meta", user);
  } catch {
    return { ok: false, reason: "unreachable" };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, reason: "rejected" };
  if (!res.ok) return { ok: false, reason: "error" };
  try {
    const meta = await res.json();
    const lib = meta.libraries ?? {};
    const councils: Libs = lib.councils;
    const estates: Libs = lib.estates;
    const configured: string[] = Array.isArray(lib.states_configured) ? lib.states_configured : [];
    const keys = new Set([...Object.keys(councils ?? {}), ...Object.keys(estates ?? {}), ...configured]);
    const states: Record<string, { councils: number; estates: number; stateRules: boolean }> = {};
    for (const k of keys) {
      states[k] = { councils: count(councils, k), estates: count(estates, k), stateRules: configured.includes(k) };
    }
    if (typeof meta.version !== "string") return { ok: false, reason: "error" };
    return { ok: true, version: meta.version, states };
  } catch {
    return { ok: false, reason: "error" };
  }
}
