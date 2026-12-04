"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useRouter } from "next/navigation";
import { useState } from "react";

export type PanelFile = { id: string; name: string; pages: number };
export type PanelResults = { outcome_text: string; summary: Record<string, number> };

const STATUSES = ["FAIL", "REVIEW", "VERIFY", "PASS"] as const;

function Tag({ status, count }: { status: (typeof STATUSES)[number]; count: number }) {
  const v = status.toLowerCase();
  return (
    <Box
      component="span"
      sx={{
        px: 1.25, py: 0.5, borderRadius: 1, fontSize: 13, fontWeight: 700,
        color: `var(--${v})`, background: `var(--${v}-bg)`,
      }}
    >
      {status} {count}
    </Box>
  );
}

export default function DesignGuardPanel({
  jobRef, files, results, canAssess, loadError = false,
}: {
  jobRef: string;
  files: PanelFile[];
  results: PanelResults | null;
  canAssess: boolean;
  /** The engine answered but the job's project could not be read: never claim there are no drawings. */
  loadError?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/jobs/${encodeURIComponent(jobRef)}/designguard`;

  async function send(url: string, init: RequestInit): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(typeof body?.error === "string" ? body.error : `Request failed (${res.status}).`);
    } catch {
      setError("Could not reach the platform. Try again.");
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  function upload(input: HTMLInputElement): void {
    const file = input.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    void send(`${base}/files`, { method: "POST", body: form }).then(() => {
      input.value = "";
    });
  }

  return (
    <Box component="section" sx={{ mt: 3 }}>
      <Typography variant="h6" component="h2" fontWeight={700}>DesignGuard</Typography>
      {error && <Alert severity="error" sx={{ my: 1 }}>{error}</Alert>}
      {loadError ? (
        <Alert severity="error" sx={{ my: 1 }}>Could not load DesignGuard data. Try again shortly.</Alert>
      ) : files.length === 0 ? (
        <Typography color="text.secondary" sx={{ my: 1 }}>No drawings uploaded yet.</Typography>
      ) : (
        <Stack component="ul" sx={{ listStyle: "none", p: 0, my: 1 }} gap={0.5}>
          {files.map((f) => (
            <li key={f.id}>
              {f.name} <Typography component="span" color="text.secondary">({f.pages} {f.pages === 1 ? "page" : "pages"})</Typography>
            </li>
          ))}
        </Stack>
      )}
      {results && (
        <Box sx={{ my: 2 }}>
          <Typography fontWeight={700}>{results.outcome_text}</Typography>
          <Stack direction="row" gap={1} sx={{ mt: 1 }}>
            {STATUSES.map((s) => <Tag key={s} status={s} count={results.summary[s] ?? 0} />)}
          </Stack>
        </Box>
      )}
      {canAssess && (
        <Stack direction="row" alignItems="center" gap={2} sx={{ mt: 1 }}>
          <input
            type="file"
            accept=".pdf,.dxf"
            aria-label="Upload drawing (PDF or DXF)"
            disabled={busy}
            onChange={(e) => upload(e.currentTarget)}
          />
          <Button variant="contained" disabled={busy || files.length === 0} onClick={() => void send(`${base}/assess`, { method: "POST" })}>
            Run assessment
          </Button>
        </Stack>
      )}
    </Box>
  );
}
