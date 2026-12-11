"use client";

import Box from "@mui/material/Box";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Permission } from "@/lib/permissions";

/** Section tabs; a tab with `perm` shows only to users who hold it. */
export const SECTION_TABS: readonly { label: string; href: string; perm?: Permission }[] = [
  { label: "Overview", href: "/designguard" },
  { label: "Actions", href: "/designguard/actions" },
  { label: "Rule library", href: "/designguard/rules", perm: "designguard.library.view" },
  { label: "Sources", href: "/designguard/sources", perm: "designguard.library.view" },
  { label: "Accuracy", href: "/designguard/accuracy", perm: "designguard.library.view" },
  { label: "Compliance guides", href: "/designguard/guides" },
  { label: "State guides", href: "/designguard/state-guides" },
];

/** The tabs a user with these permissions may open. */
export const tabsFor = (permissions: string[]) => SECTION_TABS.filter((t) => !t.perm || permissions.includes(t.perm));

/** Phone grid: rows of at most four pills on 12 columns (5 tabs = 3 + 2, 6 = 3 + 3, 7 = 4 + 3); returns tab i's span. */
export function phoneSpan(n: number, i: number): number {
  const rows = Math.ceil(n / 4);
  const base = Math.floor(n / rows);
  for (let r = 0, start = 0; r < rows; r++) {
    const size = base + (r < n % rows ? 1 : 0);
    if (i < start + size) return 12 / size;
    start += size;
  }
  return 12;
}

/** Tab links under the DesignGuard section; the current page is marked with aria-current. */
export default function SectionTabs({ permissions }: { permissions: string[] }) {
  const tabs = tabsFor(permissions);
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
      sx={{
        mb: 3, gap: 0.5, scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" },
        // Phones: a grid of pills (see phoneSpan), so every label shows in full. Wider: an underlined tab strip.
        display: { xs: "grid", sm: "flex" }, gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
        p: { xs: 0.5, sm: 0 }, borderRadius: { xs: "14px", sm: 0 }, bgcolor: { xs: "var(--subtle)", sm: "transparent" },
        border: { xs: "1px solid var(--border)", sm: 0 }, borderBottom: { sm: "1px solid var(--border)" }, overflowX: { sm: "auto" },
      }}
    >
      {tabs.map((t, i) => {
        const on = current(t.href);
        return (
          <Box
            key={t.href}
            component={NextLink}
            href={t.href}
            aria-current={on ? "page" : undefined}
            sx={{
              flex: "none", gridColumn: { xs: `span ${phoneSpan(tabs.length, i)}`, sm: "auto" }, px: { xs: 1, sm: 2 }, height: { xs: 40, sm: 44 }, display: "inline-flex", alignItems: "center", justifyContent: "center",
              fontSize: { xs: 13.5, sm: 14.5 }, fontWeight: on ? 750 : 600, whiteSpace: { xs: "normal", sm: "nowrap" }, textAlign: "center", lineHeight: 1.2,
              color: on ? "var(--heading)" : "var(--muted)", textDecoration: "none", transition: "color .15s var(--ease), border-color .15s var(--ease), background-color .15s var(--ease)",
              borderRadius: { xs: "10px", sm: 0 }, bgcolor: { xs: on ? "var(--surface)" : "transparent", sm: "transparent" },
              boxShadow: { xs: on ? "0 1px 2px rgba(15, 23, 42, .08), inset 0 0 0 1px var(--border)" : "none", sm: "none" },
              mb: { sm: "-1px" }, borderBottom: { xs: 0, sm: "2px solid" }, borderColor: { sm: on ? "var(--teal)" : "transparent" },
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
