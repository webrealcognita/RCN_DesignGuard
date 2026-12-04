import Box from "@mui/material/Box";
import NextLink from "next/link";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import { cardSx } from "@/components/ui/SectionCard";

export default function JobNotFound() {
  return (
    <Box sx={{ ...cardSx, maxWidth: 640, width: "100%", mx: "auto", mt: { xs: 1, sm: 4 } }}>
      <EmptyState
        icon="search"
        title="No job with that reference."
        body="Check the job ref, or find the job in the jobs list."
        action={
          <AppButton variant="primary" component={NextLink} href="/jobs" startIcon={<Icon name="back" size={18} />}>
            Back to jobs
          </AppButton>
        }
      />
    </Box>
  );
}
