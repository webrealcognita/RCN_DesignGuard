"use client";

import Box from "@mui/material/Box";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** Section tabs. */
export const SECTION_TABS = [
  { label: "Overview", href: "/designguard" },
  { label: "Actions", href: "/designguard/actions" },
  { label: "Rule library", href: "/designguard/rules" },
  { label: "Compliance guides", href: "/designguard/guides" },
] as const;

/** Tab links under the DesignGuard section; the current page is marked with aria-current. */
export default function SectionTabs({ tabs = SECTION_TABS }: { tabs?: readonly { label: string; href: string }[] }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  // On a narrow screen the active tab can sit off to the right: scroll the strip (not the page) to it.
  useEffect(() => {
    const el = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && nav.current) nav.current.scrollLeft = el.offsetLeft - (nav.current.clientWidth - el.offsetWidth) / 2;
  }, [pathname]);
  const current = (href: string) => (href === "/designguard" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <Box
      component="nav"
      ref={nav}
      aria-label="DesignGuard sections"
      sx={{ mb: 3, display: "flex", gap: 0.5, overflowX: "auto", scrollbarWidth: "none", borderBottom: "1px solid var(--border)", "&::-webkit-scrollbar": { display: "none" } }}
    >
      {tabs.map((t) => {
        const on = current(t.href);
        return (
          <Box
            key={t.href}
            component={NextLink}
            href={t.href}
            aria-current={on ? "page" : undefined}
            sx={{
              flex: "none", px: 2, height: 44, display: "inline-flex", alignItems: "center", fontSize: 14.5, fontWeight: on ? 750 : 600,
              color: on ? "var(--heading)" : "var(--muted)", textDecoration: "none", mb: "-1px", borderBottom: "2px solid",
              borderColor: on ? "var(--teal)" : "transparent", transition: "color .15s var(--ease), border-color .15s var(--ease)",
              "&:hover": { color: "var(--heading)" }, "&:focus-visible": { outline: "2px solid var(--teal)", outlineOffset: -2, borderRadius: "6px" },
            }}
          >
            {t.label}
          </Box>
        );
      })}
    </Box>
  );
}
