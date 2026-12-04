"use client";

import type { Ref } from "react";
import ActivityBell from "./ActivityBell";
import SearchPalette from "./SearchPalette";
import ThemeToggle from "./ThemeToggle";
import s from "./shell.module.css";

export default function TopBar({
  menuOpen,
  onMenu,
  menuRef,
  activity,
}: {
  menuOpen: boolean;
  onMenu: () => void;
  menuRef: Ref<HTMLButtonElement>;
  activity: boolean;
}) {
  return (
    <header className={s.top}>
      {/* Phones and tablets only (CSS): opens the sidebar as a drawer; the drawer closes itself (inert page behind). */}
      <button
        ref={menuRef}
        className={s.menu}
        type="button"
        aria-label="Open menu"
        aria-expanded={menuOpen}
        aria-controls="sidenav"
        onClick={onMenu}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      <SearchPalette />
      <div className={s.tools}>
        {activity && <ActivityBell />}
        <ThemeToggle />
      </div>
    </header>
  );
}
