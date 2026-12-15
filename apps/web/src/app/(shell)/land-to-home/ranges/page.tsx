import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/PageHeader";
import NewRangeForm from "@/components/landtohome/NewRangeForm";
import Chip from "@/components/qualitygate/Chip";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { requireSession } from "@/lib/auth/session";
import { actingUser } from "@/lib/engine";
import { listRanges } from "@/lib/l2h";
import type { RangeSummary } from "@/lib/l2hTypes";
import { can } from "@/lib/permissions";

export const metadata = { title: "Product ranges · Land-to-Home · RDMS Modules" };
export const dynamic = "force-dynamic";

export default async function RangesPage() {
  const s = await requireSession("/land-to-home/ranges");
  if (!can(s, "l2h.view")) return <NoAccess permission="l2h.view" />;
  let items: RangeSummary[] | null = null;
  try {
    items = await listRanges(actingUser(s));
  } catch (e) {
    console.error("Product ranges load failed", e);
  }
  return (
    <Box>
      <PageHeader
        eyebrow="Land-to-Home" title="Product ranges"
        subtitle="The house designs a builder offers, with footprints and base prices. A range is used on real lots only after someone other than its last editor reviews it."
        actions={<AppButton component={Link} href="/land-to-home" startIcon={<Icon name="back" size={18} />}>Lot assessments</AppButton>}
      />
      {!items ? (
        <Alert severity="warning">Land-to-Home engine not reachable. Try again in a minute.</Alert>
      ) : (
        <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
          {can(s, "l2h.edit") && <SectionCard title="Start a product range"><NewRangeForm /></SectionCard>}
          <SectionCard title="All product ranges">
            {items.length === 0 ? <EmptyState icon="layers" title="No product ranges yet" /> : (
              <TableScroll minWidth={640} label="Product ranges">
                <Box component="table" sx={tableSx}>
                  <thead><tr><th>Range</th><th>Builder or client</th><th style={{ textAlign: "right" }}>Designs</th><th>State</th></tr></thead>
                  <tbody>
                    {items.map((r) => (
                      <tr key={r.id}>
                        <td><Link href={`/land-to-home/ranges/${r.id}`}>{r.name}</Link></td>
                        <td>{r.client || "—"}</td>
                        <td style={{ textAlign: "right" }}>{r.designs}</td>
                        <td>
                          <Chip color={r.training ? "var(--muted)" : r.status === "REVIEWED" ? "var(--pass)" : "var(--review)"}>
                            {r.training ? "Training (fictional)" : r.status === "REVIEWED" ? `Reviewed by ${r.reviewed_by}` : "Draft: needs review"}
                          </Chip>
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
