"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import OutlinedInput from "@mui/material/OutlinedInput";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import { fieldSx } from "@/components/ui/fields";
import FileDropZone from "@/components/ui/FileDropZone";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import { srOnly } from "@/components/ui/srOnly";
import TableScroll, { phoneOnly, smUpCell, tableSx } from "@/components/ui/TableScroll";
import { useToast } from "@/components/ui/Toast";
import { formatStamp, plural } from "@/lib/dgFormat";
import type { DgFile, DgRevision } from "@/lib/dgTypes";

type Phase = "queued" | "uploading" | "reading" | "done" | "error";
type Upload = { id: number; name: string; size: number; phase: Phase; progress: number; error?: string };

const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** POST one file with upload progress; resolves with the platform's answer (never throws). */
function send(url: string, file: File, onProgress: (f: number) => void, onSent: () => void) {
  return new Promise<{ ok: boolean; status: number; error?: string }>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.upload.onload = onSent;
    xhr.onload = () => {
      const body = xhr.response as { error?: unknown } | null;
      const ok = xhr.status >= 200 && xhr.status < 300;
      resolve({ ok, status: xhr.status, error: typeof body?.error === "string" ? body.error : ok ? undefined : `Upload failed (${xhr.status}).` });
    };
    xhr.onerror = () => resolve({ ok: false, status: 0, error: "Could not reach the platform. Check your connection and try again." });
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

function UploadRow({ u, onDismiss }: { u: Upload; onDismiss: () => void }) {
  const failed = u.phase === "error";
  const label = {
    queued: "Waiting…",
    uploading: `Uploading ${Math.round(u.progress * 100)}%`,
    reading: "Reading the drawing…",
    done: "Read",
    error: u.error ?? "Upload failed.",
  }[u.phase];
  return (
    <Box
      component="li"
      sx={{
        display: "grid", gridTemplateColumns: "auto 1fr auto", alignItems: "center", columnGap: 1.5, rowGap: 0.75, p: 1.5,
        borderRadius: "12px", border: "1px solid", borderColor: failed ? "var(--fail-line)" : "var(--border)",
        bgcolor: failed ? "var(--fail-bg)" : "var(--surface)",
      }}
    >
      <Box sx={{ color: failed ? "var(--fail)" : u.phase === "done" ? "var(--pass)" : "var(--link)", display: "grid" }}>
        <Icon name={failed ? "alert" : u.phase === "done" ? "checkCircle" : "file"} size={20} />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ fontSize: 14, fontWeight: 650, color: "var(--heading)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {u.name}
          <Box component="span" sx={{ ml: 1, fontWeight: 500, color: "var(--muted)", fontSize: 12.5 }}>{size(u.size)}</Box>
        </Box>
        <Box role={failed ? "alert" : undefined} sx={{ fontSize: 12.5, color: failed ? "var(--fail)" : "var(--muted)", fontWeight: failed ? 600 : 500 }}>
          {label}
        </Box>
      </Box>
      {failed ? (
        <IconButton size="small" aria-label={`Dismiss ${u.name}`} onClick={onDismiss} sx={{ color: "var(--muted)" }}>
          <Icon name="x" size={16} />
        </IconButton>
      ) : (
        <Box />
      )}
      {(u.phase === "uploading" || u.phase === "reading" || u.phase === "queued") && (
        <LinearProgress
          variant={u.phase === "uploading" ? "determinate" : "indeterminate"}
          value={u.progress * 100}
          aria-label={`${u.name}: ${label}`}
          sx={{
            gridColumn: "1 / -1", height: 4, borderRadius: 4, bgcolor: "var(--row)",
            "& .MuiLinearProgress-bar": { borderRadius: 4, background: "linear-gradient(90deg, #00A59E, #2DD67F)" },
          }}
        />
      )}
    </Box>
  );
}

function RemoveDialog({
  file, onClose, onConfirm, busy, error,
}: {
  file: DgFile | null;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
  error: string | null;
}) {
  return (
    <Dialog
      open={!!file}
      onClose={busy ? undefined : onClose}
      aria-labelledby="dg-remove-title"
      PaperProps={{
        sx: {
          m: 2, width: "min(460px, calc(100% - 32px))", borderRadius: "16px", bgcolor: "var(--surface)", backgroundImage: "none",
          border: "1px solid var(--border)", boxShadow: "0 30px 70px rgba(7,23,28,.28)", p: { xs: 2.5, sm: 3 },
        },
      }}
    >
      <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start" }}>
        <Box sx={{ width: 40, height: 40, flex: "none", borderRadius: "12px", display: "grid", placeItems: "center", color: "var(--fail)", bgcolor: "var(--fail-bg)" }}>
          <Icon name="trash" size={20} />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Box component="h2" id="dg-remove-title" sx={{ m: 0, fontSize: 18, fontWeight: 800, color: "var(--heading)" }}>
            Remove this drawing?
          </Box>
          <Box component="p" sx={{ m: 0, mt: 0.75, fontSize: 14, lineHeight: 1.55, color: "var(--muted)", overflowWrap: "anywhere" }}>
            <Box component="b" sx={{ color: "var(--text)" }}>{file?.name}</Box> and the values read from it are removed from this
            job&apos;s assessment. Re-run the assessment afterwards.
          </Box>
        </Box>
      </Box>
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      <Box sx={{ mt: 3, display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 1 }}>
        <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
        <AppButton variant="danger" onClick={onConfirm} loading={busy}>Remove drawing</AppButton>
      </Box>
    </Dialog>
  );
}

const revLabel = (r: string | undefined) => (r ?? "").replace(/^rev(ision)?\s*/i, "").trim() || "A";

function StartRevisionDialog({
  open, current, onClose, onConfirm, busy, error, note, setNote,
}: {
  open: boolean;
  current: string;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
  error: string | null;
  note: string;
  setNote: (n: string) => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      aria-labelledby="dg-revision-title"
      PaperProps={{
        sx: {
          m: 2, width: "min(460px, calc(100% - 32px))", borderRadius: "16px", bgcolor: "var(--surface)", backgroundImage: "none",
          border: "1px solid var(--border)", boxShadow: "0 30px 70px rgba(7,23,28,.28)", p: { xs: 2.5, sm: 3 },
        },
      }}
    >
      <Box component="h2" id="dg-revision-title" sx={{ m: 0, fontSize: 18, fontWeight: 800, color: "var(--heading)" }}>
        Start a new revision?
      </Box>
      <Box component="p" sx={{ m: 0, mt: 0.75, fontSize: 14, lineHeight: 1.55, color: "var(--muted)" }}>
        Revision {current} keeps its drawings and last results for comparison. The new revision starts with no drawings; manual measurements carry over.
      </Box>
      <Box sx={{ mt: 2, display: "grid", gap: 0.75 }}>
        <Box component="label" htmlFor="dg-revision-note" sx={{ fontSize: 13.5, fontWeight: 650, color: "var(--heading)" }}>Note (optional)</Box>
        <OutlinedInput
          id="dg-revision-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Client changes to the front elevation"
          inputProps={{ maxLength: 300 }} sx={fieldSx}
        />
      </Box>
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      <Box sx={{ mt: 3, display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 1 }}>
        <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
        <AppButton variant="primary" onClick={onConfirm} loading={busy}>Start new revision</AppButton>
      </Box>
    </Dialog>
  );
}

function EarlierRevisions({ revisions, base }: { revisions: DgRevision[]; base: string }) {
  const [open, setOpen] = useState(false);
  return (
    <SectionCard title="Earlier revisions" subtitle="Kept as a record. These drawings cannot be removed.">
      <ButtonBase
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        sx={{
          gap: 1, px: 1, py: 0.75, ml: -1, borderRadius: "8px", fontSize: 13.5, fontWeight: 650, color: "var(--link)", fontFamily: "inherit",
          "&:hover": { bgcolor: "var(--subtle)" }, "&.Mui-focusVisible": { boxShadow: "0 0 0 3px color-mix(in srgb, var(--teal) 35%, transparent)" },
        }}
      >
        <Box sx={{ display: "grid", transition: "transform .2s var(--ease)", transform: open ? "rotate(180deg)" : "none" }}>
          <Icon name="chevronDown" size={16} strokeWidth={2.2} />
        </Box>
        {open ? "Hide" : "Show"} {plural(revisions.length, "earlier revision")}
      </ButtonBase>
      <Collapse in={open} unmountOnExit>
        <Box sx={{ mt: 1.5, display: "grid", gap: 2 }}>
          {[...revisions].reverse().map((r) => (
            <Box key={r.label} sx={{ minWidth: 0, p: 2, borderRadius: "12px", bgcolor: "var(--subtle)", border: "1px solid var(--border)", display: "grid", gap: 1 }}>
              <Box sx={{ fontWeight: 800, color: "var(--heading)" }}>Revision {r.label}</Box>
              <Box sx={{ fontSize: 12.5, color: "var(--muted)", overflowWrap: "anywhere" }}>
                Closed {formatStamp(r.closed_at)} by {r.closed_by}{r.note ? ` · ${r.note}` : ""}
              </Box>
              {r.files.length === 0 ? (
                <Box sx={{ fontSize: 13.5, color: "var(--muted)" }}>No drawings.</Box>
              ) : (
                <Box component="ul" aria-label={`Revision ${r.label} drawings`} sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 0.5 }}>
                  {r.files.map((f) => (
                    <Box component="li" key={f.id} sx={{ fontSize: 14, minWidth: 0 }}>
                      <Box
                        component="a" href={`${base}/files/${encodeURIComponent(f.id)}`} target="_blank" rel="noopener"
                        sx={{ fontWeight: 650, color: "var(--link)", textDecoration: "none", overflowWrap: "anywhere", "&:hover": { textDecoration: "underline" } }}
                      >
                        {f.name}
                      </Box>
                      <Box component="span" sx={{ ml: 1, fontSize: 12.5, color: "var(--muted)" }}>{plural(f.pages, "page")}</Box>
                    </Box>
                  ))}
                </Box>
              )}
            </Box>
          ))}
        </Box>
      </Collapse>
    </SectionCard>
  );
}

function Warnings({ list }: { list: string[] }) {
  return (
    <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 0.5 }}>
      {list.map((w) => (
        <Box component="li" key={w} sx={{ display: "flex", gap: 0.75, fontSize: 13, color: "var(--verify)", fontWeight: 550 }}>
          <Box sx={{ pt: "2px" }}><Icon name="alert" size={15} /></Box>
          {w}
        </Box>
      ))}
    </Box>
  );
}

const num = { ...smUpCell, textAlign: "right !important", fontWeight: 600 } as const;

/** Uploaded files. On phones Pages, Values found and Warnings fold into the File cell, so nothing scrolls sideways. */
function FilesTable({ files, base, canAssess, onRemove }: { files: DgFile[]; base: string; canAssess: boolean; onRemove: (f: DgFile) => void }) {
  return (
    <TableScroll minWidth={{ xs: 0, sm: canAssess ? 720 : 640 }} label="Drawing files">
      <Box component="table" sx={tableSx}>
        <thead>
          <tr>
            <th scope="col">File</th>
            <Box component="th" scope="col" sx={num}>Pages</Box>
            <Box component="th" scope="col" sx={num}>Values found</Box>
            <Box component="th" scope="col" sx={smUpCell}>Warnings</Box>
            {canAssess && (
              <Box component="th" scope="col" sx={{ position: "relative" }}>
                <Box component="span" sx={srOnly}>Remove</Box>
              </Box>
            )}
          </tr>
        </thead>
        <tbody>
          {files.map((f) => {
            const values = Object.keys(f.measures ?? {}).length;
            const warnings = f.warnings ?? [];
            return (
              <tr key={f.id}>
                <td>
                  <Box sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", minWidth: 0 }}>
                    <Box
                      sx={{
                        flex: "none", width: 36, height: 36, borderRadius: "10px", display: "grid", placeItems: "center",
                        fontSize: 10.5, fontWeight: 800, letterSpacing: ".04em", color: "var(--link)", bgcolor: "var(--teal-soft)",
                        boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--link) 20%, transparent)",
                      }}
                    >
                      {(f.type || f.name.split(".").pop() || "").toUpperCase().slice(0, 3)}
                    </Box>
                    <Box sx={{ minWidth: 0, display: "grid", gap: 0.25 }}>
                      <Box
                        component="a"
                        href={`${base}/files/${encodeURIComponent(f.id)}`}
                        target="_blank"
                        rel="noopener"
                        sx={{
                          fontWeight: 650, color: "var(--link)", textDecoration: "none", overflowWrap: "anywhere",
                          "&:hover": { textDecoration: "underline", color: "var(--link-hover)" },
                        }}
                      >
                        {f.name}
                      </Box>
                      <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>Uploaded {formatStamp(f.uploaded)}</Box>
                      <Box sx={{ ...phoneOnly, fontSize: 12.5, fontWeight: 600, color: "var(--text)" }}>
                        {`${plural(f.pages, "page")} · ${plural(values, "value")} found`}
                      </Box>
                      {warnings.length > 0 && <Box sx={{ ...phoneOnly, mt: 0.5 }}><Warnings list={warnings} /></Box>}
                    </Box>
                  </Box>
                </td>
                <Box component="td" sx={num}>{f.pages}</Box>
                <Box component="td" sx={num}>{values}</Box>
                <Box component="td" sx={smUpCell}>
                  {warnings.length ? <Warnings list={warnings} /> : <Box component="span" sx={{ color: "var(--muted)" }}>None</Box>}
                </Box>
                {canAssess && (
                  <Box component="td" sx={{ width: 60, textAlign: "right !important", py: "8px !important" }}>
                    <IconButton
                      aria-label={`Remove ${f.name}`}
                      title="Remove drawing"
                      onClick={() => onRemove(f)}
                      sx={{ width: 36, height: 36, borderRadius: "10px", color: "var(--muted)", "&:hover": { color: "var(--fail)", bgcolor: "var(--fail-bg)" } }}
                    >
                      <Icon name="trash" size={18} />
                    </IconButton>
                  </Box>
                )}
              </tr>
            );
          })}
        </tbody>
      </Box>
    </TableScroll>
  );
}

/** Step 2: upload the drawing package (sequential, with progress) and list what the engine read from each file. */
export default function DrawingsStep({
  jobRef, files, canAssess, onReview, revision, revisions = [],
}: {
  jobRef: string;
  files: DgFile[];
  canAssess: boolean;
  onReview: () => void;
  /** Current revision label (absent before the job has a DesignGuard project) and earlier revisions, oldest first. */
  revision?: string;
  revisions?: DgRevision[];
}) {
  const router = useRouter();
  const [toast, show] = useToast();
  const [refreshing, startRefresh] = useTransition();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [removing, setRemoving] = useState<DgFile | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startBusy, setStartBusy] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const seq = useRef(0);
  const base = `/api/jobs/${encodeURIComponent(jobRef)}/designguard`;
  const active = uploads.some((u) => u.phase === "queued" || u.phase === "uploading" || u.phase === "reading");

  // Once the refreshed file list has arrived, finished uploads leave the queue (failed ones stay until dismissed).
  useEffect(() => {
    if (!refreshing && !active) setUploads((list) => (list.some((u) => u.phase === "done") ? list.filter((u) => u.phase !== "done") : list));
  }, [refreshing, active]);

  const patch = (id: number, p: Partial<Upload>) => setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...p } : u)));

  async function upload(picked: File[]) {
    const batch = picked.map((f) => ({ file: f, id: ++seq.current }));
    setUploads((list) => [...list.filter((u) => u.phase !== "done"), ...batch.map(({ file, id }) => ({ id, name: file.name, size: file.size, phase: "queued" as Phase, progress: 0 }))]);
    const read: string[] = [];
    for (const { file, id } of batch) {
      patch(id, { phase: "uploading" });
      const r = await send(`${base}/files`, file, (progress) => patch(id, { progress }), () => patch(id, { phase: "reading", progress: 1 }));
      if (r.ok) {
        read.push(file.name);
        patch(id, { phase: "done", progress: 1 });
      } else {
        patch(id, { phase: "error", error: r.error });
      }
    }
    if (read.length) {
      show(read.length === 1 ? `Read ${read[0]}` : `Read ${read.length} drawings`);
      startRefresh(() => router.refresh());
    }
  }

  async function remove() {
    if (!removing) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      const res = await fetch(`${base}/files/${encodeURIComponent(removing.id)}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRemoveError(typeof body?.error === "string" ? body.error : `Could not remove the drawing (${res.status}).`);
        return;
      }
      show(`Removed ${removing.name}`);
      setRemoving(null);
      startRefresh(() => router.refresh());
    } catch {
      setRemoveError("Could not reach the platform. Check your connection and try again.");
    } finally {
      setRemoveBusy(false);
    }
  }

  async function startRevision() {
    setStartBusy(true);
    setStartError(null);
    try {
      const res = await fetch(`${base}/revisions`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(note.trim() ? { note: note.trim() } : {}),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStartError(typeof body?.error === "string" ? body.error : `Could not start a new revision (${res.status}).`);
        return;
      }
      show(`Revision ${body?.revision ?? ""} started`.replace("  ", " "));
      setStarting(false);
      setNote("");
      startRefresh(() => router.refresh());
    } catch {
      setStartError("Could not reach the platform. Check your connection and try again.");
    } finally {
      setStartBusy(false);
    }
  }

  const current = revLabel(revision);
  const pages = files.reduce((n, f) => n + (f.pages || 0), 0);

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      {revision !== undefined && (
        <Box
          sx={{
            display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1.5, px: 2.5, py: 1.75,
            borderRadius: "12px", bgcolor: "var(--surface)", border: "1px solid var(--border)",
          }}
        >
          <Box component="h2" sx={{ m: 0, fontSize: 16, fontWeight: 800, color: "var(--heading)" }}>
            Revision {current} <Box component="span" sx={{ color: "var(--muted)", fontWeight: 650 }}>· current</Box>
          </Box>
          {canAssess && files.length > 0 && (
            <AppButton size="small" onClick={() => { setStartError(null); setStarting(true); }} startIcon={<Icon name="layers" size={16} />}>
              Start new revision
            </AppButton>
          )}
        </Box>
      )}
      {canAssess && (
        <SectionCard
          title="Drawing package"
          subtitle="Upload PDF or DXF drawings. Text such as “FRONT SETBACK 4.5 m” or “SITE AREA 448 m²” is read with its location on the sheet. Scanned drawings without text need manual measurements."
        >
          <FileDropZone
            accept=".pdf,.dxf"
            multiple
            disabled={active}
            onFiles={(f) => void upload(f)}
            inputLabel="Upload drawings (PDF or DXF)"
            hint="PDF or DXF, up to 50 MB each. Several files upload one after another."
          />
          {uploads.length > 0 && (
            <Box component="ul" aria-label="Uploads" sx={{ listStyle: "none", m: 0, mt: 2, p: 0, display: "grid", gap: 1 }}>
              {uploads.map((u) => (
                <UploadRow key={u.id} u={u} onDismiss={() => setUploads((list) => list.filter((x) => x.id !== u.id))} />
              ))}
            </Box>
          )}
        </SectionCard>
      )}

      {files.length > 0 ? (
        <SectionCard
          title="Uploaded drawings"
          subtitle={`${plural(files.length, "file")} · ${plural(pages, "page")}`}
          actions={
            <AppButton variant="primary" size="small" onClick={onReview} endIcon={<Icon name="arrow" size={16} strokeWidth={2.2} />}>
              Review measurements
            </AppButton>
          }
        >
          <FilesTable files={files} base={base} canAssess={canAssess} onRemove={(f) => { setRemoveError(null); setRemoving(f); }} />
        </SectionCard>
      ) : (
        !canAssess && (
          <SectionCard title="Uploaded drawings">
            <EmptyState icon="folder" title="No drawings uploaded yet" body="Someone with the “Run DesignGuard assessments” permission uploads the drawing package." />
          </SectionCard>
        )
      )}

      {revisions.length > 0 && <EarlierRevisions revisions={revisions} base={base} />}

      <StartRevisionDialog
        open={starting} current={current} onClose={() => setStarting(false)} onConfirm={() => void startRevision()}
        busy={startBusy} error={startError} note={note} setNote={setNote}
      />
      <RemoveDialog file={removing} onClose={() => setRemoving(null)} onConfirm={() => void remove()} busy={removeBusy} error={removeError} />
      {toast}
    </Box>
  );
}
