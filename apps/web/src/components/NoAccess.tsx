import Box from "@mui/material/Box";
import EmptyState from "@/components/ui/EmptyState";
import { cardSx } from "@/components/ui/SectionCard";
import { PERMISSIONS, type Permission } from "@/lib/permissions";

export default function NoAccess({ permission }: { permission: Permission }) {
  return (
    <Box sx={{ ...cardSx, maxWidth: 640, width: "100%", mx: "auto", mt: { xs: 1, sm: 4 } }}>
      <EmptyState
        role="alert"
        icon="lock"
        title={"You don't have access to this page."}
        body={`Ask an administrator for the ${PERMISSIONS[permission]} permission.`}
      />
    </Box>
  );
}
