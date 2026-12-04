"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { DESKTOP, type NavGroup } from "@/lib/nav";
import Sidebar from "./Sidebar";
import TopBar from "./TopBar";
import s from "./shell.module.css";

/** Sidebar + top bar around every signed-in page; owns the phone/tablet drawer. */
export default function AppShell({
  nav,
  user,
  activity,
  children,
}: {
  nav: NavGroup[];
  user: { name: string; roleName: string };
  activity: boolean;
  children: ReactNode;
}) {
  const [drawer, setDrawer] = useState(false);
  const side = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLButtonElement>(null);

  // While the drawer is open: focus moves into it, the page behind is inert, Esc / scrim / wider window close it.
  useEffect(() => {
    if (!drawer) return;
    const page = content.current;
    const button = menu.current;
    const mq = matchMedia(`(max-width: ${DESKTOP}px)`);
    const close = () => setDrawer(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const onMq = () => { if (!mq.matches) close(); };
    if (page) page.inert = true;
    document.body.style.overflow = "hidden";
    side.current?.querySelector<HTMLElement>("a[href], button:not([disabled])")?.focus();
    document.addEventListener("keydown", onKey);
    mq.addEventListener("change", onMq);
    return () => {
      if (page) page.inert = false;
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
      mq.removeEventListener("change", onMq);
      if (mq.matches) button?.focus();
    };
  }, [drawer]);

  const close = () => setDrawer(false);

  return (
    <div className={`${s.app} ${drawer ? s.open : ""}`}>
      <Sidebar nav={nav} user={user} navRef={side} onNavigate={close} onClose={close} />
      <div className={s.content} ref={content}>
        <TopBar menuOpen={drawer} onMenu={() => setDrawer(true)} menuRef={menu} activity={activity} />
        <main className={s.main} id="main" tabIndex={-1}>
          {children}
        </main>
      </div>
      <div className={s.scrim} aria-hidden="true" onClick={close} />
    </div>
  );
}
