import Box from "@mui/material/Box";
import Link from "next/link";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import { cardSx } from "@/components/ui/SectionCard";

export default function RoundNotFound() {
  return (
    <Box sx={{ ...cardSx, maxWidth: 640, width: "100%", mx: "auto", mt: { xs: 1, sm: 4 } }}>
      <EmptyState
        icon="search"
        title="Markup round not found"
        body="It may not exist, or it is still with intake and the client: rounds open to the drafting team once the client approves."
        action={<AppButton component={Link} href="/quality-gate">Back to Quality Gate</AppButton>}
      />
    </Box>
  );
}
