import Box from "@mui/material/Box";
import Icon from "@/components/ui/Icon";

/** AI status line: AI assist waits on the approved AI provider (the platform AI gateway); every check today is rule-based. */
export default function AiNotConnected({ consent }: { consent?: boolean }) {
  return (
    <Box
      role="note"
      sx={{
        display: "flex", alignItems: "flex-start", gap: 1.25, p: 1.5, borderRadius: "12px", fontSize: 13, lineHeight: 1.5,
        color: "var(--text)", bgcolor: "color-mix(in srgb, var(--review) 6%, var(--surface))",
        border: "1px solid color-mix(in srgb, var(--review) 22%, transparent)",
      }}
    >
      <Box sx={{ color: "var(--review)", mt: "1px" }}>
        <Icon name="layers" size={18} />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Box component="span" sx={{ fontWeight: 750, color: "var(--heading)" }}>AI assist: not connected</Box> — waiting on the approved AI
        provider. Scans and checks run on fixed rules{consent === undefined ? "" : consent ? "; the client's AI consent is recorded for later." : "."}
      </Box>
    </Box>
  );
}
