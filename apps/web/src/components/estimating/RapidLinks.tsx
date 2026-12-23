"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EstSelect, Muted, Row, useEstCall } from "@/components/estimating/shared";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import { qty } from "@/lib/estFormat";
import type { SuggestionItem } from "@/lib/estLinks";
import type { HandoverOut, RapidDetail } from "@/lib/estTypes";

type Props = {
  p: RapidDetail; canEdit: boolean; canDesignGuard: boolean;
  label: (field: string) => string; onUse: (field: string, value: number) => void;
};

/** Links out of a concept estimate: DesignGuard's drawing figures in, a chosen option out to a measured estimate. */
export default function RapidLinks({ p, canEdit, canDesignGuard, label, onUse }: Props) {
  const router = useRouter();
  const { call, busy, error } = useEstCall();
  const [items, setItems] = useState<SuggestionItem[] | null>(null);
  const [used, setUsed] = useState<string[]>([]);
  const priced = p.results.map((r, i) => ({ r, i })).filter(({ r }) => !r.issues.length);
  const [chosen, setPick] = useState("");
  // Worked out on every save: an option can gain or lose its price while the page is open.
  const pick = priced.some(({ i }) => String(i) === chosen) ? chosen : String(priced[0]?.i ?? "");

  if (!canEdit) return null;
  if (!p.job_ref) {
    return (
      <SectionCard title="Drawings and measured estimate">
        <Muted>Not linked to a job. Start a concept estimate from a job to take DesignGuard&apos;s figures and to start a measured estimate from an option.</Muted>
      </SectionCard>
    );
  }

  async function loadDg() {
    const out = await call<{ items: SuggestionItem[] }>(`rapid/${p.id}/designguard`, undefined, "POST", "dg");
    if (out) { setItems(out.items); setUsed([]); }
  }

  async function handover() {
    const out = await call<HandoverOut>(`rapid/${p.id}/handover`, { scenario: Number(pick) }, "POST", "handover");
    if (out) router.push(`/estimating/${out.estimate_id}?tab=suggestions`);
  }

  return (
    <SectionCard title="Drawings and measured estimate" subtitle={`Job ${p.job_ref}`}>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Box sx={{ display: "grid", gap: 2.5 }}>
        {canDesignGuard && (
          <Box>
            <Row>
              <AppButton onClick={loadDg} disabled={!!busy}>{busy === "dg" ? "Reading…" : "Figures from DesignGuard"}</AppButton>
              <Muted>Drawing figures for this job. Check each one; a figure goes into every option, then save.</Muted>
            </Row>
            {items && (
              <Box component="ul" sx={{ m: 0, mt: 1.5, pl: 2.5, display: "grid", gap: 1 }}>
                {items.map((it) => (
                  <li key={it.field}>
                    <Row>
                      <span><strong>{label(it.field)}: {qty(it.value)}</strong> <Muted>{it.source}. {it.reason}</Muted></span>
                      <AppButton size="small" disabled={used.includes(it.field)}
                        onClick={() => { onUse(it.field, it.value); setUsed((u) => [...u, it.field]); }}>
                        {used.includes(it.field) ? "Put in all options" : "Use in all options"}
                      </AppButton>
                    </Row>
                  </li>
                ))}
              </Box>
            )}
            {used.length > 0 && <Alert severity="info" sx={{ mt: 1.5 }}>Not saved yet: press Save and recalculate.</Alert>}
          </Box>
        )}
        <Box>
          {priced.length ? (
            <Row>
              <EstSelect id="rapid-handover" label="Option" value={pick} onChange={setPick}
                options={priced.map(({ r, i }) => ({ value: String(i), label: r.name }))} />
              <AppButton variant="primary" onClick={handover} disabled={!!busy || pick === ""}>
                {busy === "handover" ? "Starting…" : "Start the measured estimate"}
              </AppButton>
            </Row>
          ) : (
            <Muted>Price an option first (saved figures, no issues) to start the measured estimate from it.</Muted>
          )}
          <Box sx={{ mt: 1 }}><Muted>
            Uses the saved option. Its floor, walls, roof, ceiling, openings and toilets become suggestions on the job&apos;s
            master estimate (a new one is started if there is none); the estimator checks each against the drawings.
            Training concept estimates feed only training estimates.
          </Muted></Box>
        </Box>
      </Box>
    </SectionCard>
  );
}
