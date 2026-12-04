"use client";

import { useColorScheme } from "@mui/material/styles";
import { useEffect, useState, type AnimationEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import s from "./shell.module.css";

/** Light/dark switch (DesignGuard theme.js): follows the OS until toggled; the choice is kept in localStorage dg_theme. */
export default function ThemeToggle() {
  const { mode, systemMode, setMode } = useColorScheme();
  const [mounted, setMounted] = useState(false);
  const [flash, setFlash] = useState(false);
  useEffect(() => setMounted(true), []);

  const current = mode === "system" ? systemMode : mode;
  // The stored mode is only known in the browser, so the server-rendered label stays neutral until mount.
  const label = !mounted || !current ? "Toggle dark mode" : current === "dark" ? "Switch to light mode" : "Switch to dark mode";

  function onClick(e: MouseEvent<HTMLButtonElement>) {
    const next = current === "dark" ? "light" : "dark";
    const apply = () => {
      flushSync(() => setMode(next === systemMode ? "system" : next));
      document.documentElement.setAttribute("data-theme", next);
    };
    setFlash(true);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof document.startViewTransition !== "function" || reduced) return apply();
    // Circular reveal growing from the toggle button.
    const r = e.currentTarget.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document
      .startViewTransition(apply)
      .ready.then(() => {
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          { duration: 650, easing: "cubic-bezier(.2,.7,.2,1)", pseudoElement: "::view-transition-new(root)" },
        );
      })
      .catch(() => {});
  }

  return (
    <button
      className={`${s.menu} ${s.theme} ${flash ? s.flash : ""}`}
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      onAnimationEnd={(e: AnimationEvent) => e.target === e.currentTarget && setFlash(false)}
    >
      <svg className={s.moon} viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
      </svg>
      <svg className={s.sun} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    </button>
  );
}
