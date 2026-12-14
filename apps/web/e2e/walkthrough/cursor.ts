import type { Locator, Page } from "@playwright/test";

/** Visible cursor dot that follows the mouse, with a short ripple on click. Pure DOM/CSS, never takes pointer events. */
export async function installCursor(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const setup = () => {
      if (document.getElementById("pw-cursor")) return;
      const style = document.createElement("style");
      style.textContent = `
        #pw-cursor{position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;
          background:rgba(229,57,53,.85);border:2px solid #fff;box-shadow:0 0 6px rgba(0,0,0,.5);
          pointer-events:none;z-index:2147483647;transition:transform .05s linear}
        .pw-ripple{position:fixed;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;
          border:3px solid rgba(229,57,53,.9);pointer-events:none;z-index:2147483646;
          animation:pw-ripple .55s ease-out forwards}
        @keyframes pw-ripple{from{transform:scale(.5);opacity:1}to{transform:scale(3.2);opacity:0}}`;
      document.head.appendChild(style);
      const dot = document.createElement("div");
      dot.id = "pw-cursor";
      dot.setAttribute("aria-hidden", "true");
      // Start where the mouse was on the previous page (the real mouse does not move on a page load), not at 0,0.
      let last: { x: number; y: number } | null = null;
      try { last = JSON.parse(sessionStorage.getItem("pw-cursor") ?? "null"); } catch { /* opaque origin */ }
      if (last) { dot.style.left = `${last.x}px`; dot.style.top = `${last.y}px`; } else dot.style.opacity = "0";
      document.body.appendChild(dot);
      document.addEventListener("mousemove", (e) => {
        dot.style.left = `${e.clientX}px`;
        dot.style.top = `${e.clientY}px`;
        dot.style.opacity = "";
        try { sessionStorage.setItem("pw-cursor", JSON.stringify({ x: e.clientX, y: e.clientY })); } catch { /* opaque origin */ }
      }, true);
      // Hydration can drop the node; put it back.
      setInterval(() => { if (!dot.isConnected && document.body) document.body.appendChild(dot); }, 200);
      document.addEventListener("mousedown", (e) => {
        const r = document.createElement("div");
        r.className = "pw-ripple";
        r.style.left = `${e.clientX}px`;
        r.style.top = `${e.clientY}px`;
        document.body.appendChild(r);
        setTimeout(() => r.remove(), 650);
      }, true);
    };
    if (document.body) setup();
    else document.addEventListener("DOMContentLoaded", setup);
  });
}

/** Glide the mouse to the centre of an element (visible motion), then click it. */
export async function glideClick(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 20 });
  await target.click();
}

/** Glide the mouse over an element without clicking. */
export async function glideTo(page: Page, target: Locator): Promise<void> {
  const box = await target.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 20 });
}
