import Box from "@mui/material/Box";
import { STAGES } from "@/lib/qgSteps";

const WHAT: Record<(typeof STAGES)[number]["key"], string> = {
  intake: "Intake logs the client's markups; the scan turns redlines into a numbered change register.",
  client: "The client approves the change list through a secure link before any drafting starts.",
  drafting: "Drafters work the register, time each change and tick it with a completion note.",
  check: "Revised drawings are checked against the approved list, schedules and the client's rule pack.",
  lead: "The Team Leader approves the round for QA/QC, or returns it to drafting.",
  qa: "An independent QA/QC reviewer records evidence for every REVIEW check and signs off.",
  notify: "The client is told the work is complete; the completion report is the record.",
};

/** The seven gates as a numbered list (home page explainer). */
export default function GateSteps() {
  return (
    <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 0 }}>
      {STAGES.map((st, i) => (
        <Box
          component="li"
          key={st.key}
          sx={{ display: "grid", gridTemplateColumns: "32px minmax(0, 1fr)", columnGap: 1.75, position: "relative", pb: i === STAGES.length - 1 ? 0 : 2 }}
        >
          {i < STAGES.length - 1 && (
            <Box aria-hidden sx={{ position: "absolute", left: 15.5, top: 32, bottom: 0, width: "1px", bgcolor: "var(--border)" }} />
          )}
          <Box
            aria-hidden
            sx={{
              width: 32, height: 32, borderRadius: "10px", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 800,
              color: "var(--link)", bgcolor: "color-mix(in srgb, var(--link) 10%, var(--surface))",
              boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--link) 22%, transparent)", fontVariantNumeric: "tabular-nums",
            }}
          >
            {i + 1}
          </Box>
          <Box sx={{ minWidth: 0, pt: 0.5 }}>
            <Box sx={{ fontSize: 14, fontWeight: 750, color: "var(--heading)" }}>{st.label}</Box>
            <Box sx={{ fontSize: 13, lineHeight: 1.5, color: "var(--muted)", mt: 0.25 }}>{WHAT[st.key]}</Box>
          </Box>
        </Box>
      ))}
    </Box>
  );
}
