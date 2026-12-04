import Box from "@mui/material/Box";
import Icon from "@/components/ui/Icon";
import { formatStamp, OUTCOME_TONE, plural } from "@/lib/dgFormat";
import type { DgResults, Outcome, Status } from "@/lib/dgTypes";
import StatusTag from "./StatusTag";

const STATUSES: Status[] = ["FAIL", "REVIEW", "VERIFY", "PASS"];
const ICON = { ACTION_REQUIRED: "xCircle", REVIEW_REQUIRED: "alert", NO_BREACHES: "checkCircle" } as const satisfies Record<Outcome, string>;

/** The engine's outcome sentence (never re-graded), rule counts, when it ran, and the four status counts. */
export default function OutcomeBanner({ results }: { results: DgResults }) {
  const tone = OUTCOME_TONE[results.outcome];
  const c = `var(--${tone})`;
  return (
    <Box
      role="status"
      sx={{
        display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 1.75, minWidth: 0,
        p: { xs: 2, sm: 2.5 }, borderRadius: "14px", bgcolor: `var(--${tone}-bg)`,
        border: `1px solid color-mix(in srgb, ${c} 26%, transparent)`,
      }}
    >
      <Box
        sx={{
          width: 40, height: 40, borderRadius: "12px", display: "grid", placeItems: "center", flex: "none", alignSelf: "flex-start",
          color: c, bgcolor: "var(--surface)", boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c} 30%, transparent)`,
        }}
      >
        <Icon name={ICON[results.outcome]} size={22} strokeWidth={2.1} />
      </Box>
      <Box sx={{ flex: "1 1 200px", minWidth: 0 }}>
        <Box sx={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.45, color: "var(--heading)" }}>{results.outcome_text}</Box>
        <Box sx={{ mt: 0.5, fontSize: 13, color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
          {`${plural(results.rules_applied, "rule")} checked (${results.rules_validated} validated, ${results.rules_draft} draft) · assessed ${formatStamp(results.assessed_at)}`}
        </Box>
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, flex: "none", maxWidth: "100%" }}>
        {STATUSES.map((s) => (
          <StatusTag key={s} status={s} count={results.summary[s] ?? 0} />
        ))}
      </Box>
    </Box>
  );
}
