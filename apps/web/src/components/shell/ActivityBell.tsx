"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import s from "./shell.module.css";

type Item = { at: string; action: string; label: string; userName: string | null; jobRef: string | null };

const SEEN_KEY = "dg_bell_seen";
const POLL_MS = 20_000;

const readSeen = () => {
  try { return localStorage.getItem(SEEN_KEY) ?? ""; } catch { return ""; }
};

function ago(iso: string): string {
  const sec = (Date.now() - Date.parse(iso)) / 1000;
  if (sec < 45) return "just now";
  if (sec < 3600) return `${Math.round(sec / 60)} min ago`;
  if (sec < 86400) return `${Math.round(sec / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
}

/** Top-bar activity feed (audit log). Unread = newer than the newest entry seen when the panel was last opened. */
export default function ActivityBell() {
  const [items, setItems] = useState<Item[]>([]);
  const [seen, setSeen] = useState("");
  const [shownSeen, setShownSeen] = useState(""); // seen-marker in force while the panel is open, so new items stay marked
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/activity");
      if (res.ok) setItems(await res.json());
    } catch {
      // offline or signed out: keep what we have
    }
  }, []);

  useEffect(() => {
    setSeen(readSeen());
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) close(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(true); };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  // Everything listed while the panel is open counts as seen (including entries from the refresh on opening).
  useEffect(() => {
    const newest = items[0]?.at;
    if (!open || !newest || newest <= seen) return;
    setSeen(newest);
    try { localStorage.setItem(SEEN_KEY, newest); } catch {}
  }, [open, items, seen]);

  function toggle() {
    if (open) return close(false);
    setShownSeen(seen);
    setOpen(true);
    load();
  }

  const unread = items.filter((i) => i.at > seen).length;

  return (
    <div className={s.bellwrap} ref={wrap}>
      <button
        ref={button}
        className={`${s.menu} ${s.bell}`}
        type="button"
        aria-label={unread ? `Activity, ${unread} unread` : "Activity"}
        aria-expanded={open}
        aria-controls="activity"
        title="Activity"
        onClick={toggle}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z" />
          <path d="M10 21h4" />
        </svg>
        {unread > 0 && <span className={s.bcount} aria-hidden="true">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <section className={s.notif} id="activity" aria-label="Activity">
          <header className={s.nhead}>
            <b>Activity</b>
            <small>Sign-ins and changes across the platform, newest first</small>
          </header>
          <ul className={s.nlist}>
            {items.length === 0 && <li className={s.nempty}>Nothing here yet.</li>}
            {items.map((i, n) => (
              <li key={n} className={`${s.nitem} ${i.at > shownSeen ? s.unread : ""}`}>
                <span className={s.nicon} aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 21a8 8 0 0 1 16 0" />
                  </svg>
                </span>
                <div className={s.ntext}>
                  <p>{i.label}</p>
                  <small>
                    {i.jobRef && (
                      <>
                        <Link href={`/jobs/${i.jobRef}`} onClick={() => close(false)}>{i.jobRef}</Link>
                        {" · "}
                      </>
                    )}
                    {i.userName && `${i.userName} · `}
                    <time dateTime={i.at} title={i.at.replace("T", " ")}>{ago(i.at)}</time>
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
