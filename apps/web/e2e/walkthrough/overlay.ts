import type { Page } from "@playwright/test";

/**
 * Video-only overlays for the walkthrough: lower-third captions, full-screen title cards and a document preview.
 * Pure DOM/CSS, never takes pointer events. Caption and card state live in sessionStorage, so they survive a page
 * load (the init script puts them back at once) and a caption keeps its timing across navigations.
 */
export function overlayRuntime(): void {
  const w = window as unknown as { __pw?: unknown };
  if (w.__pw) return;
  const FONT = `"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif`;
  const CSS = `
  #pw-cap{position:fixed;left:0;right:0;bottom:56px;display:flex;justify-content:center;z-index:2147483645;pointer-events:none;
    opacity:0;transform:translateY(12px);transition:opacity .45s ease,transform .45s ease}
  #pw-cap.on{opacity:1;transform:none}
  #pw-cap .pill{max-width:min(1320px,86%);padding:16px 34px 17px;border-radius:22px;background:rgba(8,15,29,.80);
    -webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:0 18px 50px rgba(3,8,20,.35),inset 0 0 0 1px rgba(255,255,255,.09);
    color:#fff;font:600 31px/1.38 ${FONT};text-align:center;letter-spacing:.002em;text-wrap:balance}
  html.pw-carded #pw-cursor,html.pw-previewing #pw-cursor{opacity:0!important}
  html.pw-carded #pw-cap{bottom:104px}
  .pw-card{position:fixed;inset:0;z-index:2147483640;display:grid;place-items:center;opacity:0;transition:opacity .75s ease;pointer-events:none;
    color:#fff;font-family:${FONT};overflow:hidden;
    background:radial-gradient(1100px 680px at 18% 8%,#18376a 0%,transparent 62%),radial-gradient(900px 620px at 88% 92%,#0d4250 0%,transparent 60%),
      linear-gradient(160deg,#071126 0%,#0b1a37 55%,#060f21 100%)}
  .pw-card.on{opacity:1}
  .pw-card.instant{transition:none}
  .pw-card.instant .pw-in{animation:none;opacity:1;transform:none}
  .pw-card::before{content:"";position:absolute;inset:-30%;z-index:0;
    background:linear-gradient(105deg,transparent 44%,rgba(255,255,255,.075) 50%,transparent 56%);animation:pw-sweep 7s ease-in-out infinite}
  .pw-card::after{content:"";position:absolute;inset:0;z-index:0;
    background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);
    background-size:72px 72px;-webkit-mask-image:radial-gradient(circle at 50% 45%,#000 0%,transparent 72%);mask-image:radial-gradient(circle at 50% 45%,#000 0%,transparent 72%)}
  @keyframes pw-sweep{0%{transform:translateX(-55%)}65%,100%{transform:translateX(55%)}}
  .pw-in{opacity:0;transform:translateY(22px);animation:pw-in 1s cubic-bezier(.2,.7,.2,1) forwards}
  @keyframes pw-in{to{opacity:1;transform:none}}
  .pw-wrap{position:relative;z-index:1;text-align:center;max-width:1560px;padding:0 90px;margin-top:-40px}
  .pw-mark{width:84px;height:84px;margin:0 auto 30px;border-radius:24px;display:grid;place-items:center;
    background:linear-gradient(140deg,rgba(45,212,191,.28),rgba(56,189,248,.14));border:1px solid rgba(94,234,212,.4);box-shadow:0 0 60px rgba(45,212,191,.25)}
  .pw-mark svg{width:46px;height:46px;stroke:#7ff3e0;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
  .pw-eyebrow{font-size:22px;font-weight:700;letter-spacing:.34em;text-transform:uppercase;color:#5eead4}
  .pw-title{font-size:132px;font-weight:800;letter-spacing:-.035em;line-height:1.02;margin:20px 0 0;
    background:linear-gradient(180deg,#ffffff 30%,#bcd0ee);-webkit-background-clip:text;background-clip:text;color:transparent}
  .pw-h2{font-size:76px;font-weight:800;letter-spacing:-.03em;line-height:1.05;margin:18px 0 0}
  .pw-sub{font-size:36px;font-weight:500;color:rgba(226,236,250,.84);margin-top:26px;line-height:1.35}
  .pw-line{width:140px;height:3px;margin:38px auto 0;border-radius:3px;background:linear-gradient(90deg,transparent,#2dd4bf,transparent)}
  .pw-foot{position:absolute;bottom:46px;left:0;right:0;z-index:1;text-align:center;font-size:18px;letter-spacing:.1em;color:rgba(226,236,250,.5)}
  .pw-grid{display:grid;gap:26px;margin-top:58px;text-align:left}
  .pw-tile{background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.13);border-radius:24px;padding:34px 30px 36px;
    box-shadow:0 24px 60px rgba(0,0,0,.25)}
  .pw-tile .ic{width:66px;height:66px;border-radius:18px;display:grid;place-items:center;
    background:linear-gradient(140deg,rgba(45,212,191,.26),rgba(56,189,248,.12));border:1px solid rgba(94,234,212,.38)}
  .pw-tile svg{width:36px;height:36px;stroke:#7ff3e0;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
  .pw-tile h3{font-size:30px;font-weight:700;margin:24px 0 10px;letter-spacing:-.01em}
  .pw-tile p{font-size:20px;line-height:1.45;color:rgba(226,236,250,.74);margin:0}
  .pw-grid.five{gap:20px}
  .pw-grid.five .pw-tile{padding:28px 24px 30px}
  .pw-grid.five .pw-tile h3{font-size:26px;margin-top:20px}
  .pw-grid.five .pw-tile p{font-size:18.5px}
  .pw-chip{display:inline-flex;align-items:center;gap:16px;margin-top:44px;padding:10px 26px 10px 10px;border-radius:999px;
    background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.15);font-size:24px;font-weight:600;color:#e6eefb}
  .pw-av{width:50px;height:50px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(140deg,#2dd4bf,#14b8a6);
    color:#04201c;font-weight:800;font-size:19px}
  .pw-av svg{width:24px;height:24px;stroke:#04201c;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  .pw-next{margin-top:58px;font-size:32px;font-weight:600;color:#e6eefb;letter-spacing:.01em}
  .pw-next b{color:#5eead4;font-weight:700}
  #pw-prev{position:fixed;inset:0;z-index:2147483630;display:grid;place-items:center;pointer-events:none;opacity:0;
    background:rgba(6,12,24,.58);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);transition:opacity .5s ease}
  #pw-prev.on{opacity:1}
  #pw-prev .doc{position:relative;transform:translateY(26px) scale(.97);transition:transform .6s cubic-bezier(.2,.7,.2,1);
    background:#fff;border-radius:10px;box-shadow:0 40px 100px rgba(0,0,0,.5);padding:14px;margin-top:-70px}
  #pw-prev.on .doc{transform:none}
  #pw-prev img{display:block;max-width:76vw;max-height:72vh;border-radius:4px}
  #pw-prev .lbl{position:absolute;left:50%;top:-58px;transform:translateX(-50%);white-space:nowrap;padding:10px 22px;border-radius:999px;
    background:rgba(8,15,29,.86);color:#fff;font:600 21px/1.2 ${FONT};box-shadow:0 10px 30px rgba(0,0,0,.3)}`;

  const store = {
    get<T>(k: string): T | null {
      try { return JSON.parse(sessionStorage.getItem(k) ?? "null") as T | null; } catch { return null; }
    },
    set(k: string, v: unknown) {
      try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* opaque origin */ }
    },
  };
  let mem: Record<string, unknown> = {}; // fallback where sessionStorage is not available
  const getState = <T,>(k: string) => (store.get<T>(k) ?? (mem[k] as T | undefined) ?? null);
  const setState = (k: string, v: unknown) => { mem = { ...mem, [k]: v }; store.set(k, v); };

  const host = () => document.body ?? document.documentElement;
  const ensureStyle = () => {
    if (document.getElementById("pw-ov-style") || !document.documentElement) return;
    const s = document.createElement("style");
    s.id = "pw-ov-style";
    s.textContent = CSS;
    (document.head ?? document.documentElement).appendChild(s);
  };

  // Captions: the narration split into short lines, each shown for its share of the audio by length.
  const chunks = (text: string): string[] => {
    const out: string[] = [];
    for (const s of text.split(/(?<=[.;:])\s+/)) {
      if (s.length <= 84) { out.push(s); continue; }
      const mid = s.length / 2;
      let cut = -1;
      for (const m of s.matchAll(/,\s/g)) if (cut < 0 || Math.abs(m.index! - mid) < Math.abs(cut - mid)) cut = m.index!;
      if (cut > 25 && cut < s.length - 25) out.push(s.slice(0, cut + 1), s.slice(cut + 2));
      else out.push(s);
    }
    return out;
  };
  type Cap = { text: string; start: number; dur: number };
  let shown = "";
  const tick = () => {
    if (!document.documentElement) return;
    ensureStyle();
    const cap = getState<Cap>("pw-cap");
    let box = document.getElementById("pw-cap");
    if (!cap) { box?.classList.remove("on"); return; }
    const t = Date.now() - cap.start;
    if (!box) {
      if (t > cap.dur) return;
      box = document.createElement("div");
      box.id = "pw-cap";
      box.setAttribute("aria-hidden", "true");
      box.innerHTML = `<div class="pill"></div>`;
      host().appendChild(box);
      shown = "";
    }
    // Centre on the content column when the app sidebar is showing.
    const side = [...document.querySelectorAll("nav")].find((n) => { const r = n.getBoundingClientRect(); return r.left < 4 && r.height > 500 && r.width < 420; });
    box.style.left = side && !document.documentElement.classList.contains("pw-carded") ? `${side.getBoundingClientRect().width}px` : "0";
    if (t > cap.dur + 150) { box.classList.remove("on"); return; }
    const parts = chunks(cap.text);
    const total = parts.reduce((n, p) => n + p.length + 12, 0);
    let acc = 0;
    let line = parts[parts.length - 1];
    for (const p of parts) { acc += p.length + 12; if (t < (acc / total) * cap.dur) { line = p; break; } }
    const pill = box.firstElementChild as HTMLElement;
    if (line !== shown) {
      pill.textContent = line;
      if (shown && box.classList.contains("on")) pill.animate([{ opacity: 0.15, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "ease-out" });
      shown = line;
    }
    requestAnimationFrame(() => box!.classList.add("on"));
  };

  // Title cards: a new card fades in over the old one; state is kept so a page load puts it straight back.
  const mountCard = (html: string, instant: boolean) => {
    ensureStyle();
    const old = [...document.querySelectorAll(".pw-card")];
    const c = document.createElement("div");
    c.className = instant ? "pw-card instant on" : "pw-card";
    c.setAttribute("aria-hidden", "true");
    c.innerHTML = html;
    host().appendChild(c);
    document.documentElement.classList.add("pw-carded");
    if (!instant) requestAnimationFrame(() => requestAnimationFrame(() => c.classList.add("on")));
    old.forEach((o) => setTimeout(() => o.remove(), 900));
  };
  const keepCard = () => {
    const st = getState<{ html: string }>("pw-card");
    if (st && !document.querySelector(".pw-card") && document.body) mountCard(st.html, true);
  };

  const api = {
    caption(text: string, start: number, dur: number) { setState("pw-cap", { text, start, dur }); shown = ""; tick(); },
    card(html: string) { setState("pw-card", { html }); mountCard(html, false); },
    cardOut() {
      setState("pw-card", null);
      document.documentElement.classList.remove("pw-carded");
      document.querySelectorAll(".pw-card").forEach((c) => { c.classList.remove("on"); setTimeout(() => c.remove(), 900); });
    },
    preview(src: string, label: string) {
      ensureStyle();
      document.getElementById("pw-prev")?.remove();
      const p = document.createElement("div");
      p.id = "pw-prev";
      p.setAttribute("aria-hidden", "true");
      p.innerHTML = `<div class="doc"><div class="lbl"></div><img alt=""></div>`;
      (p.querySelector(".lbl") as HTMLElement).textContent = label;
      (p.querySelector("img") as HTMLImageElement).src = src;
      host().appendChild(p);
      document.documentElement.classList.add("pw-previewing");
      requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add("on")));
    },
    previewOut() {
      const p = document.getElementById("pw-prev");
      if (!p) return;
      p.classList.remove("on");
      document.documentElement.classList.remove("pw-previewing");
      setTimeout(() => p.remove(), 700);
    },
  };
  w.__pw = api;
  // Put a card back as soon as <body> exists (before the first paint where possible), then keep both in place:
  // hydration may drop foreign nodes, the ticker re-adds them.
  const mo = new MutationObserver(() => { if (document.body) { mo.disconnect(); keepCard(); tick(); } });
  if (document.body) { keepCard(); } else mo.observe(document, { childList: true, subtree: true });
  setInterval(() => { keepCard(); tick(); }, 80);
}

export async function installOverlay(page: Page): Promise<void> {
  await page.addInitScript(overlayRuntime);
}

/** The runtime on the current document (init scripts do not run for every document, e.g. after setContent). */
async function ready(page: Page): Promise<void> {
  await page.evaluate(overlayRuntime);
}

type Pw = { caption(t: string, s: number, d: number): void; card(h: string): void; cardOut(): void; preview(s: string, l: string): void; previewOut(): void };

export async function caption(page: Page, text: string, start: number, dur: number): Promise<void> {
  await ready(page);
  await page.evaluate(([t, s, d]) => (window as unknown as { __pw: Pw }).__pw.caption(t, s, d), [text, start, dur] as const);
}
export async function card(page: Page, html: string): Promise<void> {
  await ready(page);
  await page.evaluate((h) => (window as unknown as { __pw: Pw }).__pw.card(h), html);
}
export async function cardOut(page: Page): Promise<void> {
  await ready(page);
  await page.evaluate(() => (window as unknown as { __pw: Pw }).__pw.cardOut());
}
export async function preview(page: Page, src: string, label: string): Promise<void> {
  await ready(page);
  await page.evaluate(([s, l]) => (window as unknown as { __pw: Pw }).__pw.preview(s, l), [src, label] as const);
}
export async function previewOut(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __pw?: Pw }).__pw?.previewOut());
}

// ---------------------------------------------------------------------------------------------------- scenes
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const at = (ms: number) => `style="animation-delay:${Math.round(ms)}ms"`;

export const ICONS = {
  shield: svg(`<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m8.8 12.2 2.3 2.3 4.3-4.6"/>`),
  manager: svg(`<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M8.5 10h7M8.5 13.5h7M8.5 17h4"/>`),
  drafting: svg(`<path d="M3.5 20.5 8 19l10.6-10.6a2.1 2.1 0 0 0-3-3L5 16z"/><path d="m14 7 3 3"/><path d="M13 20.5h7.5"/>`),
  qa: svg(`<circle cx="12" cy="12" r="8.5"/><path d="m8.3 12.2 2.5 2.5 5-5.2"/>`),
  admin: svg(`<circle cx="9" cy="8.5" r="3.3"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17.5" cy="15.5" r="2.2"/><path d="M17.5 11.3v2M17.5 17.7v2M21.7 15.5h-2M15.3 15.5h-2"/>`),
  down: svg(`<path d="M12 4v12M7 11l5 5 5-5"/><path d="M5 20h14"/>`),
  fast: svg(`<path d="M13 3 5 13.5h6l-1 7.5 8-10.5h-6z"/>`),
  trail: svg(`<path d="M7 3.5h7.5L19 8v12.5H7z"/><path d="M14 3.5V8h5"/><path d="m9.8 14.2 2 2 3.6-3.8"/>`),
  intake: svg(`<path d="M4 13.5 6.3 5.6A1.5 1.5 0 0 1 7.7 4.5h8.6a1.5 1.5 0 0 1 1.4 1.1l2.3 7.9v5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z"/><path d="M4 13.5h4.5l1.2 2.2h4.6l1.2-2.2H20"/>`),
  client: svg(`<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.6 6.6 8.4 6.2 8.4-6.2"/>`),
  list: svg(`<path d="M9.5 6.5h10M9.5 12h10M9.5 17.5h10"/><path d="m3.8 6.4 1.3 1.3 2.2-2.4M3.8 11.9l1.3 1.3 2.2-2.4M3.8 17.4l1.3 1.3 2.2-2.4"/>`),
  person: svg(`<circle cx="12" cy="7.5" r="3.6"/><path d="M5 20.5c.8-4 3.6-6.3 7-6.3s6.2 2.3 7 6.3"/>`),
  gate: svg(`<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="m8 12.4 2.7 2.7L16.2 9.5"/>`),
};

type IconName = keyof typeof ICONS;

/** What the cards say for one product. `next` is trusted markup written in code. */
export type Brand = {
  product: string;
  title: string;
  tagline: string;
  mark: IconName;
  rolesTitle: string;
  outcomes: [IconName, string][];
  next: string;
};
export const DESIGNGUARD: Brand = {
  product: "DesignGuard",
  title: "DesignGuard",
  tagline: "Drawing compliance, checked before it leaves the office",
  mark: "shield",
  rolesTitle: "Who uses it",
  outcomes: [["down", "Fewer errors reach clients"], ["fast", "Faster checks"], ["trail", "Clear audit trail"]],
  next: "Next: <b>RDMS integration</b> · <b>AI Quality Gate</b>",
};

export function introScene(brand: Brand = DESIGNGUARD): string {
  return `<div class="pw-wrap">
    <div class="pw-mark pw-in" ${at(150)}>${ICONS[brand.mark]}</div>
    <div class="pw-eyebrow pw-in" ${at(450)}>RDMS Modules</div>
    <div class="pw-title pw-in" ${at(750)}>${esc(brand.title)}</div>
    <div class="pw-sub pw-in" ${at(1250)}>${esc(brand.tagline)}</div>
    <div class="pw-line pw-in" ${at(1650)}></div>
  </div>
  <div class="pw-foot pw-in" ${at(2100)}>Realcognita · Internal demo · Sample data</div>`;
}

export type RoleTile = { icon: IconName; name: string; does: string };

/** `delays` reveal each tile as the narration names it. */
export function rolesScene(tiles: RoleTile[], delays: number[], brand: Brand = DESIGNGUARD): string {
  return `<div class="pw-wrap" style="max-width:1720px">
    <div class="pw-eyebrow pw-in" ${at(100)}>${esc(brand.product)}</div>
    <div class="pw-h2 pw-in" ${at(300)}>${esc(brand.rolesTitle)}</div>
    <div class="pw-grid${tiles.length > 4 ? " five" : ""}" style="grid-template-columns:repeat(${tiles.length},1fr)">
      ${tiles.map((t, i) => `<div class="pw-tile pw-in" ${at(delays[i])}><div class="ic">${ICONS[t.icon]}</div><h3>${esc(t.name)}</h3><p>${esc(t.does)}</p></div>`).join("")}
    </div>
  </div>
  <div class="pw-foot">Realcognita · Internal demo · Sample data</div>`;
}

/** `user` null: a party that does not sign in (the client, through a link). */
export function roleCard(icon: IconName, role: string, does: string, user: string | null, brand: Brand = DESIGNGUARD): string {
  const initials = (user ?? "").replace(/\(.*\)/, "").trim().split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  const chip = user
    ? `<span class="pw-av">${esc(initials)}</span>Signing in as ${esc(user)}`
    : `<span class="pw-av">${ICONS.client}</span>No sign-in · the secure link from the approval email`;
  return `<div class="pw-wrap">
    <div class="pw-mark pw-in" ${at(100)}>${ICONS[icon]}</div>
    <div class="pw-eyebrow pw-in" ${at(300)}>${esc(brand.product)} · Role</div>
    <div class="pw-h2 pw-in" style="font-size:96px" ${at(500)}>${esc(role)}</div>
    <div class="pw-sub pw-in" ${at(800)}>${esc(does)}</div>
    <div class="pw-chip pw-in" ${at(1150)}>${chip}</div>
  </div>
  <div class="pw-foot">Realcognita · Internal demo · Sample data</div>`;
}

export function outroScene(delays: number[], nextAt: number, brand: Brand = DESIGNGUARD): string {
  return `<div class="pw-wrap" style="max-width:1500px">
    <div class="pw-mark pw-in" ${at(100)}>${ICONS[brand.mark]}</div>
    <div class="pw-eyebrow pw-in" ${at(300)}>${esc(brand.product)}</div>
    <div class="pw-grid" style="grid-template-columns:repeat(${brand.outcomes.length},1fr);margin-top:40px">
      ${brand.outcomes.map(([ic, t], i) => `<div class="pw-tile pw-in" ${at(delays[i])}><div class="ic">${ICONS[ic]}</div><h3 style="margin-bottom:0;text-wrap:balance">${esc(t)}</h3></div>`).join("")}
    </div>
    <div class="pw-next pw-in" ${at(nextAt)}>${brand.next}</div>
  </div>
  <div class="pw-foot">Realcognita · Internal demo · Sample data</div>`;
}

export const BLANK_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>RDMS Modules</title></head>
<body style="margin:0;background:#071126"></body></html>`;
