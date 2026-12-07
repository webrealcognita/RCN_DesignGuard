import Box from "@mui/material/Box";
import SectionCard from "@/components/ui/SectionCard";
import type { Status } from "@/lib/dgTypes";
import StatusTag from "./StatusTag";

const GRADES: { status: Status; text: string }[] = [
  { status: "FAIL", text: "A validated rule is breached and the evidence is consistent." },
  { status: "REVIEW", text: "A draft rule is breached. A reviewer decides; it is never a FAIL." },
  { status: "VERIFY", text: "Evidence is missing, undetectable or conflicting. Check it before relying on the result." },
  { status: "PASS", text: "No breach of the rule was found in the evidence provided." },
];

/** One line per grade, matching the engine's rules for when each is given. */
export default function GradingLegend() {
  return (
    <SectionCard title="How findings are graded">
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gap: 1.75 }}>
        {GRADES.map((g) => (
          <Box component="li" key={g.status} sx={{ display: "grid", gridTemplateColumns: "72px minmax(0, 1fr)", gap: 1.5, alignItems: "start" }}>
            <StatusTag status={g.status} />
            <Box sx={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--text)" }}>{g.text}</Box>
          </Box>
        ))}
      </Box>
    </SectionCard>
  );
}
