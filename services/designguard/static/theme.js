// Shared UI behaviour for every page: light/dark theme + button ripple.
// Theme follows the OS by default; the toggle stores an override only when it differs from the OS.
(() => {
  const root = document.documentElement, mq = matchMedia("(prefers-color-scheme: dark)");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const system = () => (mq.matches ? "dark" : "light");
  const current = () => root.dataset.theme || system();
  const fade = () => { root.classList.add("theming"); clearTimeout(fade.t); fade.t = setTimeout(() => root.classList.remove("theming"), 500); };
  const label = () => document.querySelectorAll(".theme").forEach((b) =>
    b.setAttribute("aria-label", current() === "dark" ? "Switch to light mode" : "Switch to dark mode"));

  function setTheme(next) {
    try {
      if (next === system()) { delete root.dataset.theme; localStorage.removeItem("dg_theme"); }
      else { root.dataset.theme = next; localStorage.setItem("dg_theme", next); }
    } catch (_) { root.dataset.theme = next; }
    label();
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".theme");
    if (!btn) return;
    const next = current() === "dark" ? "light" : "dark";
    btn.classList.remove("flash"); void btn.offsetWidth; btn.classList.add("flash");
    if (!document.startViewTransition || reduced) { fade(); setTheme(next); return; }
    // Circular reveal growing from the toggle button.
    const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(() => setTheme(next)).ready.then(() => {
      root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 650, easing: "cubic-bezier(.2,.7,.2,1)", pseudoElement: "::view-transition-new(root)" });
    }).catch(() => {});
  });
  mq.addEventListener("change", () => { fade(); label(); });
  label();

  // Sidebar open/close on desktop (#navToggle beside the logo). Phones/tablets use the top-bar drawer button instead.
  // Choice is remembered; with no choice, laptops (≤1180px) get the icon rail and wider screens the full sidebar.
  const DESKTOP = 860;
  const navPref = () => { try { return localStorage.getItem("dg_nav"); } catch (_) { return null; } };
  const railOn = () => root.classList.contains("nav-rail");
  const navLabel = () => {
    const b = document.getElementById("navToggle");
    if (!b || innerWidth <= DESKTOP) return;
    const t = railOn() ? "Expand sidebar" : "Collapse sidebar";
    b.setAttribute("aria-label", t); b.title = t + " (Ctrl+B)"; b.setAttribute("aria-expanded", String(!railOn()));
  };
  const applyNav = () => {
    const p = navPref();
    root.classList.toggle("nav-rail", innerWidth > DESKTOP && (p ? p === "collapsed" : innerWidth <= 1180));
    navLabel();
  };
  const toggleNav = () => {
    const next = !railOn();
    try { localStorage.setItem("dg_nav", next ? "collapsed" : "expanded"); } catch (_) {}
    if (!reduced) { root.classList.add("nav-anim"); clearTimeout(toggleNav.t); toggleNav.t = setTimeout(() => root.classList.remove("nav-anim"), 450); }
    root.classList.toggle("nav-rail", next);
    navLabel();
  };
  document.addEventListener("click", (e) => { if (e.target.closest("#navToggle")) toggleNav(); });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b" && innerWidth > DESKTOP) { e.preventDefault(); toggleNav(); }
  });
  addEventListener("resize", applyNav);
  applyNav();

  // Hovering a field shows its full value (long names can be shortened with … in narrow fields).
  document.addEventListener("pointerover", (e) => {
    const f = e.target.closest("input:not([type=checkbox]):not([type=file]), select");
    if (!f) return;
    const text = f.tagName === "SELECT" ? f.selectedOptions[0]?.textContent : f.value;
    f.title = text && text.trim() ? text.trim() : "";
  });

  // Sign-in / sign-out transition: branded overlay, then navigate. Static markup only.
  window.dgTransition = (title, sub, href) => {
    if (reduced) { location.href = href; return; }
    const o = document.createElement("div");
    o.className = "auth-overlay";
    o.setAttribute("role", "status");
    o.innerHTML = '<div class="auth-card"><div class="auth-ring"><img src="/brand/realcognita-mark.png" alt="" width="44" height="45"></div>'
      + '<p class="auth-msg"></p><p class="auth-sub"></p><div class="auth-bar"><i></i></div></div>';
    o.querySelector(".auth-msg").textContent = title;
    o.querySelector(".auth-sub").textContent = sub;
    document.body.appendChild(o);
    document.body.classList.add("leaving");
    requestAnimationFrame(() => requestAnimationFrame(() => o.classList.add("show")));
    setTimeout(() => { location.href = href; }, 1000);
  };

  // Click ripple on buttons.
  document.addEventListener("pointerdown", (e) => {
    const b = e.target.closest(".btn, .menu, .exit, .qg main button:not(.back)");
    if (!b || b.disabled || reduced) return;
    const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2;
    const dot = document.createElement("span");
    dot.className = "ripple";
    dot.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    b.appendChild(dot);
    dot.addEventListener("animationend", () => dot.remove());
  });

  // Branded replacement for prompt()/confirm(). Resolves to the trimmed text (input mode),
  // true (confirm mode) or null when cancelled. All text is set with textContent.
  const ICONS = {
    user: '<path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="7" r="4"/>',
    sign: '<path d="M9 12l2 2 4-4"/><path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z"/>',
    warn: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  };
  window.dgAsk = (o = {}) => new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "dg-dialog" + (o.danger ? " danger" : "");
    d.innerHTML = `<form method="dialog" class="dg-card">
      <button type="button" class="dg-x" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="dg-head"><span class="dg-icon"><svg viewBox="0 0 24 24">${ICONS[o.icon] || ICONS[o.danger ? "warn" : "user"]}</svg></span>
        <div><h2 class="dg-title"></h2><p class="dg-msg"></p></div></div>
      <p class="dg-context" hidden></p>
      ${o.input ? '<label class="f dg-field"><span class="dg-label"></span><input autocomplete="off" maxlength="120"></label><div class="dg-chips"></div>' : ""}
      <div class="dg-actions"><button type="button" class="btn dg-cancel"></button><button type="submit" class="btn ${o.danger ? "dg-danger" : "primary"} dg-ok"></button></div>
    </form>`;
    const $ = (s) => d.querySelector(s), input = $("input"), ok = $(".dg-ok");
    $(".dg-title").textContent = o.title || "Confirm";
    $(".dg-msg").textContent = o.message || "";
    if (o.context) { $(".dg-context").textContent = o.context; $(".dg-context").hidden = false; }
    ok.textContent = o.ok || (o.input ? "Save" : "Confirm");
    $(".dg-cancel").textContent = o.cancel || "Cancel";
    if (input) {
      $(".dg-label").textContent = o.label || "";
      input.value = o.value || ""; input.placeholder = o.placeholder || "";
      const sync = () => { ok.disabled = !input.value.trim(); };
      input.addEventListener("input", sync); sync();
      (o.suggest || []).forEach((s) => {
        const c = document.createElement("button");
        c.type = "button"; c.className = "dg-chip"; c.textContent = s;
        c.onclick = () => { input.value = s; sync(); input.focus(); };
        $(".dg-chips").appendChild(c);
      });
    }
    let result = null;
    const close = (v) => {
      result = v;
      if (reduced) { d.close(); return; }
      d.classList.add("closing");
      setTimeout(() => d.close(), 180);
    };
    $("form").addEventListener("submit", (e) => { e.preventDefault(); if (!ok.disabled) close(input ? input.value.trim() : true); });
    $(".dg-cancel").onclick = $(".dg-x").onclick = () => close(null);
    d.addEventListener("cancel", (e) => { e.preventDefault(); close(null); });
    d.addEventListener("click", (e) => { if (e.target === d) close(null); });   // backdrop
    d.addEventListener("close", () => { d.remove(); resolve(result); });
    document.body.appendChild(d);
    d.showModal();
    (input || (o.danger ? $(".dg-cancel") : ok)).focus();   // destructive: Enter cancels by default
  });
})();
