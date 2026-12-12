"use client";

import { useEffect } from "react";
import type { RoundDetail } from "@/lib/qgTypes";

const EVERY_MS = 5000;

/** While `active`, refetch the round every 5 s and hand it to `onRound`. The timer stops when inactive or unmounted. */
export function useAiPolling(id: string, active: boolean, onRound: (r: RoundDetail) => void) {
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const t = setInterval(async () => {
      try {
        const res = await fetch(`/api/quality-gate/rounds/${id}`);
        if (!res.ok) return;
        const out = (await res.json()) as RoundDetail;
        if (!stopped && out && typeof out.id === "string") onRound(out);
      } catch {
        /* try again on the next tick */
      }
    }, EVERY_MS);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [id, active, onRound]);
}
