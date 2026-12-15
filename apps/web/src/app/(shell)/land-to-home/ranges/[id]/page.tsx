import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import { notFound } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import RangeEditor from "@/components/landtohome/RangeEditor";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { getRange } from "@/lib/l2h";
import { can } from "@/lib/permissions";

export const metadata = { title: "Product range · Land-to-Home · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function RangePage({ params }: { params: { id: string } }) {
  const s = await requireSession(`/land-to-home/ranges/${params.id}`);
  if (!can(s, "l2h.view")) return <NoAccess permission="l2h.view" />;
  let r;
  try {
    r = await getRange(actingUser(s), params.id);
  } catch (e) {
    console.error("Product range load failed", e);
    return <Alert severity="warning">Land-to-Home engine not reachable. Try again in a minute.</Alert>;
  }
  if (!r) notFound();
  return (
    <Box>
      <PageHeader
        eyebrow="Land-to-Home · Product range" title={r.name} subtitle={r.client || undefined}
        actions={<AppButton component={Link} href="/land-to-home/ranges" startIcon={<Icon name="back" size={18} />}>All product ranges</AppButton>}
      />
      <RangeEditor initial={r} canEdit={can(s, "l2h.edit")} canReview={can(s, "l2h.review")} meId={s.userId} />
    </Box>
  );
}
