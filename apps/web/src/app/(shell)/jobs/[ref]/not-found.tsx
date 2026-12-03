import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import NextLink from "next/link";

export default function JobNotFound() {
  return (
    <Box sx={{ p: 4 }}>
      <Typography variant="h5" fontWeight={800} gutterBottom>
        No job with that reference.
      </Typography>
      <Link component={NextLink} href="/jobs">Back to jobs</Link>
    </Box>
  );
}
