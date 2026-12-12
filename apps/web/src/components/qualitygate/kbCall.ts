"use client";

export type KbResult<T> = { data: T; error: null } | { data: null; error: string };

/** One knowledge base call through the web proxy (`/api/quality-gate/<path>`); engine messages come back as `error`. */
export async function kbCall<T>(path: string, method = "GET", body?: unknown): Promise<KbResult<T>> {
  try {
    const res = await fetch(`/api/quality-gate/${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const out = (await res.json().catch(() => ({}))) as unknown;
    if (!res.ok) return { data: null, error: (out as { error?: string }).error ?? "That did not work. Try again." };
    return { data: out as T, error: null };
  } catch {
    return { data: null, error: "Quality Gate could not be reached. Check the connection and try again." };
  }
}
