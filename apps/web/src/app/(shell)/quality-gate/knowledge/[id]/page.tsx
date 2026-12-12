import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { notFound } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import KbEntryView from "@/components/qualitygate/KbEntryView";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { can } from "@/lib/permissions";
import { getKb } from "@/lib/qg";

export const metadata = { title: "Knowledge entry · Quality Gate · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function KbEntryPage({ params }: { params: { id: string } }) {
  const s = await requireSession(`/quality-gate/knowledge/${params.id}`);
  if (!can(s, "qg.view")) return <NoAccess permission="qg.view" />;
  let found: Awaited<ReturnType<typeof getKb>>;
  try {
    found = await getKb(actingUser(s), params.id);
  } catch (e) {
    console.error("Quality Gate knowledge entry load failed", e);
    return (
      <Box>
        <PageHeader eyebrow="Knowledge base" title="Knowledge entry" />
        <Alert severity="warning">Quality Gate engine not reachable. Try again in a minute.</Alert>
      </Box>
    );
  }
  if (!found) notFound();
  return <KbEntryView initial={found.entry} initialHistory={found.history} perms={s.permissions} userId={s.userId} userName={s.name} />;
}
