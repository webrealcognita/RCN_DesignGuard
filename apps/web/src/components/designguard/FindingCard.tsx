"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import Dialog from "@mui/material/Dialog";
import OutlinedInput from "@mui/material/OutlinedInput";
import NextLink from "next/link";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import FactGrid from "@/components/ui/FactGrid";
import { fieldSx, FieldLabel } from "@/components/ui/fields";
import Icon from "@/components/ui/Icon";
import { cardSx } from "@/components/ui/SectionCard";
import type { DgFinding, Status } from "@/lib/dgTypes";
import StatusTag, { Tag } from "./StatusTag";

export type FindingFilter = "attention" | Status | "all";

/** "attention" = everything the engine did not pass; a status keeps just that status. */
export function filterFindings(findings: DgFinding[], filter: FindingFilter): DgFinding[] {
  if (filter === "all") return findings;
  if (filter === "attention") return findings.filter((f) => f.status !== "PASS");
  return findings.filter((f) => f.status === filter);
}

const OWNERS = ["Drafting team", "Design manager", "Reviewer"];

function TrackDialog({
  finding, open, onClose, onTrack,
}: {
  finding: DgFinding;
  open: boolean;
  onClose: () => void;
  onTrack: (fid: string, owner: string) => Promise<string | null>;
}) {
  const [owner, setOwner] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = owner.trim() !== "";

  async function submit() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const problem = await onTrack(finding.fid, owner.trim());
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      aria-labelledby={`dg-track-${finding.fid}`}
      PaperProps={{
        sx: {
          m: 2, width: "min(460px, calc(100% - 32px))", borderRadius: "16px", bgcolor: "var(--surface)", backgroundImage: "none",
          border: "1px solid var(--border)", boxShadow: "0 30px 70px rgba(7,23,28,.28)", p: { xs: 2.5, sm: 3 },
        },
      }}
    >
      <Box component="h2" id={`dg-track-${finding.fid}`} sx={{ m: 0, fontSize: 18, fontWeight: 800, color: "var(--heading)" }}>
        Create tracked action
      </Box>
      <Box component="p" sx={{ m: 0, mt: 0.75, fontSize: 14, lineHeight: 1.55, color: "var(--muted)" }}>
        {finding.fid} {finding.title} is added to the Actions board as Open, with its corrective action.
      </Box>
      <Box sx={{ mt: 2.5, display: "grid", gap: 1 }}>
        <FieldLabel htmlFor={`dg-owner-${finding.fid}`}>Owner</FieldLabel>
        <OutlinedInput
          id={`dg-owner-${finding.fid}`}
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !busy && ready && void submit()}
          placeholder="Who will fix this?" required
          inputProps={{ maxLength: 120 }}
          sx={fieldSx}
        />
        <Box sx={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.45 }}>Required. Type a name or pick a suggestion.</Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
          {OWNERS.map((o) => (
            <ButtonBase
              key={o}
              onClick={() => setOwner(o)}
              aria-pressed={owner === o}
              sx={{
                height: 30, px: 1.5, borderRadius: 999, fontSize: 13, fontWeight: 650, color: owner === o ? "var(--link)" : "var(--text)",
                bgcolor: owner === o ? "color-mix(in srgb, var(--link) 10%, transparent)" : "var(--chip)",
                boxShadow: `inset 0 0 0 1px ${owner === o ? "color-mix(in srgb, var(--link) 40%, transparent)" : "var(--border)"}`,
                "&:hover": { bgcolor: "color-mix(in srgb, var(--link) 8%, var(--chip))" },
                "&.Mui-focusVisible": { outline: "2px solid var(--teal)", outlineOffset: 2 },
              }}
            >
              {o}
            </ButtonBase>
          ))}
        </Box>
      </Box>
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      <Box sx={{ mt: 3, display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 1 }}>
        <AppButton onClick={onClose} disabled={busy}>Cancel</AppButton>
        <AppButton variant="primary" onClick={() => void submit()} loading={busy} disabled={!ready}>Create action</AppButton>
      </Box>
    </Dialog>
  );
}

function Evidence({ finding }: { finding: DgFinding }) {
  const [open, setOpen] = useState(false);
  const list = finding.evidence ?? [];
  if (list.length === 0) return null;
  const id = `dg-ev-${finding.fid}`;
  return (
    <Box>
      <ButtonBase
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={id}
        sx={{
          gap: 0.75, py: 0.5, pr: 1, borderRadius: "8px", fontSize: 13.5, fontWeight: 650, color: "var(--link)",
          "&.Mui-focusVisible": { outline: "2px solid var(--teal)", outlineOffset: 2 },
        }}
      >
        <Box sx={{ display: "grid", transition: "transform .2s var(--ease)", transform: open ? "rotate(180deg)" : "none" }}>
          <Icon name="chevronDown" size={16} strokeWidth={2.3} />
        </Box>
        Evidence ({list.length})
      </ButtonBase>
      <Collapse in={open} id={id}>
        <Box component="ul" sx={{ listStyle: "none", m: 0, mt: 1, p: 0, display: "grid", gap: 1 }}>
          {list.map((e, i) => (
            <Box
              component="li"
              key={`${e.source}-${e.page ?? ""}-${i}`}
              sx={{ p: 1.5, borderRadius: "10px", bgcolor: "var(--subtle)", border: "1px solid var(--border)", minWidth: 0 }}
            >
              <Box sx={{ fontSize: 12.5, fontWeight: 650, color: "var(--muted)", overflowWrap: "anywhere" }}>
                {e.source}
                {e.page ? ` · page ${e.page}` : ""}
              </Box>
              {e.text && <Box sx={{ mt: 0.25, fontSize: 14, color: "var(--text)", overflowWrap: "anywhere" }}>{e.text}</Box>}
            </Box>
          ))}
        </Box>
      </Collapse>
    </Box>
  );
}

const PANEL = { p: 2, borderRadius: "12px", minWidth: 0, display: "grid", gap: 0.5, alignContent: "start" } as const;
const PANEL_TITLE = { fontSize: 12.5, fontWeight: 700, letterSpacing: ".01em", color: "var(--muted)" } as const;
const PANEL_BODY = { fontSize: 14.5, lineHeight: 1.55, color: "var(--text)", overflowWrap: "anywhere" } as const;

/**
 * One finding as the engine returned it (never re-graded): status, rule, the facts a reviewer needs (required,
 * design, location, clause), why it was flagged, the corrective action, and the evidence behind it.
 */
export default function FindingCard({
  finding: f, tracked, canAssess, onTrack,
}: {
  finding: DgFinding;
  tracked: boolean;
  canAssess: boolean;
  /** Resolves with null on success or a readable message to show in the dialog. */
  onTrack: (fid: string, owner: string) => Promise<string | null>;
}) {
  const [dialog, setDialog] = useState(false);
  const tone = f.status.toLowerCase();
  const canTrack = canAssess && f.status !== "PASS" && !tracked;
  return (
    <Box
      component="article"
      aria-label={`${f.fid} ${f.title}: ${f.status}`}
      sx={{ ...cardSx, p: { xs: 2.5, sm: 3 }, borderLeft: `4px solid var(--${tone})`, display: "grid", gap: 2.5 }}
    >
      <Box sx={{ display: "grid", gap: 1 }}>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
          <StatusTag status={f.status} />
          {!f.validated && <Tag tone="neutral" title="This rule has not been validated by a reviewer, so a breach is a REVIEW, not a FAIL.">Draft rule</Tag>}
        </Box>
        <Box component="h3" sx={{ m: 0, fontSize: 17, fontWeight: 800, letterSpacing: "-.01em", lineHeight: 1.35, color: "var(--heading)", overflowWrap: "anywhere" }}>
          {`${f.fid} ${f.title}`}
        </Box>
        <Box sx={{ fontSize: 13, color: "var(--muted)", fontWeight: 550, overflowWrap: "anywhere" }}>
          {[f.layer, f.rule_id].filter(Boolean).join(" · ")}
        </Box>
      </Box>

      <FactGrid
        min={180}
        items={[
          { label: "Required", value: f.requirement || "Not stated" },
          { label: "Design", value: f.actual || "Not found" },
          { label: "Location", value: f.location || "Not located" },
          { label: "Clause", value: f.clause || "Not stated" },
        ]}
      />

      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: 1.5, alignItems: "start" }}>
        <Box sx={{ ...PANEL, bgcolor: "var(--subtle)", border: "1px solid var(--border)" }}>
          <Box sx={PANEL_TITLE}>Why it was flagged</Box>
          <Box sx={PANEL_BODY}>{f.explanation}</Box>
        </Box>
        <Box
          sx={{
            ...PANEL, bgcolor: "var(--teal-soft)",
            border: "1px solid color-mix(in srgb, var(--link) 22%, transparent)",
          }}
        >
          <Box sx={{ ...PANEL_TITLE, color: "var(--link)" }}>Corrective action</Box>
          <Box sx={PANEL_BODY}>{f.corrective_action}</Box>
        </Box>
      </Box>

      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 1.5 }}>
        <Box sx={{ minWidth: 0, flex: "1 1 240px" }}>
          <Evidence finding={f} />
        </Box>
        {canTrack && (
          <AppButton size="small" onClick={() => setDialog(true)} startIcon={<Icon name="layers" size={16} />}>
            Create tracked action
          </AppButton>
        )}
        {tracked && f.status !== "PASS" && (
          <Box
            component={NextLink}
            href="/designguard/actions"
            sx={{
              display: "inline-flex", alignItems: "center", gap: 0.75, height: 36, fontSize: 13.5, fontWeight: 650, color: "var(--pass)",
              textDecoration: "none", "&:hover": { textDecoration: "underline" },
            }}
          >
            <Icon name="checkCircle" size={18} strokeWidth={2.1} />
            Tracked on Actions board
          </Box>
        )}
      </Box>
      {canTrack && <TrackDialog finding={f} open={dialog} onClose={() => setDialog(false)} onTrack={onTrack} />}
    </Box>
  );
}
