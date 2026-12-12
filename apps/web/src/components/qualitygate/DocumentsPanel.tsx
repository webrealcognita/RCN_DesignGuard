"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import FileDropZone from "@/components/ui/FileDropZone";
import Icon from "@/components/ui/Icon";
import { checkUploads, formatBytes, QG_ACCEPT, QG_LIMITS_TEXT } from "@/lib/qgFiles";
import { ago } from "@/lib/qgFormat";
import type { QgDocument } from "@/lib/qgTypes";
import Chip from "./Chip";
import { FileList } from "./inputs";
import { has, type PanelProps } from "./types";

function DocRow({ roundId, d }: { roundId: string; d: QgDocument }) {
  return (
    <Box
      component="li"
      sx={{
        display: "grid", gridTemplateColumns: "auto minmax(0, 1fr) auto", alignItems: "center", gap: 1.5, px: 1.75, py: 1.25,
        borderRadius: "12px", border: "1px solid var(--border)", bgcolor: "var(--surface)", opacity: d.superseded ? 0.6 : 1,
      }}
    >
      <Box sx={{ width: 36, height: 36, borderRadius: "10px", display: "grid", placeItems: "center", color: "var(--link)", bgcolor: "var(--teal-soft)" }}>
        <Icon name="file" size={18} />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
          <Box sx={{ fontSize: 14, fontWeight: 700, color: "var(--heading)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.filename}</Box>
          {d.superseded && <Chip>Superseded</Chip>}
        </Box>
        <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>
          {d.pages ? `${d.pages} page${d.pages === 1 ? "" : "s"} · ` : ""}{formatBytes(d.size)} · {d.uploaded_by} · <span suppressHydrationWarning>{ago(d.uploaded_at)}</span>
        </Box>
      </Box>
      <AppButton size="small" component="a" href={`/api/quality-gate/rounds/${roundId}/documents/${d.id}`} startIcon={<Icon name="download" size={15} />}
        aria-label={`Download ${d.filename}`}>
        <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>Download</Box>
      </AppButton>
    </Box>
  );
}

function Group({ title, note, docs, roundId }: { title: string; note: string; docs: QgDocument[]; roundId: string }) {
  return (
    <Box component="section" aria-label={title} sx={{ display: "grid", gap: 1.25 }}>
      <Box>
        <Box component="h3" sx={{ m: 0, fontSize: 14.5, fontWeight: 800, color: "var(--heading)" }}>{title}</Box>
        <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{note}</Box>
      </Box>
      {docs.length === 0 ? (
        <Box sx={{ fontSize: 13.5, color: "var(--muted)", px: 1.75, py: 1.5, borderRadius: "12px", border: "1px dashed var(--border-strong)" }}>None yet.</Box>
      ) : (
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1 }}>
          {docs.map((d) => <DocRow key={d.id} roundId={roundId} d={d} />)}
        </Box>
      )}
    </Box>
  );
}

/** Client markups and revised drawings; drafters upload a revised set while the round is in drafting. */
export default function DocumentsPanel({ round, perms, act }: PanelProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const canUpload = round.status === "IN_PROGRESS" && has(perms, "qg.draft");
  const originals = round.documents.filter((d) => d.kind === "ORIGINAL");
  const revised = round.documents.filter((d) => d.kind === "REVISED").sort((a, b) => Number(a.superseded) - Number(b.superseded));

  const add = (more: File[]) => {
    const next = [...files, ...more];
    const p = checkUploads(next);
    setProblem(p);
    if (!p) setFiles(next);
  };
  const send = async () => {
    if (await act.upload(files)) setFiles([]);
  };

  return (
    <Box sx={{ display: "grid", gap: 3 }}>
      <Group title="Client markups" note="As received from the client. The change register comes from these." docs={originals} roundId={round.id} />
      <Group title="Revised drawings" note="The drafted set. A new upload replaces the last set and clears the quality check." docs={revised} roundId={round.id} />
      {canUpload && (
        <Box component="section" aria-label="Upload revised drawings" sx={{ display: "grid", gap: 1.5, p: 2, borderRadius: "14px", bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}>
          <Box sx={{ fontSize: 14.5, fontWeight: 800, color: "var(--heading)" }}>Upload revised drawings</Box>
          <FileDropZone accept={QG_ACCEPT} multiple disabled={act.busy === "revisions"} onFiles={add} label="Drop the revised set here, or browse"
            inputLabel="Revised drawing files" hint={QG_LIMITS_TEXT} />
          <FileList files={files} disabled={act.busy === "revisions"} onRemove={(i) => setFiles(files.filter((_, k) => k !== i))} />
          {(problem || (act.error && act.errorPath === "revisions")) && <Alert severity="error" role="alert">{problem ?? act.error}</Alert>}
          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
            <AppButton variant="primary" disabled={files.length === 0} loading={act.busy === "revisions"} onClick={() => void send()} startIcon={<Icon name="upload" size={16} />}>
              Upload {files.length > 0 ? `${files.length} file${files.length === 1 ? "" : "s"}` : "files"}
            </AppButton>
          </Box>
        </Box>
      )}
    </Box>
  );
}
