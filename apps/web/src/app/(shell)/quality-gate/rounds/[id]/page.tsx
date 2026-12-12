import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { notFound } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import RoundWorkspace from "@/components/qualitygate/RoundWorkspace";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import { getRound } from "@/lib/qg";
import type { RoundDetail } from "@/lib/qgTypes";

export const metadata = { title: "Markup round · Quality Gate · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function RoundPage({ params }: { params: { id: string } }) {
  const s = await requireSession(`/quality-gate/rounds/${params.id}`);
  if (!can(s, "qg.view")) return <NoAccess permission="qg.view" />;
  let round: RoundDetail | null;
  try {
    round = await getRound(actingUser(s), params.id);
  } catch (e) {
    console.error("Quality Gate round load failed", e);
    return (
      <Box>
        <PageHeader eyebrow="RCN AI Quality Gate" title="Markup round" />
        <Alert severity="warning">Quality Gate engine not reachable. Try again in a minute.</Alert>
      </Box>
    );
  }
  if (!round) notFound();
  return <RoundWorkspace initial={round} perms={s.permissions} userId={s.userId} userName={s.name} />;
}
