import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import { notFound } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import RapidEditor from "@/components/estimating/RapidEditor";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { getMetaInfo, getRapid } from "@/lib/est";
import { can } from "@/lib/permissions";

export const metadata = { title: "Concept estimate · AI Rapid Estimate · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function RapidPage({ params }: { params: { id: string } }) {
  const s = await requireSession(`/rapid-estimate/${params.id}`);
  if (!can(s, "est.view")) return <NoAccess permission="est.view" />;
  const user = actingUser(s);
  let p, info;
  try {
    [p, info] = await Promise.all([getRapid(user, params.id), getMetaInfo(user)]);
  } catch (e) {
    console.error("Concept estimate load failed", e);
    return <Alert severity="warning">AI Estimating engine not reachable. Try again in a minute.</Alert>;
  }
  if (!p) notFound();
  return (
    <Box>
      <PageHeader
        eyebrow={p.job_ref ? `${p.job_ref} · Concept estimate` : "Concept estimate"} title={p.title}
        subtitle={[p.client, p.region].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            {p.job_ref && <AppButton component={Link} href={`/jobs/${p.job_ref}`} startIcon={<Icon name="back" size={18} />}>Job</AppButton>}
            <AppButton component={Link} href="/rapid-estimate" startIcon={<Icon name="layers" size={18} />}>All concept estimates</AppButton>
          </>
        }
      />
      <RapidEditor initial={p} info={info.rapid} canEdit={can(s, "est.edit")} canDesignGuard={can(s, "designguard.view")} />
    </Box>
  );
}
