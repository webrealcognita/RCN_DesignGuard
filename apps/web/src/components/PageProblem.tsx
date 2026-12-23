"use client";
import Box from "@mui/material/Box";
import NextLink from "next/link";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import { cardSx } from "@/components/ui/SectionCard";

/** A page that cannot be shown: not found (no `retry`) or failed while loading (`retry` = try again). */
export default function PageProblem({ retry }: { retry?: () => void }) {
  return (
    <Box sx={{ ...cardSx, maxWidth: 640, width: "100%", mx: "auto", mt: { xs: 1, sm: 4 } }}>
      <EmptyState
        role="alert"
        icon={retry ? "alert" : "search"}
        title={retry ? "This page could not be loaded." : "Page not found."}
        body={
          retry
            ? "Nothing you saved is lost. Try again in a minute. If it keeps happening, tell an administrator which page it was."
            : "It may have been removed, or the link may be wrong."
        }
        action={
          <>
            {retry && <AppButton variant="primary" onClick={retry}>Try again</AppButton>}
            <AppButton variant={retry ? "secondary" : "primary"} component={NextLink} href="/">Go to the home page</AppButton>
          </>
        }
      />
    </Box>
  );
}
