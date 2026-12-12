"use client";

import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cardSx, CARD_PAD } from "@/components/ui/SectionCard";
import { emptyForm, formBody, type KbForm } from "@/lib/qgKnowledge";
import { todayIso } from "@/lib/qgFormat";
import type { KbEntry } from "@/lib/qgTypes";
import { kbCall } from "./kbCall";
import KbEditor from "./KbEditor";

/** The New entry form: saves a DRAFT and opens its page. */
export default function NewKbEntry() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (f: KbForm) => {
    setBusy(true);
    setError(null);
    const r = await kbCall<KbEntry>("kb", "POST", formBody(f));
    if (r.error !== null) {
      setError(r.error);
      setBusy(false);
      return;
    }
    router.push(`/quality-gate/knowledge/${r.data.id}`);
  };
  return (
    <Box component="section" aria-label="New entry" sx={[cardSx, { p: CARD_PAD }]}>
      <KbEditor initial={emptyForm(todayIso())} submitLabel="Save draft" busy={busy} error={error}
        onSubmit={(f) => void save(f)} onCancel={() => router.push("/quality-gate/knowledge")} />
    </Box>
  );
}
