import Box from "@mui/material/Box";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import NewKbEntry from "@/components/qualitygate/NewKbEntry";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/permissions";

export const metadata = { title: "New knowledge entry · Quality Gate · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function NewKbEntryPage() {
  const s = await requireSession("/quality-gate/knowledge/new");
  if (!can(s, "qg.kb.edit")) return <NoAccess permission="qg.kb.edit" />;
  return (
    <Box sx={{ minWidth: 0 }}>
      <PageHeader
        eyebrow="Knowledge base"
        title="New entry"
        subtitle="Starts as a draft. The AI reads it only after someone else reviews it."
      />
      <NewKbEntry />
    </Box>
  );
}
