import type { Permission } from "@/lib/permissions";

/** `icon` names an inline SVG from services/designguard/static/index.html (see components/shell/Sidebar.tsx). */
export type NavItem = { label: string; href?: string; permission?: Permission; soon?: true; icon: string };
export type NavGroup = { label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    label: "Workspace",
    items: [{ label: "Jobs", href: "/jobs", permission: "jobs.view", icon: "grid" }],
  },
  {
    label: "Modules",
    items: [
      { label: "DesignGuard", href: "/designguard", permission: "designguard.view", icon: "shield-lines" },
      { label: "Quality Gate", href: "/quality-gate", permission: "qg.view", icon: "shield-check" },
      { label: "AI Estimating", href: "/estimating", permission: "est.view", icon: "document" },
      { label: "AI Rapid Estimate", href: "/rapid-estimate", permission: "est.view", icon: "plus-square" },
      { label: "AI Intelligence Engine", href: "/intelligence", permission: "intel.view", icon: "sliders" },
      { label: "Land-to-Home", href: "/land-to-home", permission: "l2h.view", icon: "house" },
    ],
  },
];

/** The menu for a user: items they lack the permission for are dropped, coming-soon items stay, empty groups go. */
export function navFor(permissions: string[]): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.permission || permissions.includes(i.permission)) })).filter(
    (g) => g.items.length > 0,
  );
}

// Sidebar modes, as in DesignGuard's theme.js: drawer at 860px and below; above that a full sidebar or an icon rail.
export const DESKTOP = 860;
export const LAPTOP = 1180;
export const NAV_PREF_KEY = "dg_nav";

/** Icon rail? A remembered choice ("rail" / "open") wins on any desktop width; with none, laptops get the rail. */
export function railWanted(width: number, pref: string | null): boolean {
  return width > DESKTOP && (pref ? pref === "rail" : width <= LAPTOP);
}

/** Same rule as railWanted, run before first paint so the sidebar does not jump. */
export const RAIL_SCRIPT = `try{var n=localStorage.getItem("${NAV_PREF_KEY}");if(innerWidth>${DESKTOP}&&(n?n==="rail":innerWidth<=${LAPTOP}))document.documentElement.classList.add("nav-rail")}catch(e){}`;
