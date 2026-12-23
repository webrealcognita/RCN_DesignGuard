import Box from "@mui/material/Box";
import PageProblem from "@/components/PageProblem";

export const metadata = { title: "Page not found · RDMS Modules" };

/** Addresses that match no page (outside the shell). */
export default function NotFound() {
  return (
    <Box component="main" sx={{ p: 2 }}>
      <PageProblem />
    </Box>
  );
}
