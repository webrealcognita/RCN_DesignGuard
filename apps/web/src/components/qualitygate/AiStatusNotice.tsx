import Box from "@mui/material/Box";
import Icon from "@/components/ui/Icon";
import { aiNotice } from "@/lib/qgAi";
import type { AiStatus } from "@/lib/qgTypes";

const TONE = { off: "var(--review)", local: "var(--teal)", claude: "var(--link)" } as const;

/** One notice for where AI assist stands: not connected, a local model, or Claude with this month's spend. */
export default function AiStatusNotice({ status }: { status: AiStatus | null }) {
  const n = aiNotice(status);
  const color = TONE[n.tone];
  return (
    <Box
      role="note"
      sx={{
        display: "flex", alignItems: "flex-start", gap: 1.25, p: 1.5, borderRadius: "12px", fontSize: 13, lineHeight: 1.5,
        color: "var(--text)", bgcolor: `color-mix(in srgb, ${color} 6%, var(--surface))`,
        border: `1px solid color-mix(in srgb, ${color} 22%, transparent)`,
      }}
    >
      <Box sx={{ color, mt: "1px" }}>
        <Icon name="layers" size={18} />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Box component="span" sx={{ fontWeight: 750, color: "var(--heading)" }}>{n.title}</Box>
        <Box component="span" sx={{ display: "block", color: "var(--muted)" }}>{n.body}</Box>
      </Box>
    </Box>
  );
}
