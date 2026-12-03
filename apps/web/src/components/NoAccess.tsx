import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { PERMISSIONS, type Permission } from "@/lib/permissions";

export default function NoAccess({ permission }: { permission: Permission }) {
  return (
    <Box role="alert" sx={{ p: 4, maxWidth: 560 }}>
      <Typography variant="h5" fontWeight={800} gutterBottom>
        You don&apos;t have access to this page.
      </Typography>
      <Typography color="text.secondary">
        Ask an administrator for the {PERMISSIONS[permission]} permission.
      </Typography>
    </Box>
  );
}
