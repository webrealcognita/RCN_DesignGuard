import "server-only";
import { NextResponse } from "next/server";
import { engineCall, engineDetail, LONG_MS } from "@/lib/designguard";
import { isReportCode } from "@/lib/dgGuides";
import type { ActingUser } from "@/lib/engine";
import type { Permission } from "@/lib/permissions";

/**
 * Allow-list for the browser-facing DesignGuard proxy. Only these engine paths are reachable; anything else
 * is 404 (unknown path) or 405 (known path, wrong method) from the web route and is never forwarded.
 */
export type ProxyRule = {
  method: string;
  pattern: RegExp;
  perm: Permission;
  kind: "json" | "binary" | "multipart";
};

const FID = "(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{8})";
const AID = "[0-9a-f]{8}";
const PID = "\\d{14}-[0-9a-f]{6}";
const GID = "[a-z0-9-]+";
const RID = "(?=[A-Za-z0-9._-]*[A-Za-z0-9])[A-Za-z0-9._-]{1,80}"; // at least one alphanumeric: no "..", "-"
const VN = "\\d{1,4}";
const RULE = `rules/${RID}/${RID}`;
const REV = "(?:[A-Z]{1,3}|current)";

const rule = (method: string, path: string, perm: Permission, kind: ProxyRule["kind"] = "json"): ProxyRule => ({
  method, pattern: new RegExp(`^${path}$`), perm, kind,
});

const VIEW = "designguard.view";
const ASSESS = "designguard.assess";
const VERIFY = "designguard.guide.verify";
const LIBRARY = "designguard.library.view";

/** Relative to `/api/projects/{pid}/`. */
export const JOB_RULES: ProxyRule[] = [
  rule("GET", "rules", VIEW),
  rule("GET", "measurements", VIEW),
  rule("PUT", "measurements", ASSESS),
  rule("GET", `files/${FID}`, VIEW, "binary"),
  rule("DELETE", `files/${FID}`, ASSESS),
  rule("GET", "report\\.pdf", VIEW, "binary"),
  rule("GET", "report\\.csv", VIEW, "binary"),
  rule("GET", `annotated/${FID}\\.pdf`, VIEW, "binary"),
  rule("POST", "actions", ASSESS),
  rule("PUT", `actions/${AID}`, ASSESS),
  rule("POST", "revisions", ASSESS),
  rule("GET", `compare/${REV}/${REV}`, VIEW),
  rule("GET", "issue", VIEW),
  rule("POST", "issue", "designguard.action.signoff"),
  rule("GET", "issue-pack\\.pdf", VIEW, "binary"),
];

/** Relative to `/api/`. */
export const GLOBAL_RULES: ProxyRule[] = [
  ...["meta", "actions", "activity", "projects"].map((p) => rule("GET", p, VIEW)),
  rule("GET", "rules", LIBRARY),
  rule("PUT", `projects/${PID}/actions/${AID}`, ASSESS),
  rule("GET", "guides", VIEW),
  rule("GET", `guides/${GID}`, VIEW),
  rule("GET", `guides/${GID}/file`, VIEW, "binary"),
  rule("GET", `guides/${GID}/report\\.pdf`, VIEW, "binary"),
  rule("POST", "guides", VERIFY, "multipart"),
  rule("POST", `guides/${GID}/edition`, VERIFY, "multipart"),
  rule("PATCH", `guides/${GID}`, VERIFY),
  rule("DELETE", `guides/${GID}`, VERIFY),
  rule("PUT", `guides/${GID}/rows`, VERIFY),
  rule("PUT", `guides/${GID}/review`, VERIFY),
  rule("POST", `guides/${GID}/compare`, VERIFY),
  rule("POST", `guides/${GID}/accept-matches`, VERIFY),
  rule("POST", `guides/${GID}/publish`, "designguard.guide.publish"),
  rule("GET", RULE, LIBRARY),
  rule("POST", `rules/${RID}`, "designguard.rules.edit"),
  rule("POST", `${RULE}/verify`, "designguard.rules.validate"),
  rule("GET", "state-guides/(ACT|NSW|NT|QLD|SA|TAS|VIC|WA)/guide\\.pdf", VIEW, "binary"),
  rule("GET", "sources", LIBRARY),
  rule("GET", `sources/${GID}`, LIBRARY),
  rule("POST", "sources", "designguard.rules.edit"),
  rule("PATCH", `sources/${GID}`, "designguard.rules.edit"),
  rule("POST", `sources/${GID}/checked`, "designguard.rules.edit"),
  rule("POST", `sources/${GID}/supersede`, "designguard.rules.validate"),
  rule("GET", "source-watch", LIBRARY),
  rule("POST", "source-watch", "designguard.rules.edit"),
  rule("POST", `sources/${GID}/watch/reviewed`, "designguard.rules.edit"),
  rule("POST", `${RULE}/versions`, "designguard.rules.edit"),
  rule("POST", `${RULE}/versions/${VN}/submit`, "designguard.rules.edit"),
  rule("POST", `${RULE}/versions/${VN}/validate`, "designguard.rules.validate"),
  rule("POST", `${RULE}/versions/${VN}/reject`, "designguard.rules.validate"),
  rule("GET", "accuracy/runs", LIBRARY),
  rule("POST", "accuracy/runs", "designguard.accuracy.run"),
  rule("GET", `accuracy/runs/${VN}`, LIBRARY),
  rule("GET", "reference/wa-rcodes", VIEW),
  rule("POST", "reference/wa-rcodes/verify", VERIFY),
];

export function matchRule(
  rules: ProxyRule[],
  method: string,
  segments: string[],
): ProxyRule | "not_found" | "method_not_allowed" {
  const path = segments.join("/");
  const onPath = rules.filter((r) => r.pattern.test(path));
  if (onPath.length === 0) return "not_found";
  return onPath.find((r) => r.method === method.toUpperCase()) ?? "method_not_allowed";
}

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

async function requestInit(req: Request, rule: ProxyRule): Promise<RequestInit> {
  const method = rule.method;
  if (!BODY_METHODS.has(method)) return { method };
  if (rule.kind === "multipart") return { method, body: await req.formData() };
  const text = await req.text();
  if (!text) return { method };
  return { method, headers: { "Content-Type": "application/json" }, body: text };
}

/** Forward one allow-listed call. Throws `EngineError` (503/504) when the engine is unreachable or slow. */
export async function forward(req: Request, user: ActingUser, enginePath: string, rule: ProxyRule): Promise<Response> {
  let path = enginePath;
  if (enginePath === "/api/activity") {
    const limit = new URL(req.url).searchParams.get("limit");
    if (limit && /^\d{1,3}$/.test(limit)) path += `?limit=${limit}`;
  }
  if (/\/guides\/[^/]+\/report\.pdf$/.test(enginePath)) {
    const q = new URL(req.url).searchParams;
    const code = q.get("code");
    const params = new URLSearchParams();
    if (code && isReportCode(code)) params.set("code", code);
    if (q.get("format") === "detailed") params.set("format", "detailed");
    if (params.toString()) path += `?${params}`;
  }
  // An accuracy run reads every demo PDF; the history list and a single run are plain reads.
  const long = rule.kind !== "json" || /\/(compare|publish)$/.test(enginePath) || (rule.method === "POST" && /\/accuracy\/runs$/.test(enginePath));
  const res = await engineCall(path, user, await requestInit(req, rule), long ? LONG_MS : undefined);
  if (!res.ok) return error(await engineDetail(res), res.status);
  if (rule.kind === "binary") {
    const headers = new Headers();
    for (const h of ["content-type", "content-disposition"]) {
      const v = res.headers.get(h);
      if (v) headers.set(h, v);
    }
    headers.set("Cache-Control", "no-store");
    return new Response(res.body, { status: res.status, headers });
  }
  return NextResponse.json(await res.json(), { status: res.status });
}
