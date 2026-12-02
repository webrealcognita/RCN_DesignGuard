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

  // Hovering a field shows its full value (long names can be shortened with … in narrow fields).
  document.addEventListener("pointerover", (e) => {
    const f = e.target.closest("input:not([type=checkbox]):not([type=file]), select");
    if (!f) return;
    const text = f.tagName === "SELECT" ? f.selectedOptions[0]?.textContent : f.value;
    f.title = text && text.trim() ? text.trim() : "";
  });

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
})();
