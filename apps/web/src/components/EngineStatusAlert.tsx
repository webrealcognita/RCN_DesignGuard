import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import type { EngineStatus } from "@/lib/engine";
import { engineStatusLine } from "@/lib/engineStatusLine";

/** Connected: a quiet status line. Down or refused: a warning that says what still works. */
export default function EngineStatusAlert({ status, jobState }: { status: EngineStatus; jobState?: string }) {
  if (status.ok) {
    return (
      <Box role="status" sx={{ display: "flex", alignItems: "flex-start", gap: 1, minWidth: 0, fontSize: 13, lineHeight: 1.5, color: "var(--muted)" }}>
        <Box
          component="span"
          aria-hidden
          sx={{
            width: 8, height: 8, mt: "6px", borderRadius: "50%", flex: "none", bgcolor: "var(--pass)",
            boxShadow: "0 0 0 3px color-mix(in srgb, var(--pass) 20%, transparent)",
          }}
        />
        <Box component="span" sx={{ minWidth: 0, overflowWrap: "anywhere" }}>{engineStatusLine(status, jobState)}</Box>
      </Box>
    );
  }
  if (status.reason === "rejected") {
    return <Alert severity="warning">DesignGuard engine refused the platform&apos;s service token. Check ENGINE_SERVICE_TOKEN.</Alert>;
  }
  return (
    <Alert severity="warning">
      DesignGuard engine not reachable.{jobState ? " Job details are still available." : ""} Try again in a minute, or ask an
      administrator to check the engine.
    </Alert>
  );
}
