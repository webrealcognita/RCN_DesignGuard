import Alert from "@mui/material/Alert";
import type { EngineStatus } from "@/lib/engine";

export function engineStatusLine(s: Extract<EngineStatus, { ok: true }>): string {
  const parts = Object.entries(s.states).map(
    ([state, v]) => `${state}: ${v.councils} council libraries, ${v.estates} estate libraries`,
  );
  return `DesignGuard engine connected · v${s.version}${parts.length ? ` · ${parts.join(" · ")}` : ""}`;
}

export default function EngineStatusAlert({ status, jobPage }: { status: EngineStatus; jobPage?: boolean }) {
  if (status.ok) return <Alert severity="success">{engineStatusLine(status)}</Alert>;
  if (status.reason === "rejected") {
    return <Alert severity="warning">DesignGuard engine refused the platform&apos;s service token. Check ENGINE_SERVICE_TOKEN.</Alert>;
  }
  return (
    <Alert severity="warning">
      DesignGuard engine not reachable.{jobPage ? " Job details are still available." : ""}
    </Alert>
  );
}
