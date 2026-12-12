"use client";

import { useEffect, type MutableRefObject } from "react";
import type { RoundDetail } from "@/lib/qgTypes";

const EVERY_MS = 5000;

/**
 * While `active`, refetch the round every 5 s and hand it to `onRound`. The timer stops when inactive or unmounted.
 * `version` counts every round update the screen applied: a poll that started before a newer update (an action
 * result) is dropped so it cannot put older state back.
 */
export function useAiPolling(
  id: string,
  active: boolean,
  onRound: (r: RoundDetail) => void,
  version: MutableRefObject<number>,
) {
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const t = setInterval(async () => {
      const startedAt = version.current;
      try {
        const res = await fetch(`/api/quality-gate/rounds/${id}`);
        if (!res.ok) return;
        const out = (await res.json()) as RoundDetail;
        if (!stopped && version.current === startedAt && out && typeof out.id === "string") onRound(out);
      } catch {
        /* try again on the next tick */
      }
    }, EVERY_MS);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [id, active, onRound, version]);
}
