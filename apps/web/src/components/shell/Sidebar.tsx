"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode, type Ref } from "react";
import { DESKTOP, NAV_PREF_KEY, railWanted, type NavGroup } from "@/lib/nav";
import { initials } from "@/lib/profile";
import s from "./shell.module.css";

// Inline SVGs from services/designguard/static/index.html, by NavItem.icon.
const ICONS: Record<string, ReactNode> = {
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  "shield-lines": (
    <>
      <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />
      <path d="M9 11h6M9 15h4" />
    </>
  ),
  "shield-check": (
    <>
      <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  document: (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6M8 13h8M8 17h5" />
    </>
  ),
  "plus-square": (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  house: (
    <>
      <path d="M3 11 12 4l9 7" />
      <path d="M5 10v10h14V10" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </>
  ),
};

function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}


/** Desktop icon rail: class on <html> (set before first paint by RAIL_SCRIPT), choice kept in localStorage dg_nav. */
function useRail() {
  const [rail, setRail] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      let pref: string | null = null;
      try { pref = localStorage.getItem(NAV_PREF_KEY); } catch {}
      const on = railWanted(innerWidth, pref);
      root.classList.toggle("nav-rail", on);
      setRail(on);
    };
    apply();
    addEventListener("resize", apply);
    return () => {
      removeEventListener("resize", apply);
      root.classList.remove("nav-rail");
    };
  }, []);
  const toggle = useCallback(() => {
    const root = document.documentElement;
    const next = !root.classList.contains("nav-rail");
    try { localStorage.setItem(NAV_PREF_KEY, next ? "rail" : "open"); } catch {}
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.classList.add("nav-anim");
      setTimeout(() => root.classList.remove("nav-anim"), 450);
    }
    root.classList.toggle("nav-rail", next);
    setRail(next);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b" && innerWidth > DESKTOP) {
        e.preventDefault();
        toggle();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggle]);
  return { rail, toggle };
}

export default function Sidebar({
  nav,
  user,
  navRef,
  onNavigate,
  onClose,
}: {
  nav: NavGroup[];
  user: { name: string; roleName: string };
  navRef: Ref<HTMLElement>;
  onNavigate: () => void;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const { rail, toggle } = useRail();
  const toggleLabel = rail ? "Expand sidebar" : "Collapse sidebar";

  return (
    <nav className={s.side} id="sidenav" aria-label="Main" ref={navRef}>
      <div className={s.sidehead}>
        <Link className={s.logo} href="/jobs" aria-label="RDMS Modules by Realcognita, jobs" title="Jobs" onClick={onNavigate}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={s.mark} src="/brand/realcognita-mark.png" alt="" width={34} height={35} />
          <span className={s.lockup}>
            <b>RDMS Modules</b>
            <small>by realcognita</small>
          </span>
        </Link>
        <button
          className={s.navtoggle}
          type="button"
          aria-controls="sidenav"
          aria-expanded={!rail}
          aria-label={toggleLabel}
          title={`${toggleLabel} (Ctrl+B)`}
          onClick={toggle}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d="M9 4v16" />
            <path className={s.chev} d="M16 10l-2 2 2 2" />
          </svg>
        </button>
        {/* Drawer only (CSS): the page behind is inert, so the top bar's menu button can't close it. */}
        <button className={s.drawerclose} type="button" aria-label="Close menu" title="Close menu" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {nav.map((g) => (
        <div className={s.navgrp} key={g.label}>
          <span className={s.eyebrow}>{g.label}</span>
          {g.items.map((i) =>
            i.href ? (
              <Link
                key={i.label}
                className={s.nav}
                href={i.href}
                title={i.label}
                aria-current={pathname === i.href || pathname.startsWith(`${i.href}/`) ? "page" : undefined}
                onClick={onNavigate}
              >
                <Icon name={i.icon} />
                <span className={s.lbl}>{i.label}</span>
              </Link>
            ) : (
              <button key={i.label} className={s.nav} type="button" disabled title={`${i.label} (coming soon)`}>
                <Icon name={i.icon} />
                <span className={s.lbl}>{i.label}</span>
                <span className={s.soon}>Soon</span>
              </button>
            ),
          )}
        </div>
      ))}

      <div className={s.sidefoot}>
        <p className={s.safe}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          Sample or sanitised drawings only
        </p>
        <div className={s.me}>
          <Link
            className={s.melink}
            href="/profile"
            title={`${user.name} · Your profile`}
            aria-label={`Your profile: ${user.name}, ${user.roleName}`}
            aria-current={pathname === "/profile" ? "page" : undefined}
            onClick={onNavigate}
          >
            <span className={s.avatar} aria-hidden="true">{initials(user.name)}</span>
            <span className={s.who} aria-hidden="true">
              <b>{user.name}</b>
              <small>{user.roleName} · Profile</small>
            </span>
          </Link>
          <form method="post" action="/api/auth/signout">
            <button className={s.exit} type="submit" aria-label="Sign out" title="Sign out">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
                <path d="M10 16l-4-4 4-4M6 12h10" />
              </svg>
            </button>
          </form>
        </div>
      </div>
    </nav>
  );
}
