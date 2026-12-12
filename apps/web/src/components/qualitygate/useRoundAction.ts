"use client";

import { useCallback, useState } from "react";
import type { RoundDetail } from "@/lib/qgTypes";

const isRound = (x: unknown): x is RoundDetail =>
  !!x && typeof x === "object" && typeof (x as RoundDetail).id === "string" && Array.isArray((x as RoundDetail).tasks);

/**
 * Calls one round action through the web proxy and hands the updated round to `onRound`.
 * Engine messages come back as `error` (plain sentences), shown where the action was taken.
 */
export function useRoundAction(id: string, onRound: (r: RoundDetail) => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setErrorState] = useState<string | null>(null);
  /** The action path the error came from, so only the place that ran it shows the message. */
  const [errorPath, setErrorPath] = useState<string | null>(null);
  const setError = useCallback((msg: string | null, path: string | null = null) => {
    setErrorState(msg);
    setErrorPath(msg ? path : null);
  }, []);

  /** `tag` names the action for `busy`/`errorPath` when one path serves several buttons (ai/stop by kind). */
  const run = useCallback(
    async (path: string, body?: unknown, method = "POST", tag = path): Promise<RoundDetail | null> => {
      setBusy(tag);
      setError(null);
      try {
        const res = await fetch(`/api/quality-gate/rounds/${id}${path ? `/${path}` : ""}`, {
          method,
          headers: body === undefined ? undefined : { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        const out = (await res.json().catch(() => ({}))) as unknown;
        if (!res.ok) {
          setError((out as { error?: string }).error ?? "That did not work. Try again.", tag);
          return null;
        }
        if (isRound(out)) {
          onRound(out);
          return out;
        }
        const fresh = await fetch(`/api/quality-gate/rounds/${id}`).then((r) => r.json()).catch(() => null);
        if (isRound(fresh)) onRound(fresh);
        return isRound(fresh) ? fresh : null;
      } catch {
        setError("Quality Gate could not be reached. Check the connection and try again.", tag);
        return null;
      } finally {
        setBusy(null);
      }
    },
    [id, onRound, setError],
  );

  /** Multipart upload of revised drawings (its own route, not the JSON proxy). */
  const upload = useCallback(
    async (files: File[]): Promise<boolean> => {
      setBusy("revisions");
      setError(null);
      const form = new FormData();
      for (const f of files) form.append("files", f);
      try {
        const res = await fetch(`/api/quality-gate/revisions/${id}`, { method: "POST", body: form });
        const out = (await res.json().catch(() => ({}))) as unknown;
        if (!res.ok || !isRound(out)) {
          setError((out as { error?: string }).error ?? "The revised drawings could not be uploaded.", "revisions");
          return false;
        }
        onRound(out);
        return true;
      } catch {
        setError("The revised drawings could not be uploaded. Check the connection and try again.", "revisions");
        return false;
      } finally {
        setBusy(null);
      }
    },
    [id, onRound, setError],
  );

  return { run, upload, busy, error, errorPath, setError };
}
