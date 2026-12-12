import Box from "@mui/material/Box";
import type { Metadata } from "next";
import type { ReactNode } from "react";

// Token links: never indexed, never leak the URL to other sites.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

const lightOnly = { display: "block", "[data-theme=dark] &": { display: "none" } };
const darkOnly = { display: "none", "[data-theme=dark] &": { display: "block" } };

/** Public client pages (no sign-in, no app navigation): Realcognita header, one centred column. */
export default function ClientLayout({ children }: { children: ReactNode }) {
  /* eslint-disable @next/next/no-img-element */
  return (
    <Box sx={{ minHeight: "100dvh", background: "var(--page-bg)", bgcolor: "var(--ground)", display: "grid", gridTemplateRows: "auto 1fr auto" }}>
      <Box component="header" sx={{ borderBottom: "1px solid var(--border)", bgcolor: "var(--topbar)", backdropFilter: "blur(10px)" }}>
        <Box sx={{ maxWidth: 820, mx: "auto", px: { xs: 2, sm: 3 }, height: 64, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
          <Box>
            <Box component="img" src="/brand/realcognita-midnight.png" alt="Realcognita" width={148} sx={{ ...lightOnly, height: "auto" }} />
            <Box component="img" src="/brand/realcognita-white.png" alt="" aria-hidden width={148} sx={{ ...darkOnly, height: "auto" }} />
          </Box>
          <Box sx={{ fontFamily: "var(--mono)", fontSize: 12, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--link)" }}>
            Change approval
          </Box>
        </Box>
      </Box>
      <Box component="main" sx={{ width: "100%", maxWidth: 820, mx: "auto", px: { xs: 2, sm: 3 }, py: { xs: 3, sm: 5 } }}>
        {children}
      </Box>
      <Box component="footer" sx={{ textAlign: "center", fontSize: 12.5, color: "var(--muted)", px: 2, py: 3 }}>
        Secure link from Realcognita · it works once and expires after 14 days
      </Box>
    </Box>
  );
}
