import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import NewLibraryForm from "@/components/estimating/NewLibraryForm";
import Chip from "@/components/qualitygate/Chip";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { listLibraries } from "@/lib/est";
import type { RateLibrary } from "@/lib/estTypes";
import { can } from "@/lib/permissions";

export const metadata = { title: "Rate libraries · AI Estimating · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function RateLibrariesPage() {
  const s = await requireSession("/estimating/rates");
  if (!can(s, "est.view")) return <NoAccess permission="est.view" />;
  let libs: RateLibrary[] | null = null;
  try {
    libs = await listLibraries(actingUser(s));
  } catch (e) {
    console.error("Rate libraries load failed", e);
  }
  return (
    <Box>
      <PageHeader
        eyebrow="AI Estimating" title="Rate libraries"
        subtitle="Each client's agreed rates, with sources. A second estimator reviews every change before estimates use it."
        actions={<AppButton component={Link} href="/estimating" startIcon={<Icon name="back" size={18} />}>Estimates</AppButton>}
      />
      {!libs ? (
        <Alert severity="warning">AI Estimating engine not reachable. Try again in a minute.</Alert>
      ) : (
        <Box sx={{ display: "grid", gap: 3 }}>
          {can(s, "est.edit") && (
            <SectionCard title="New rate library" subtitle="Or save an estimate's rates as a library from its Rates tab.">
              <NewLibraryForm />
            </SectionCard>
          )}
          <SectionCard title="Libraries">
            {libs.length === 0 ? (
              <EmptyState icon="rules" title="No rate libraries yet" body="Add one per client once their rates are agreed." />
            ) : (
              <TableScroll minWidth={640} label="Rate libraries">
                <Box component="table" sx={tableSx}>
                  <thead><tr><th>Client</th><th>Region</th><th>Effective from</th><th>State</th></tr></thead>
                  <tbody>
                    {libs.map((l) => (
                      <tr key={l.id}>
                        <td><Link href={`/estimating/rates/${l.id}`}>{l.client}</Link></td>
                        <td>{l.region || "—"}</td>
                        <td>{l.effective_date ?? "—"}</td>
                        <td>
                          {l.status === "REVIEWED"
                            ? <Chip color="var(--pass)">Reviewed v{l.version} · {l.reviewed_by}</Chip>
                            : <Chip color="var(--review)">Draft v{l.version}{l.missing.length ? ` · ${l.missing.length} lines to fill` : ""}</Chip>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Box>
              </TableScroll>
            )}
          </SectionCard>
        </Box>
      )}
    </Box>
  );
}
