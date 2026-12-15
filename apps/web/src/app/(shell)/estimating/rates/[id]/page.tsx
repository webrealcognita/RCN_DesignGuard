import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import { notFound } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import LibraryEditor from "@/components/estimating/LibraryEditor";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { getLibrary, getMetaInfo } from "@/lib/est";
import { can } from "@/lib/permissions";

export const metadata = { title: "Rate library · AI Estimating · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function RateLibraryPage({ params }: { params: { id: string } }) {
  const s = await requireSession(`/estimating/rates/${params.id}`);
  if (!can(s, "est.view")) return <NoAccess permission="est.view" />;
  const user = actingUser(s);
  let lib, info;
  try {
    [lib, info] = await Promise.all([getLibrary(user, params.id), getMetaInfo(user)]);
  } catch (e) {
    console.error("Rate library load failed", e);
    return <Alert severity="warning">AI Estimating engine not reachable. Try again in a minute.</Alert>;
  }
  if (!lib) notFound();
  return (
    <Box>
      <PageHeader
        eyebrow="Rate library" title={lib.client} subtitle={lib.region || undefined}
        actions={<AppButton component={Link} href="/estimating/rates" startIcon={<Icon name="back" size={18} />}>All libraries</AppButton>}
      />
      <LibraryEditor initial={lib} rules={info.rules} canEdit={can(s, "est.edit")} canReview={can(s, "est.review")} />
    </Box>
  );
}
