"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import type { KbEntry } from "@/lib/qgTypes";
import { kbCall } from "./kbCall";

/**
 * "Add to knowledge base" for a FAIL/REVIEW check or a Team Leader / QA return: the engine writes a DRAFT historical
 * error (job, check, cause and fix; never a person's name) and the entry page opens to finish it.
 */
export default function AddToKnowledge({ roundId, source, label }: {
  roundId: string;
  source: { check_id: string } | { event_id: number };
  /** What is being added, for the button's accessible name. */
  label: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    setError(null);
    const r = await kbCall<KbEntry>(`rounds/${roundId}/kb-from-check`, "POST", source);
    if (r.error !== null) {
      setError(r.error);
      setBusy(false);
      return;
    }
    router.push(`/quality-gate/knowledge/${r.data.id}`);
  };
  return (
    <Box sx={{ display: "grid", gap: 1, justifyItems: "start" }}>
      <AppButton size="small" loading={busy} onClick={() => void add()} aria-label={`Add to knowledge base: ${label}`}
        startIcon={<Icon name="rules" size={15} />}>
        Add to knowledge base
      </AppButton>
      {error && <Alert severity="error" role="alert">{error}</Alert>}
    </Box>
  );
}
