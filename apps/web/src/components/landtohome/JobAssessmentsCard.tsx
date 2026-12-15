import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Link from "next/link";
import AssessmentTable from "@/components/landtohome/AssessmentTable";
import AppButton from "@/components/ui/AppButton";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import type { AssessmentSummary } from "@/lib/l2hTypes";

/** The job's Land-to-Home lot assessments. */
export default function JobAssessmentsCard({ jobRef, items, canStart }: { jobRef: string; items: AssessmentSummary[] | null; canStart: boolean }) {
  return (
    <SectionCard
      title="Lot assessments" subtitle="Land-to-Home: which designs fit this lot, site costs and plan checks."
      actions={canStart && <AppButton component={Link} href={`/land-to-home?job=${jobRef}`} startIcon={<Icon name="pin" size={18} />}>Assess the lot</AppButton>}
    >
      {items === null ? <Alert severity="warning">Land-to-Home engine not reachable. Try again in a minute.</Alert>
        : items.length === 0 ? <Box sx={{ fontSize: 14, color: "var(--muted)" }}>No lot assessments for this job yet.</Box>
          : <AssessmentTable items={items} showJob={false} />}
    </SectionCard>
  );
}
