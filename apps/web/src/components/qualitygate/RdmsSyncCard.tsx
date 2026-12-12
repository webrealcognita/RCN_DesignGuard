"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import FactGrid from "@/components/ui/FactGrid";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { rdmsModeLabel, retryMessage } from "@/lib/qgFormat";
import type { RdmsStatus } from "@/lib/qgTypes";

/**
 * Where stopped drafting timers go: the RDMS webhook (sent as each timer stops; refused entries stay queued) or the
 * CSV export. The Team Leader can retry the queue in webhook mode and export the CSV in either mode.
 */
export default function RdmsSyncCard({ initial, canLead }: { initial: RdmsStatus | null; canLead: boolean }) {
  const [status, setStatus] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const retry = async () => {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/quality-gate/rdms/retry", { method: "POST" });
      const out = (await res.json().catch(() => ({}))) as { sent?: number; failed?: number; error?: string };
      if (!res.ok) {
        setResult({ ok: false, text: out.error ?? "The retry did not work. Try again." });
      } else {
        const failed = out.failed ?? 0;
        setResult({ ok: failed === 0, text: retryMessage(out.sent ?? 0, failed) });
      }
      const fresh = await fetch("/api/quality-gate/rdms/status").then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (fresh && typeof fresh.mode === "string") setStatus(fresh as RdmsStatus);
    } catch {
      setResult({ ok: false, text: "Quality Gate could not be reached. Check the connection and try again." });
    } finally {
      setBusy(false);
    }
  };

  const webhook = status?.mode === "webhook";
  return (
    <SectionCard title="RDMS sync" subtitle="Drafting time from stopped timers.">
      {!status ? (
        <Box sx={{ fontSize: 14, color: "var(--muted)" }}>RDMS sync status is not available right now.</Box>
      ) : (
        <Box sx={{ display: "grid", gap: 2 }}>
          <FactGrid
            min={100}
            items={[
              { label: "Mode", value: rdmsModeLabel(status.mode) },
              { label: "Queued", value: status.pending },
              { label: "Failing", value: <Box component="span" sx={{ color: status.failing > 0 ? "var(--verify)" : "inherit" }}>{status.failing}</Box> },
            ]}
          />
          <Box sx={{ fontSize: 13, lineHeight: 1.5, color: "var(--muted)" }}>
            {webhook
              ? "Each entry is sent to RDMS when its timer stops. Entries RDMS did not accept stay queued until a retry."
              : "Queued entries wait for the CSV export. Exported entries are marked."}
          </Box>
          {result && <Alert severity={result.ok ? "success" : "warning"} role="status">{result.text}</Alert>}
          {canLead && (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
              {webhook && (
                <AppButton size="small" loading={busy} onClick={() => void retry()} startIcon={<Icon name="upload" size={15} />}>
                  Retry sending
                </AppButton>
              )}
              <AppButton size="small" component="a" href="/api/quality-gate/rdms/export.csv" startIcon={<Icon name="download" size={15} />}>
                Export RDMS CSV
              </AppButton>
            </Box>
          )}
        </Box>
      )}
    </SectionCard>
  );
}
