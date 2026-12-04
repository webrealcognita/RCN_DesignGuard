import Alert from "@mui/material/Alert";
import type { EngineStatus } from "@/lib/engine";
import { engineStatusLine } from "@/lib/engineStatusLine";

export default function EngineStatusAlert({ status, jobState }: { status: EngineStatus; jobState?: string }) {
  if (status.ok) return <Alert severity="success">{engineStatusLine(status, jobState)}</Alert>;
  if (status.reason === "rejected") {
    return <Alert severity="warning">DesignGuard engine refused the platform&apos;s service token. Check ENGINE_SERVICE_TOKEN.</Alert>;
  }
  return (
    <Alert severity="warning">
      DesignGuard engine not reachable.{jobState ? " Job details are still available." : ""}
    </Alert>
  );
}
