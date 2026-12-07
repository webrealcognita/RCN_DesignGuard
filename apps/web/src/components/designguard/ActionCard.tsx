"use client";

import Box from "@mui/material/Box";
import MenuItem from "@mui/material/MenuItem";
import OutlinedInput from "@mui/material/OutlinedInput";
import Select from "@mui/material/Select";
import NextLink from "next/link";
import { useEffect, useState } from "react";
import Icon from "@/components/ui/Icon";
import { fieldSx, menuProps } from "@/components/ui/fields";
import { cardSx } from "@/components/ui/SectionCard";
import { stagesFor } from "@/lib/dgActions";
import type { ActionStage, DgAction } from "@/lib/dgTypes";
import StatusTag from "./StatusTag";

export type ActionPatch = { status: ActionStage; owner?: string };

const compactField = { ...fieldSx, height: 36, fontSize: 14, borderRadius: "10px" };
const label = { fontSize: 12, fontWeight: 600, color: "var(--muted)", lineHeight: 1.4 } as const;

/** One tracked action: finding tag, rule, job link, corrective action, owner and stage controls. */
export default function ActionCard({
  action, jobRef, canAssess, canSignoff, onMove,
}: {
  action: DgAction;
  jobRef?: string | null;
  canAssess: boolean;
  canSignoff: boolean;
  /** Resolves with a readable error, or null once the engine has accepted the change. */
  onMove: (action: DgAction, patch: ActionPatch) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState(action.owner);
  useEffect(() => setOwner(action.owner), [action.owner]);

  const closed = action.status === "Closed";
  // Re-saving a Closed action's owner is a sign-off update, so it needs the same permission as closing.
  const canEdit = canAssess && (!closed || canSignoff);
  const stages = stagesFor(canSignoff);
  if (!stages.includes(action.status)) stages.push(action.status);

  async function move(patch: ActionPatch) {
    setBusy(true);
    await onMove(action, patch);
    setBusy(false);
  }

  function saveOwner() {
    const next = owner.trim();
    if (!next || next === action.owner) {
      setOwner(action.owner);
      return;
    }
    void move({ status: action.status, owner: next });
  }

  return (
    <Box
      component="article"
      aria-label={`${action.rule_id}: ${action.title}`}
      aria-busy={busy}
      data-action-id={action.id}
      sx={{ ...cardSx, boxShadow: "none", display: "grid", gap: 1.5, p: 2, alignContent: "start", opacity: busy ? 0.75 : 1, transition: "opacity .15s var(--ease)" }}
    >
      <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
        <StatusTag status={action.finding_status} />
        <Box component="span" sx={{ fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 600, color: "var(--muted)", overflowWrap: "anywhere" }}>
          {action.rule_id}
        </Box>
      </Box>
      <Box component="h3" sx={{ m: 0, fontSize: 15, fontWeight: 750, lineHeight: 1.35, color: "var(--heading)", overflowWrap: "anywhere" }}>
        {action.title}
      </Box>
      {jobRef && (
        <Box
          component={NextLink}
          href={`/jobs/${jobRef}/designguard?step=results`}
          sx={{
            display: "inline-flex", alignItems: "center", gap: 0.75, width: "fit-content", maxWidth: "100%", fontSize: 13, fontWeight: 650,
            color: "var(--link)", textDecoration: "none", "&:hover": { textDecoration: "underline" },
          }}
        >
          <Icon name="folder" size={15} />
          {jobRef}
        </Box>
      )}
      {action.action && (
        <Box component="p" sx={{ m: 0, fontSize: 13.5, lineHeight: 1.5, color: "var(--text)", overflowWrap: "anywhere" }}>{action.action}</Box>
      )}
      {!canEdit && (
        <Box sx={{ fontSize: 13, color: "var(--muted)" }}>
          Owner: <Box component="span" sx={{ color: "var(--text)", fontWeight: 600 }}>{action.owner || "Not set"}</Box>
        </Box>
      )}
      {closed && action.signed_off_by && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, fontSize: 13, fontWeight: 650, color: "var(--pass)" }}>
          <Icon name="checkCircle" size={16} strokeWidth={2.1} />
          Signed off by {action.signed_off_by}
        </Box>
      )}
      {canEdit && (
        <Box sx={{ display: "grid", gap: 1.25, pt: 0.5 }}>
          <Box sx={{ display: "grid", gap: 0.5 }}>
            <Box component="label" id={`own-l-${action.id}`} htmlFor={`own-${action.id}`} sx={label}>Owner</Box>
            <OutlinedInput
              id={`own-${action.id}`}
              value={owner}
              disabled={busy}
              placeholder="Add an owner"
              inputProps={{ maxLength: 120 }}
              onChange={(e) => setOwner(e.target.value)}
              onBlur={saveOwner}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
              sx={compactField}
            />
          </Box>
          <Box sx={{ display: "grid", gap: 0.5 }}>
            <Box component="span" aria-hidden sx={label}>Stage</Box>
            <Select
              value={action.status}
              disabled={busy}
              onChange={(e) => void move({ status: e.target.value as ActionStage })}
              SelectDisplayProps={{ "aria-label": `Stage for ${action.rule_id}` }}
              MenuProps={menuProps}
              sx={compactField}
            >
              {stages.map((s) => (
                <MenuItem key={s} value={s} disabled={s === "Closed" && !canSignoff}>{s}</MenuItem>
              ))}
            </Select>
          </Box>
        </Box>
      )}
    </Box>
  );
}
