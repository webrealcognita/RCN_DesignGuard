import Box from "@mui/material/Box";
import Link from "next/link";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import { cardSx } from "@/components/ui/SectionCard";

export default function KbEntryNotFound() {
  return (
    <Box sx={{ ...cardSx, maxWidth: 640, width: "100%", mx: "auto", mt: { xs: 1, sm: 4 } }}>
      <EmptyState
        icon="search"
        title="Knowledge entry not found"
        body="It may not exist. Retired entries stay listed in the knowledge base."
        action={<AppButton component={Link} href="/quality-gate/knowledge">Back to knowledge base</AppButton>}
      />
    </Box>
  );
}
