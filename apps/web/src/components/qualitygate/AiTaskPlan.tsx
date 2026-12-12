"use client";

import Box from "@mui/material/Box";
import { tableSx } from "@/components/ui/TableScroll";
import { dependsOn, planControls, riskChip } from "@/lib/qgAi";
import type { PlanPayload } from "@/lib/qgTypes";
import AiNotePanel from "./AiNotePanel";
import Chip from "./Chip";
import type { PanelProps } from "./types";

const cellSx = {
  "& th, & td": { fontSize: 13, px: 1.25, py: 1.25, overflowWrap: "break-word" },
  "& th:first-of-type, & td:first-of-type": { pl: 1.5 },
  "& th:last-of-type, & td:last-of-type": { pr: 1.5 },
  "& td": { bgcolor: "var(--surface)" },
} as const;

function PlanTable({ plan }: { plan: PlanPayload }) {
  return (
    <Box sx={{ overflowX: "auto", borderRadius: "10px", border: "1px solid var(--border)", scrollbarWidth: "thin" }}>
      <Box component="table" aria-label="AI task plan by change" sx={[tableSx, cellSx, { minWidth: 960 }]}>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Change</th>
            <th scope="col">Discipline</th>
            <th scope="col">Instruction</th>
            <th scope="col">Done when</th>
            <th scope="col">Depends on</th>
            <th scope="col">Risk</th>
            <th scope="col">Question</th>
          </tr>
        </thead>
        <tbody>
          {plan.tasks.map((t) => {
            const risk = riskChip(t.risk);
            return (
              <tr key={t.task_id}>
                <Box component="td" sx={{ fontWeight: 800, color: "var(--muted)", whiteSpace: "nowrap" }}>#{t.seq}</Box>
                <Box component="td" sx={{ fontWeight: 600, color: "var(--heading)", minWidth: 180 }}>{t.description}</Box>
                <td>{t.discipline}</td>
                <Box component="td" sx={{ minWidth: 200 }}>{t.action}</Box>
                <Box component="td" sx={{ minWidth: 160 }}>{t.acceptance}</Box>
                <Box component="td" sx={{ whiteSpace: "nowrap" }}>{dependsOn(t.dependencies, plan.tasks)}</Box>
                <td><Chip color={risk.color}>{risk.label}</Chip></td>
                <Box component="td" sx={{ color: t.clarification ? "var(--text)" : "var(--muted)", minWidth: 140 }}>{t.clarification || "—"}</Box>
              </tr>
            );
          })}
        </tbody>
      </Box>
    </Box>
  );
}

/**
 * AI task plan: drafting instructions, done-when tests, knock-on order, risks and scope questions per change.
 * Intake or the Team Leader asks for it; drafters read it. It never changes the register or the approved scope.
 */
export default function AiTaskPlan({ round, perms, act }: PanelProps) {
  const plan = round.ai.notes.plan?.payload;
  return (
    <AiNotePanel
      kind="plan"
      title="AI task plan"
      caption="AI suggestion — a person decides. It never changes the client-approved scope."
      generateLabel="Generate task plan"
      empty="No AI task plan yet."
      ctl={planControls(round, perms)}
      round={round}
      act={act}
    >
      {plan && (
        <>
          <PlanTable plan={plan} />
          <Box sx={{ display: "grid", gap: 0.5 }}>
            <Box component="h4" sx={{ m: 0, fontSize: 13.5, fontWeight: 800, color: "var(--heading)" }}>Questions for the client or Team Leader</Box>
            {plan.scope_questions.length === 0 ? (
              <Box sx={{ fontSize: 13, color: "var(--muted)" }}>None.</Box>
            ) : (
              <Box component="ul" sx={{ m: 0, pl: 2.25, fontSize: 13.5, lineHeight: 1.55, color: "var(--text)", overflowWrap: "anywhere" }}>
                {plan.scope_questions.map((q, i) => <li key={i}>{q}</li>)}
              </Box>
            )}
          </Box>
        </>
      )}
    </AiNotePanel>
  );
}
