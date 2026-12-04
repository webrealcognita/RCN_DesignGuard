"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import s from "./shell.module.css";

type Hit = { jobRef: string; title: string; address: string; customer: string };

const MIN_CHARS = 2;

/** Wraps the first case-insensitive match of q in <mark>. */
function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (!q || i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/** Top-bar job search (DesignGuard's search dropdown): Ctrl+K or "/" focuses it, ↑/↓ move, Enter opens, Esc closes. */
export default function SearchPalette() {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  // Results remember the text they were found for: while the next query is in flight the previous list stays up.
  const [found, setFound] = useState<{ term: string; hits: Hit[] } | null>(null);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const enterFor = useRef<string | null>(null); // Enter pressed for this text before its results arrived
  const term = q.trim();

  const pick = useCallback(
    (h: Hit | undefined) => {
      if (!h) return;
      setQ("");
      setOpen(false);
      input.current?.blur();
      router.push(`/jobs/${h.jobRef}`);
    },
    [router],
  );

  useEffect(() => {
    enterFor.current = null; // typing on cancels an Enter that was waiting for results
    if (term.length < MIN_CHARS) {
      setFound(null);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctl.signal });
        if (!res.ok) return;
        const hits: Hit[] = await res.json();
        setFound({ term, hits });
        setActive(0);
        if (enterFor.current === term) {
          enterFor.current = null;
          pick(hits[0]);
        }
      } catch {
        // aborted by the next keystroke, or offline: keep the last results
      }
    }, 120);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [term, pick]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const results = open && term.length >= MIN_CHARS ? (found?.hits ?? null) : null;
  const shown = results !== null;
  const stale = found !== null && found.term !== term;
  const optionId = (i: number) => `${id}-opt-${i}`;

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const n = found?.hits.length ?? 0;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!n) return;
      setOpen(true);
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (term.length < MIN_CHARS) return;
      // Only open a result found for the text now in the box; otherwise open the first one when it arrives.
      if (found?.term === term) pick(found.hits[active]);
      else enterFor.current = term;
    } else if (e.key === "Escape") {
      e.stopPropagation();
      enterFor.current = null;
      setOpen(false);
      input.current?.blur();
    }
  }

  useEffect(() => {
    if (shown) document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, shown]);

  return (
    <div className={s.searchwrap}>
      <label className={s.search}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          ref={input}
          type="search"
          value={q}
          placeholder="Search jobs, addresses or customers"
          aria-label="Search jobs"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={`${id}-list`}
          aria-activedescendant={results?.length ? optionId(active) : undefined}
          autoComplete="off"
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            enterFor.current = null; // left the box: a late result must not navigate
            setOpen(false);
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      <div
        className={s.sresults}
        id={`${id}-list`}
        role="listbox"
        aria-label="Search results"
        aria-busy={stale}
        hidden={!shown}
        onMouseDown={(e) => e.preventDefault() /* keep focus in the input while clicking a result */}
      >
        {results && results.length > 0 && (
          <>
            <p className={s.sgroup} aria-hidden="true">
              Jobs <span>{results.length}</span>
            </p>
            {results.map((h, i) => (
              <div
                key={h.jobRef}
                id={optionId(i)}
                className={s.sitem}
                role="option"
                aria-selected={i === active}
                onMouseMove={() => setActive(i)}
                onClick={() => pick(h)}
              >
                <span className={s.sico} aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </span>
                <span className={s.stext}>
                  <b>
                    <Highlight text={h.jobRef} q={term} /> · <Highlight text={h.title} q={term} />
                  </b>
                  <small>
                    <Highlight text={h.address} q={term} /> · <Highlight text={h.customer} q={term} />
                  </small>
                </span>
              </div>
            ))}
            <p className={s.sfoot} aria-hidden="true">
              <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
              <span><kbd>Enter</kbd> open</span>
              <span><kbd>Esc</kbd> close</span>
            </p>
          </>
        )}
        {results?.length === 0 && (
          <div className={s.sempty} role="presentation">
            <b>No jobs match “{found?.term}”</b>
            <span>Try a job ref, street, suburb or customer.</span>
          </div>
        )}
      </div>
    </div>
  );
}
