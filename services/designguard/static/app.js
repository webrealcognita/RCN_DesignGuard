"use strict";
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STATUSES = ["FAIL", "REVIEW", "VERIFY", "PASS"];
const OUTCOME_LABEL = { ACTION_REQUIRED: "Action required", REVIEW_REQUIRED: "Review required", NO_BREACHES: "No breaches found" };
let META = null, P = null, TAB = "details", FILTER = "issues", DRAFT = null, LIST = [], DFILTER = "all";

async function api(path, opts = {}) {
  const headers = opts.body && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {};
  const r = await fetch(path, { ...opts, headers });
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try { const j = await r.json(); if (j.detail) msg = typeof j.detail === "string" ? j.detail : j.detail.map((d) => d.msg).join("; "); } catch (_) {}
    throw new Error(msg);
  }
  if (opts.method && opts.method !== "GET" && path !== "/api/activity") setTimeout(loadActivity, 250);
  return (r.headers.get("content-type") || "").includes("json") ? r.json() : r;
}
const TOAST_ICON = {
  ok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  err: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v6M12 17v.01"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};
// Notification card: icon, optional title, message, dismiss, countdown bar (pauses on hover).
function toast(msg, err = false, title = "") {
  const t = $("#toast"), ms = err ? 6000 : 3400;
  const hide = () => t.classList.remove("show");
  clearTimeout(toast.h);
  const icon = document.createElement("span"); icon.className = "ticon"; icon.innerHTML = err ? TOAST_ICON.err : TOAST_ICON.ok;
  const body = document.createElement("div"); body.className = "tbody";
  if (title) { const b = document.createElement("b"); b.textContent = title; body.append(b); }
  const text = document.createElement("span"); text.textContent = msg; body.append(text);
  const close = document.createElement("button"); close.type = "button"; close.className = "tclose";
  close.setAttribute("aria-label", "Dismiss"); close.innerHTML = TOAST_ICON.close; close.onclick = hide;
  const bar = document.createElement("i"); bar.className = "tbar";
  t.replaceChildren(icon, body, close, bar);
  t.style.setProperty("--tdur", ms + "ms");
  t.className = ""; void t.offsetWidth; t.className = "show" + (err ? " err" : "");
  toast.h = setTimeout(hide, ms);
  t.onmouseenter = () => clearTimeout(toast.h);
  t.onmouseleave = () => { toast.h = setTimeout(hide, 1600); };
}
async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) btn.disabled = false; }
}
const fmt = (v, u) => v == null ? "—" : `${Number(v.toFixed(2))}${u === "%" ? "%" : u ? " " + u : ""}`;
const libName = (kind, id) => {
  if (!id) return "None";
  const list = kind === "clients" ? META.libraries.clients : (META.libraries[kind][P?.state] || []);
  return (list.find((x) => x.id === id) || { name: id }).name;
};

/* ---------------------------------------------------------------- sidebar */
const initials = (n) => ((String(n || "").match(/[A-Za-z0-9]+/g) || ["?"]).slice(0, 2).map((w) => w[0]).join("")).toUpperCase();
async function refreshList() {
  const items = LIST = await api("/api/projects");
  $("#projCount").textContent = items.length;
  $("#projFilterWrap").hidden = items.length < 6;          // filter box only once the list gets long
  $("#projectList").innerHTML = items.length ? items.map((p) => `
    <li><button data-id="${esc(p.id)}" aria-current="${P && P.id === p.id}" title="${esc(p.name)}">
      <span class="pav ${esc(p.outcome || "NONE")}" aria-hidden="true">${esc(initials(p.name))}<i></i></span>
      <span class="ptext"><b>${esc(p.name)}</b>
        <small>${esc(p.state || "-")} · ${p.outcome ? esc(OUTCOME_LABEL[p.outcome]) : "Not assessed"}</small></span>
      <svg class="pchev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
    </button></li>`).join("")
    : `<li class="pempty"><b>No projects yet</b><span>Start one with New assessment above.</span></li>`;
  applySearch();
}
const matches = (p, q) => !q || [p.name, p.address, p.suburb, p.state].join(" ").toLowerCase().includes(q);
function applySearch() {
  const q = $("#search").value.trim().toLowerCase(), f = $("#projFilter").value.trim().toLowerCase();
  $("#projectList").querySelectorAll("button[data-id]").forEach((b) => {
    const p = LIST.find((x) => x.id === b.dataset.id) || {};
    b.parentElement.hidden = !(matches(p, q) && matches(p, f)); });
  document.querySelectorAll("#recent tr[data-id]").forEach((tr) => {
    tr.hidden = !matches(LIST.find((p) => p.id === tr.dataset.id) || {}, q); });
}
$("#projFilter").oninput = applySearch;
$("#search").oninput = applySearch;
/* ---------------------------------------------------------------- responsive drawer + motion helpers */
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
function setDrawer(open) {
  document.body.classList.toggle("nav-open", open);
  if (innerWidth > 860) return;   // desktop: theme.js owns the button (collapse/expand sidebar)
  $("#menuBtn").setAttribute("aria-expanded", String(open));
  $("#menuBtn").setAttribute("aria-label", open ? "Close menu" : "Open menu");
}
$("#menuBtn").onclick = () => setDrawer(!document.body.classList.contains("nav-open"));
$("#scrim").onclick = () => setDrawer(false);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") setDrawer(false); });
// Count-up for KPI numbers whenever a view renders.
function countUp() {
  document.querySelectorAll(".stat b:not([data-c]), .kpi b:not([data-c])").forEach((el) => {
    el.dataset.c = "1"; const end = Number(el.textContent);
    if (REDUCED || !Number.isFinite(end) || end === 0) return;
    const t0 = performance.now(), dur = 700;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(end * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step); };
    el.textContent = "0"; requestAnimationFrame(step);
  });
}
new MutationObserver(countUp).observe($("#main"), { childList: true, subtree: true });
function setNav() {
  setDrawer(false);
  const cur = ["guide", "reference"].includes(TAB) ? "guides" : TAB;
  document.querySelectorAll(".nav[data-view]").forEach((b) => b.setAttribute("aria-current", !P && cur === b.dataset.view ? "page" : "false"));
}
const go = (view) => { P = null; DRAFT = null; TAB = view; render(); refreshList(); };
document.querySelectorAll(".nav[data-view]").forEach((b) => (b.onclick = () => go(b.dataset.view)));
$("#homeBtn").onclick = () => go("");
$("#projectList").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-id]"); if (b) openProject(b.dataset.id);
});
$("#demoBtn").onclick = (e) => busy(e.currentTarget, async () => {
  DRAFT = null; P = await api("/api/demo", { method: "POST" }); TAB = "measures";
  toast("Training example loaded. Review the measurements, then run the assessment.");
  await refreshList(); render();
});
async function openProject(id, tab) {
  DRAFT = null;
  P = await api(`/api/projects/${id}`); TAB = tab || (P.results ? "results" : P.files.length ? "measures" : "drawings");
  await refreshList(); render();
}

/* ---------------------------------------------------------------- layout */
function render() {
  window.scrollTo(0, 0);
  setNav();
  const m = $("#main");
  const views = { rules: renderRules, actions: renderActions, reports: renderReports, settings: renderSettings,
    guides: renderGuides, guide: renderGuide, reference: renderReference };
  if (!P && views[TAB]) return views[TAB]();
  if (!P && TAB !== "details") return renderDashboard();
  if (!P) { m.innerHTML = pageHead("NEW ASSESSMENT", "New assessment", "Set the property, client and overlays. The rules applied are chosen from these details.") + detailsForm(); bindDetails(); return; }
  m.innerHTML = titleBlock() + steps() + `<section id="tab"></section>`;
  m.querySelectorAll(".stepper .step").forEach((b) => (b.onclick = () => { TAB = b.dataset.tab; render(); }));
  ({ details: () => { $("#tab").innerHTML = detailsForm() + `<div id="rulesPreview"></div>`; bindDetails(); loadRulesPreview(); },
     drawings: renderDrawings, measures: renderMeasures, results: renderResults, revisions: renderRevisions })[TAB]();
}
function renderDashboard() {
  const sum = (k) => LIST.reduce((a, p) => a + ((p.summary || {})[k] || 0), 0);
  const pending = LIST.filter((p) => !p.outcome).length;
  const stat = (cls, icon, label, n, sub) => `<div class="stat"><span class="${cls}">${icon}${label}</span><b>${n}</b><small>${sub}</small></div>`;
  const keep = (p) => DFILTER === "all" || (DFILTER === "issues" ? p.outcome && p.outcome !== "NO_BREACHES" : p.outcome === "NO_BREACHES");
  const pills = (s) => s ? STATUSES.map((k) => `<span class="tag ${k}" title="${k}">${k[0]} ${s[k]}</span>`).join(" ") : `<span class="muted">—</span>`;
  const rows = LIST.filter(keep).map((p) => `<tr class="link" data-id="${esc(p.id)}">
      <td><div class="proj"><span class="rev">${esc(p.revision || "—")}</span><span><b><a href="#" data-open="${esc(p.id)}">${esc(p.name)}</a></b>
        <span class="muted">${esc([p.address, p.suburb].filter(Boolean).join(", "))}</span></span></div></td>
      <td>${esc(p.state || "—")}</td><td><div class="row" style="gap:6px">${pills(p.summary)}</div></td>
      <td>${p.outcome ? `<span class="dot ${p.outcome}">${OUTCOME_LABEL[p.outcome]}</span>` : `<span class="dot muted">Not assessed</span>`}</td>
      <td class="muted" style="white-space:nowrap">${esc((p.created || "").slice(0, 10))}</td></tr>`).join("");
  $("#main").innerHTML = `<section class="hero">
      <svg viewBox="0 0 200 200" aria-hidden="true"><path d="M100 8 182 55v90l-82 47-82-47V55z" stroke="#2DD67F" stroke-opacity=".10"/>
        <path d="M108 52 150 76 108 100 66 76z" stroke="#2DD67F" stroke-opacity=".14"/><path d="M108 78 150 102 108 126 66 102z" stroke="#00A59E" stroke-opacity=".14"/>
        <path d="M108 104 150 128 108 152 66 128z" stroke="#00A59E" stroke-opacity=".14"/></svg>
      <div class="hero-head"><div><h1>Compliance overview</h1>
        <p>Catch issues before documentation reaches the client.</p></div>
        <button class="btn cta" onclick="document.getElementById('newBtn').click()">
          <svg viewBox="0 0 24 24" aria-hidden="true" style="stroke-width:2.2"><path d="M12 5v14M5 12h14"/></svg>New assessment</button></div>
      <div class="stats">
        ${stat("", "", "Projects", LIST.length, `${pending} not assessed yet`)}
        ${stat("f", `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m9 9 6 6M15 9l-6 6"/></svg>`, "FAIL", sum("FAIL"), "Breaches of validated rules")}
        ${stat("v", `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.5 20h19z"/><path d="M12 10v4M12 17v.01"/></svg>`, "VERIFY", sum("VERIFY"), "Missing or conflicting evidence")}
        ${stat("r", `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13"/></svg>`, "REVIEW", sum("REVIEW"), "Draft-rule breaches for a reviewer")}
      </div></section>
    <div class="cols">
      <section class="card" aria-labelledby="recent-h"><div class="card-h"><h2 id="recent-h">Recent assessments</h2>
        <div class="seg" role="group" aria-label="Filter assessments">${[["all", "All"], ["issues", "With issues"], ["clear", "No breaches found"]]
          .map(([k, l]) => `<button data-d="${k}" aria-pressed="${DFILTER === k}">${l}</button>`).join("")}</div></div>
        <div class="scroll"><table id="recent" style="min-width:720px"><thead><tr><th scope="col">Project</th><th scope="col">State</th>
          <th scope="col">Findings</th><th scope="col">Status</th><th scope="col">Created</th></tr></thead>
          <tbody>${rows || `<tr><td colspan="5" class="muted">No projects in this view. Load the training example or start a new assessment.</td></tr>`}</tbody></table></div></section>
      <aside><section class="panel"><div class="row" style="justify-content:space-between"><h3>Recent activity</h3>
        <button class="nread" type="button" onclick="event.stopPropagation();document.getElementById('bellBtn').click()">View all</button></div>
        <ul class="nlist compact" id="dashActivity">${ACT.slice(0, 5).map(actItem).join("") || `<li class="nempty">No activity yet.</li>`}</ul></section>
      <section class="panel"><h3>How findings are graded</h3><p class="hint">Every finding shows the rule, design value, sheet location and corrective action.</p>
    <div class="legend">
      <span class="tag FAIL">FAIL</span><span>Confirmed breach of a validated rule.</span>
      <span class="tag REVIEW">REVIEW</span><span>A draft rule appears to be breached. Needs a qualified reviewer's assessment.</span>
      <span class="tag VERIFY">VERIFY</span><span>Evidence is missing or conflicting. Never treated as compliant.</span>
      <span class="tag PASS">PASS</span><span>Evidence meets the rule (indicative only for draft rules).</span>
    </div></section>
      <section class="panel"><h3>Quick start</h3><p class="hint">Load the sample package to see a full assessment.</p>
        <button class="btn primary" onclick="document.getElementById('demoBtn').click()">Load training example</button></section></aside></div>`;
  $("#main").querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => { DFILTER = b.dataset.d; renderDashboard(); }));
  $("#recent").onclick = (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) { e.preventDefault(); openProject(tr.dataset.id); } };
  applySearch();
}
function titleBlock() {
  const cell = (k, v, cls = "") => `<div class="${cls}"><span class="k">${k}</span><span class="v" title="${esc(v)}">${esc(v || "—")}</span></div>`;
  return `<div class="titleblock">${cell("Project", P.name || P.address, "name")}${cell("State", P.state)}
    ${cell("Council", libName("councils", P.council))}${cell("Estate", libName("estates", P.estate))}${cell("Client", libName("clients", P.client))}</div>`;
}
function steps() {
  const files = P?.files?.length || 0, R = P?.results;
  const s = [
    ["details", "Project", !!P, P ? "Details saved" : "Add details"],
    ["drawings", "Drawings", files > 0, files ? `${files} file${files > 1 ? "s" : ""}` : "Upload drawings"],
    ["measures", "Measurements", !!R, R ? "Confirmed" : files ? "Check values" : "After upload"],
    ["results", "Results", !!R, R ? OUTCOME_LABEL[R.outcome] : "Not run yet"],
    ["revisions", "Revisions", false, files >= 2 ? "Compare files" : "Optional"],
  ];
  const tick = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>`;
  const arrow = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`;
  return `<nav class="stepper" role="tablist" aria-label="Assessment steps">${s.map(([k, l, done, sub], i) => {
    const cur = TAB === k, cls = cur ? "current" : done ? "done" : "todo";
    const btn = `<button class="step ${cls}${k === "results" && R ? " o-" + R.outcome : ""}" role="tab" data-tab="${k}" aria-selected="${cur}">
      <span class="sdot">${done && !cur ? tick : i + 1}</span><span class="stx"><b>${l}</b><small>${esc(sub)}</small></span></button>`;
    return i ? `<span class="sconn${done || cur ? " on" : ""}" aria-hidden="true"><i></i>${arrow}</span>${btn}` : btn;
  }).join("")}</nav>`;
}

/* ---------------------------------------------------------------- 1. project details */
function options(list, sel, none = "None / not applicable") {
  return `<option value="">${none}</option>` + list.map((o) => `<option value="${esc(o.id)}" ${o.id === sel ? "selected" : ""}>${esc(o.name)}${o.status === "draft" ? " (draft)" : ""}</option>`).join("");
}
function detailsForm() {
  const d = DRAFT || P || { state: "VIC", overlays: [] };
  const st = d.state;
  const unconfigured = !META.libraries.states_configured.includes(st);
  return `<div class="panel"><h3>Property and client</h3>
    <p class="hint">The rules applied are chosen from these details: national, state, council, estate and builder requirements.</p>
    <form id="pform" class="grid" autocomplete="off">
      <label class="f">Project name<input name="name" value="${esc(d.name)}" placeholder="e.g. Lot 12 Smith St"></label>
      <label class="f">State or territory<select name="state">${Object.entries(META.states).map(([k, v]) => `<option value="${k}" ${k === st ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
      <label class="f">Suburb<input name="suburb" value="${esc(d.suburb)}"></label>
      <label class="f">Property address<input name="address" value="${esc(d.address)}"></label>
      <label class="f">Lot / plan<input name="lot" value="${esc(d.lot)}"></label>
      <label class="f">Local council<select name="council">${options(META.libraries.councils[st] || [], d.council, "Not configured yet")}</select></label>
      <label class="f">Zone<select name="zone"><option value="">Unknown</option>${META.zones.map((z) => `<option ${z === d.zone ? "selected" : ""}>${z}</option>`).join("")}</select></label>
      ${st === "WA" ? `<label class="f">Density code (R-Code)<select name="density_code"><option value="">Not set</option>${DENSITY_CODES.map((c) => `<option ${c === d.density_code ? "selected" : ""}>${c}</option>`).join("")}</select></label>` : ""}
      <label class="f">Estate / developer<select name="estate">${options(META.libraries.estates[st] || [], d.estate)}</select></label>
      <label class="f">Client / builder<select name="client">${options(META.libraries.clients, d.client)}</select></label>
      <label class="f">Drafter<input name="drafter" value="${esc(d.drafter)}"></label>
      <label class="f">Revision<input name="revision" value="${esc(d.revision)}"></label>
    </form>
    <p class="f muted" style="margin:14px 0 6px;font-size:13px">Overlays and site constraints</p>
    <div class="checks" id="overlays">${Object.entries(META.overlays).map(([k, v]) => `<label><input type="checkbox" value="${k}" ${(d.overlays || []).includes(k) ? "checked" : ""}> ${k} <span class="muted">${esc(v)}</span></label>`).join("")}</div>
    ${unconfigured ? `<p class="warn">No state rule library is configured for ${esc(META.states[st])} yet. Only national rules will apply.</p>` : ""}
    <div class="row" style="margin-top:16px"><button class="btn primary" id="saveDetails">${P ? "Save changes" : "Create project"}</button>
    ${P ? `<button class="btn danger" id="delProject">Delete project</button>` : ""}</div></div>`;
}
function bindDetails() {
  const form = $("#pform");
  form.state.onchange = () => { DRAFT = { ...(P || {}), ...collect(), council: "", estate: "" }; render(); };
  $("#saveDetails").onclick = (e) => busy(e.currentTarget, async () => {
    const body = collect(); DRAFT = null;
    P = P ? await api(`/api/projects/${P.id}`, { method: "PUT", body: JSON.stringify(body) })
          : await api("/api/projects", { method: "POST", body: JSON.stringify(body) });
    toast(P.files.length ? "Changes saved. Re-run the assessment to update results." : "Project saved. Upload the drawings next.");
    TAB = P.files.length ? "details" : "drawings"; await refreshList(); render();
  });
  const del = $("#delProject");
  if (del) del.onclick = async (e) => {
    const btn = e.currentTarget;
    if (!await dgAsk({ danger: true, title: "Delete this project?", message: "The project, its uploaded drawings and its results are removed. This can't be undone.",
      context: P.name || P.address || "", ok: "Delete project" })) return;
    busy(btn, async () => { await api(`/api/projects/${P.id}`, { method: "DELETE" }); P = null; TAB = ""; await refreshList(); render(); toast("Project deleted."); });
  };
}
function collect() {
  const f = new FormData($("#pform")); const o = Object.fromEntries(f.entries());
  o.overlays = [...document.querySelectorAll("#overlays input:checked")].map((i) => i.value);
  return o;
}
async function loadRulesPreview() {
  const rules = await api(`/api/projects/${P.id}/rules`);
  const on = rules.filter((r) => r.applies), v = on.filter((r) => r.validated).length;
  const byLayer = {}; on.forEach((r) => (byLayer[r.layer] = (byLayer[r.layer] || 0) + 1));
  $("#rulesPreview").innerHTML = `<div class="panel"><h3>Rules that will be checked</h3>
    <p class="hint">${on.length} rules apply (${v} validated, ${on.length - v} draft). ${rules.length - on.length} loaded rules don't apply to this zone or overlay.</p>
    <table><thead><tr><th>Rule</th><th>Requirement</th><th>Layer</th><th>Status</th></tr></thead><tbody>
    ${on.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.title)}<br><small class="muted">${esc(r.clause)}</small></td><td>${esc(r.layer)}</td>
      <td>${r.validated ? `<span class="tag ok">validated</span>` : `<span class="tag draft">draft</span>`}</td></tr>`).join("")}</tbody></table></div>`;
}

/* ---------------------------------------------------------------- 2. drawings */
function renderDrawings() {
  const files = P.files;
  $("#tab").innerHTML = `<div id="guideNotice"></div><div class="panel"><h3>Drawing package</h3>
    <p class="hint">Upload PDF or DXF drawings. Text such as "FRONT SETBACK 4.5 m" or "SITE AREA 448 m²" is read with its location on the sheet. Scanned drawings without text need manual measurements.</p>
    <div class="drop" id="drop"><p style="margin:0 0 10px">Drop PDF or DXF files here</p>
      <label class="btn">Choose files<input type="file" id="fileIn" accept=".pdf,.dxf" multiple hidden></label></div></div>
    ${files.length ? `<div class="panel"><table><thead><tr><th>File</th><th>Pages</th><th>Values found</th><th></th></tr></thead><tbody>
    ${files.map((f) => { const n = Object.values(f.measures).reduce((a, v) => a + v.length, 0);
      return `<tr><td><a href="/api/projects/${P.id}/files/${f.id}" target="_blank" rel="noopener">${esc(f.name)}</a>
        ${f.warnings.map((w) => `<p class="warn">${esc(w)}</p>`).join("")}</td><td>${f.pages}</td><td>${n}</td>
        <td><button class="btn danger" data-del="${f.id}">Remove</button></td></tr>`; }).join("")}</tbody></table>
      <div class="row" style="margin-top:14px"><button class="btn primary" onclick="TAB='measures';render()">Review measurements</button></div></div>` : ""}`;
  const drop = $("#drop");
  const upload = (list) => busy(null, async () => {
    for (const file of list) { const fd = new FormData(); fd.append("file", file);
      await api(`/api/projects/${P.id}/files`, { method: "POST", body: fd }); toast(`Read ${file.name}`); }
    P = await api(`/api/projects/${P.id}`); render();
  });
  $("#fileIn").onchange = (e) => upload(e.target.files);
  ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => upload(e.dataTransfer.files));
  if (P.state === "WA") guideNotice(P);
  $("#tab").querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => busy(b, async () => {
    await api(`/api/projects/${P.id}/files/${b.dataset.del}`, { method: "DELETE" }); P = await api(`/api/projects/${P.id}`); render(); })));
}

/* ---------------------------------------------------------------- 3. measurements */
async function renderMeasures() {
  const M = await api(`/api/projects/${P.id}/measurements`);
  const where = (e) => e.source === "Manual input" ? "" : `${esc(e.source)}${e.page ? " p." + e.page : ""}`;
  const row = (m) => {
    const vals = (m.drawing_values || []).map((e) => `${fmt(e.value, m.unit)} <small class="muted">${where(e)}</small>`).join("<br>");
    const state = m.derived ? (m.value == null ? `<span class="tag missing">${m.reason}</span>` : `<span class="tag ok">calculated</span>`)
      : m.conflict ? `<span class="tag conflict">conflict</span>` : m.discrepancy ? `<span class="tag conflict">differs from drawing</span>`
      : m.value == null ? `<span class="tag missing">missing</span>` : "";
    return `<tr><td>${esc(m.label)}</td><td>${m.derived ? `<small class="muted">from ${m.inputs.map((k) => esc(META.measures[k].label)).join(" ÷ ")}</small>` : vals || '<span class="muted">Not found</span>'}</td>
      <td>${m.derived ? "" : `<input type="number" step="any" min="0" name="${m.key}" value="${m.manual_value ?? ""}" aria-label="${esc(m.label)} (${esc(m.unit)})"> <small class="muted">${esc(m.unit)}</small>`}</td>
      <td><b>${fmt(m.value, m.unit)}</b> ${state}</td></tr>`;
  };
  const base = Object.values(M).filter((m) => !m.derived), der = Object.values(M).filter((m) => m.derived);
  $("#tab").innerHTML = `<div class="panel"><h3>Confirm the measurements</h3>
    <p class="hint">Values read from the drawings are shown with their sheet. Enter a measurement to override or fill a gap. If an entered value differs from the drawing, the assessment uses yours and flags the drawing for correction.</p>
    <table id="mtable"><thead><tr><th>Measure</th><th>From drawings</th><th>Manual entry</th><th>Used</th></tr></thead>
    <tbody>${base.map(row).join("")}<tr><th colspan="4">Calculated</th></tr>${der.map(row).join("")}</tbody></table>
    <div class="row" style="margin-top:16px"><button class="btn" id="saveM">Save measurements</button><button class="btn primary" id="runA">Save and run assessment</button></div></div>`;
  const save = async () => {
    const body = {}; $("#mtable").querySelectorAll("input").forEach((i) => (body[i.name] = i.value === "" ? null : Number(i.value)));
    await api(`/api/projects/${P.id}/measurements`, { method: "PUT", body: JSON.stringify(body) });
  };
  $("#saveM").onclick = (e) => busy(e.currentTarget, async () => { await save(); toast("Measurements saved."); renderMeasures(); });
  $("#runA").onclick = (e) => busy(e.currentTarget, async () => {
    await save(); await api(`/api/projects/${P.id}/assess`, { method: "POST" });
    P = await api(`/api/projects/${P.id}`); TAB = "results"; FILTER = "issues"; await refreshList(); render(); toast("Assessment complete.");
  });
}

/* ---------------------------------------------------------------- 4. results */
function renderResults() {
  const R = P.results;
  if (!R) {
    $("#tab").innerHTML = `<div class="panel"><h3>Not assessed yet</h3><p class="hint">Confirm the measurements, then run the assessment.</p>
      <button class="btn primary" onclick="TAB='measures';render()">Go to measurements</button></div>`; return;
  }
  const s = R.summary, issues = s.FAIL + s.REVIEW + s.VERIFY;
  const list = R.findings.filter((f) => FILTER === "all" || (FILTER === "issues" ? f.status !== "PASS" : f.status === FILTER));
  const pdfs = P.files.filter((f) => f.type === "pdf");
  $("#tab").innerHTML = `<div class="outcome ${R.outcome}"><strong>${esc(R.outcome_text)}</strong>
      <span class="muted">${R.rules_applied} rules checked (${R.rules_validated} validated, ${R.rules_draft} draft) · assessed ${esc(R.assessed_at.replace("T", " "))}</span></div>
    <div class="row"><a class="btn primary" href="/api/projects/${P.id}/report.pdf" target="_blank" rel="noopener">Open PDF report</a>
      <a class="btn" href="/api/projects/${P.id}/report.csv">Download CSV</a>
      ${pdfs.map((f) => `<a class="btn" href="/api/projects/${P.id}/annotated/${f.id}.pdf" target="_blank" rel="noopener">Marked-up ${esc(f.name)}</a>`).join("")}
      <button class="btn" id="rerun">Re-run assessment</button></div>
    <div class="filters" role="group" aria-label="Filter findings">
      ${[["issues", `Needs attention (${issues})`], ...STATUSES.map((k) => [k, `${k} (${s[k]})`]), ["all", `All (${R.findings.length})`]]
        .map(([k, l]) => `<button data-f="${k}" aria-pressed="${FILTER === k}">${l}</button>`).join("")}</div>
    ${list.map(card).join("") || `<p class="muted">Nothing in this view.</p>`}`;
  $("#tab").querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { FILTER = b.dataset.f; renderResults(); }));
  $("#tab").querySelectorAll("[data-track]").forEach((b) => (b.onclick = () => busy(b, async () => {
    const f = R.findings.find((x) => x.fid === b.dataset.track);
    const owner = await dgAsk({ input: true, icon: "user", title: "Create tracked action",
      message: "Who will fix this? The action goes on the Actions board as Open.",
      context: f ? `${f.rule_id} · ${f.title}` : "", label: "Action owner (name or role)",
      placeholder: "e.g. Jane Smith or Drafting team", suggest: ["Drafting team", "Design manager", "Reviewer"], ok: "Create action" });
    if (owner === null) return;
    await api(`/api/projects/${P.id}/actions`, { method: "POST", body: JSON.stringify({ fid: b.dataset.track, owner }) });
    P = await api(`/api/projects/${P.id}`); renderResults(); toast("Action added to the Actions board."); })));
  $("#rerun").onclick = (e) => busy(e.currentTarget, async () => {
    await api(`/api/projects/${P.id}/assess`, { method: "POST" }); P = await api(`/api/projects/${P.id}`); renderResults(); toast("Assessment updated."); });
}
function card(f) {
  const tracked = (P.actions || []).some((a) => a.fid === f.fid);
  const act = f.status === "PASS" ? "" : tracked
    ? `<span class="ftracked"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>Tracked on Actions board</span>`
    : `<button class="btn sm" data-track="${esc(f.fid)}">Create tracked action</button>`;
  return `<article class="finding ${f.status}">
    <header><span class="tag ${f.status}">${f.status}</span><h4>${esc(f.fid)} ${esc(f.title)}</h4>
      <span class="muted fmeta">${esc(f.layer)} · ${esc(f.rule_id)}</span>${f.validated ? "" : `<span class="tag draft">draft rule</span>`}
      <span class="fact-act">${act}</span></header>
    <div class="facts"><div><span>Required</span>${esc(f.requirement)}</div><div><span>Design</span>${esc(f.actual)}</div>
      <div><span>Location</span>${esc(f.location)}</div><div><span>Clause</span>${esc(f.clause)}</div></div>
    <div class="fbody${f.corrective_action ? "" : " one"}">
      <div class="why"><span class="flabel">Why it was flagged</span><p>${esc(f.explanation)}</p></div>
      ${f.corrective_action ? `<div class="fix"><span class="flabel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>Corrective action</span><p>${esc(f.corrective_action)}</p></div>` : ""}
    </div></article>`;
}

/* ---------------------------------------------------------------- shared page header */
const pageHead = (eyebrow, title, sub, extra = "") => `<div class="pagehead"><div>
  <h1>${title}</h1><p>${sub}</p></div>${extra}</div>`;
const kpis = (items) => `<div class="kpis">${items.map(([l, n, cls = ""]) => `<div class="kpi"><span>${l}</span><b class="${cls}">${n}</b></div>`).join("")}</div>`;

/* ---------------------------------------------------------------- rule library (read-only) */
let RFILTER = "all";
async function renderRules() {
  const all = await api("/api/rules");
  const draft = all.filter((r) => !r.validated);
  const list = all.filter((r) => RFILTER === "all" || (RFILTER === "draft" ? !r.validated : r.validated));
  $("#main").innerHTML = pageHead("REVIEWER QUEUE", "Rule library", "Every rule loaded across national, state, council, estate and client layers.") +
    kpis([["Rules loaded", all.length], ["Validated", all.length - draft.length, "pass"], ["Draft · awaiting reviewer", draft.length, "review"]]) +
    `<p class="note">Draft rules can only raise REVIEW, never FAIL. A rule becomes validated when a named, qualified reviewer records
      <span class="mono">validated_by</span> and <span class="mono">validated_on</span> in its library. DesignGuard never approves rules itself.</p>
    <section class="card"><div class="card-h"><h2>Rules</h2><div class="seg" role="group" aria-label="Filter rules">
      ${[["all", "All"], ["draft", "Draft"], ["validated", "Validated"]].map(([k, l]) => `<button data-r="${k}" aria-pressed="${RFILTER === k}">${l}</button>`).join("")}</div></div>
      <div class="scroll"><table style="min-width:760px"><thead><tr><th>Rule</th><th>Clause / source</th><th>Layer</th><th>Library</th><th>Status</th></tr></thead><tbody>
      ${list.map((r) => `<tr><td><span class="mono muted" style="font-size:12px">${esc(r.id)}</span><br><b>${esc(r.title)}</b></td>
        <td>${esc(r.clause || "—")}${r.source ? `<br><small class="muted">${esc(r.source)}</small>` : ""}</td><td>${esc(r.layer)}</td>
        <td>${esc(r.library)}<br><small class="muted">${esc(r.library_status)}${r.library_version ? " · v" + esc(r.library_version) : ""}</small></td>
        <td>${r.validated ? `<span class="tag ok">validated</span>${r.validated_by ? `<br><small class="muted">${esc(r.validated_by)} · ${esc(r.validated_on || "")}</small>` : ""}`
          : `<span class="tag draft">draft</span>`}</td></tr>`).join("")}</tbody></table></div></section>`;
  $("#main").querySelectorAll("[data-r]").forEach((b) => (b.onclick = () => { RFILTER = b.dataset.r; renderRules(); }));
}

/* ---------------------------------------------------------------- action tracking board */
const STAGES = ["Open", "In progress", "Re-check", "Sign-off", "Closed"];
async function renderActions() {
  const acts = await api("/api/actions");
  const col = (st) => { const items = acts.filter((a) => a.status === st);
    return `<section class="col" aria-label="${st}"><h2>${st} <span class="muted">${items.length}</span></h2>${items.map((a) => `
      <article class="acard"><div class="row" style="gap:6px"><span class="tag ${a.finding_status}">${a.finding_status}</span>
        <span class="mono muted" style="font-size:11px">${esc(a.rule_id)}</span></div>
        <b>${esc(a.title)}</b><a href="#" data-p="${esc(a.project_id)}" style="font-size:12.5px">${esc(a.project)}</a>
        ${a.action ? `<small class="muted">${esc(a.action)}</small>` : ""}
        <small>Owner: ${esc(a.owner || "Unassigned")}${a.signed_off_by ? ` · Signed off: ${esc(a.signed_off_by)}` : ""}</small>
        <label class="f">Stage<select data-a="${esc(a.id)}" data-pid="${esc(a.project_id)}">${STAGES.map((s) => `<option ${s === a.status ? "selected" : ""}>${s}</option>`).join("")}</select></label>
      </article>`).join("") || `<p class="muted" style="font-size:13px">Nothing here.</p>`}</section>`; };
  $("#main").innerHTML = pageHead("WORKFLOW", "Action tracking", "Findings turned into tracked work: Open → In progress → Re-check → Sign-off → Closed.") +
    kpis([["Open actions", acts.filter((a) => a.status !== "Closed").length], ["Awaiting sign-off", acts.filter((a) => a.status === "Sign-off").length, "review"],
      ["Closed", acts.filter((a) => a.status === "Closed").length, "pass"]]) +
    (acts.length ? `<div class="board">${STAGES.map(col).join("")}</div>`
      : `<section class="panel"><h3>No tracked actions yet</h3><p class="hint">Open a project's Results and choose "Create tracked action" on a finding.</p></section>`);
  $("#main").querySelectorAll("[data-p]").forEach((l) => (l.onclick = (e) => { e.preventDefault(); openProject(l.dataset.p, "results"); }));
  $("#main").querySelectorAll("select[data-a]").forEach((s) => (s.onchange = () => busy(s, async () => {
    const a = acts.find((x) => x.id === s.dataset.a), body = { status: s.value, owner: a.owner, due: a.due, note: a.note };
    if (s.value === "Closed" && !a.signed_off_by) {
      const who = await dgAsk({ input: true, icon: "sign", title: "Reviewer sign-off",
        message: "Closing an action needs a named reviewer. Their name is recorded with the sign-off.",
        context: `${a.rule_id || ""} ${a.title || ""}`.trim(), label: "Reviewer name", placeholder: "Full name", ok: "Sign off and close" });
      if (!who) { s.value = a.status; return; }
      body.signed_off_by = who;
    }
    await api(`/api/projects/${s.dataset.pid}/actions/${a.id}`, { method: "PUT", body: JSON.stringify(body) });
    toast(`Moved to ${s.value}.`); renderActions();
  })));
}

/* ---------------------------------------------------------------- reports */
function renderReports() {
  const done = LIST.filter((p) => p.outcome);
  $("#main").innerHTML = pageHead("OUTPUTS", "Reports", "Assessment reports for each assessed project: PDF for issue, CSV for tracking.") +
    `<section class="card"><div class="scroll"><table style="min-width:680px"><thead><tr><th>Project</th><th>Outcome</th><th>Findings</th><th>Downloads</th></tr></thead><tbody>
    ${done.map((p) => `<tr><td><b>${esc(p.name)}</b><br><small class="muted">${esc([p.address, p.suburb].filter(Boolean).join(", "))}</small></td>
      <td><span class="dot ${p.outcome}">${OUTCOME_LABEL[p.outcome]}</span></td>
      <td><div class="row" style="gap:6px">${STATUSES.map((k) => `<span class="tag ${k}">${k[0]} ${(p.summary || {})[k] ?? 0}</span>`).join("")}</div></td>
      <td><div class="row"><a class="btn primary" href="/api/projects/${esc(p.id)}/report.pdf" target="_blank" rel="noopener">PDF report</a>
        <a class="btn" href="/api/projects/${esc(p.id)}/report.csv">CSV</a></div></td></tr>`).join("")
      || `<tr><td colspan="4" class="muted">No assessed projects yet. Run an assessment to produce a report.</td></tr>`}</tbody></table></div></section>`;
}

/* ---------------------------------------------------------------- settings (read-only catalogue) */
function renderSettings() {
  const L = META.libraries;
  const libRows = (list, scope = "") => list.map((l) => `<tr><td><b>${esc(l.name)}</b><br><span class="mono muted" style="font-size:11px">${esc(l.id)}</span></td>
    <td>${esc(scope || "All")}</td><td><span class="tag ${l.status === "draft" ? "draft" : "ok"}">${esc(l.status)}</span></td><td>${l.rule_count}</td></tr>`).join("");
  const byState = (kind) => Object.entries(L[kind]).map(([st, list]) => libRows(list, st)).join("");
  const table = (title, rows) => `<section class="card"><div class="card-h"><h2>${title}</h2></div><div class="scroll"><table style="min-width:560px">
    <thead><tr><th>Library</th><th>State</th><th>Status</th><th>Rules</th></tr></thead><tbody>${rows || `<tr><td colspan="4" class="muted">None configured.</td></tr>`}</tbody></table></div></section>`;
  $("#main").innerHTML = pageHead("CONFIGURATION", "Clients, estates & access", "Rule libraries configured on this server. Edit the JSON under rules/ to change them.") +
    kpis([["States with a library", L.states_configured.length], ["Councils", Object.values(L.councils).flat().length],
      ["Estates", Object.values(L.estates).flat().length], ["Clients / builders", L.clients.length]]) +
    `<div class="cols"><div style="display:grid;gap:24px">${table("Clients / builders", libRows(L.clients))}${table("Councils", byState("councils"))}${table("Estates", byState("estates"))}</div>
    <aside><section class="panel"><h3>Access & roles</h3><p class="hint">Planned with Microsoft Entra ID single sign-on. This local build has no sign-in.</p>
      <div class="kv"><span><b>Drafter</b><br><small class="muted">Creates assessments, resolves actions</small></span></div>
      <div class="kv"><span><b>Reviewer</b><br><small class="muted">Validates rules, signs off actions</small></span></div>
      <div class="kv"><span><b>Admin</b><br><small class="muted">Manages clients, estates and users</small></span></div></section></aside></div>`;
}

/* ---------------------------------------------------------------- revision comparison (project tab) */
let REV = null;
function renderRevisions() {
  const files = P.files;
  if (files.length < 2) { $("#tab").innerHTML = `<section class="panel"><h3>Compare revisions</h3>
    <p class="hint">Upload at least two drawing files (for example Rev A and Rev B) to compare the values read from each.</p>
    <button class="btn primary" onclick="TAB='drawings';render()">Upload drawings</button></section>`; return; }
  if (!REV || REV.pid !== P.id) REV = { pid: P.id, a: files[0].id, b: files[files.length - 1].id };
  const fa = files.find((f) => f.id === REV.a) || files[0], fb = files.find((f) => f.id === REV.b) || files[files.length - 1];
  const val = (f, k) => (f.measures[k] || [])[0]?.value ?? null;
  const keys = Object.keys(META.measures).filter((k) => val(fa, k) != null || val(fb, k) != null);
  const pick = (name, sel) => `<select name="${name}">${files.map((f) => `<option value="${esc(f.id)}" ${f.id === sel ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select>`;
  const rows = keys.map((k) => { const m = META.measures[k], a = val(fa, k), b = val(fb, k);
    const st = a == null ? ["added", "VERIFY"] : b == null ? ["removed", "FAIL"] : a === b ? ["same", "PASS"] : ["changed", "REVIEW"];
    return `<tr><td>${esc(m.label)}</td><td>${fmt(a, m.unit)}</td><td>${fmt(b, m.unit)}</td>
      <td>${a != null && b != null && a !== b ? fmt(b - a, m.unit) : "—"}</td><td><span class="tag ${st[1]}">${st[0]}</span></td></tr>`; }).join("");
  const changed = keys.filter((k) => val(fa, k) !== val(fb, k)).length;
  $("#tab").innerHTML = `<section class="panel"><h3>Compare revisions</h3>
    <p class="hint">Values read from each file. Changed values should be re-assessed before issue.</p>
    <form class="grid" id="revf"><label class="f">Earlier file${pick("a", fa.id)}</label><label class="f">Later file${pick("b", fb.id)}</label></form></section>
    ${kpis([["Measures compared", keys.length], ["Changed or missing", changed, changed ? "review" : "pass"]])}
    <section class="card"><div class="scroll"><table style="min-width:620px"><thead><tr><th>Measure</th><th>${esc(fa.name)}</th><th>${esc(fb.name)}</th><th>Change</th><th>Status</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="5" class="muted">No values read from either file.</td></tr>`}</tbody></table></div></section>`;
  $("#revf").onchange = (e) => { REV[e.target.name] = e.target.value; renderRevisions(); };
}

/* ---------------------------------------------------------------- activity feed (notifications) */
let ACT = [], AFILTER = "all";
const ACT_GROUP = { assess: "assess", report: "assess", action_created: "action", action_moved: "action", action_closed: "action",
  upload: "drawing", file_removed: "drawing", measurements: "drawing", sign_in: "session", sign_out: "session",
  guide_upload: "action", guide_rows: "action", guide_compare: "action", guide_review: "action", guide_publish: "action", guide_edit: "action", guide_delete: "action", reference_verify: "action" };
const ACT_ICON = {
  assess: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  action: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>',
  drawing: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
  session: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  project: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
};
const actGroup = (e) => ACT_GROUP[e.kind] || "project";
const seenTs = () => { try { return localStorage.getItem("dg_seen") || ""; } catch (_) { return ""; } };
function ago(ts) {
  const s = (Date.now() - Date.parse(ts)) / 1000;
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
function actItem(e) {
  const g = actGroup(e), tone = e.outcome ? ` ${e.outcome}` : "";
  const unread = e.ts > seenTs() ? " unread" : "";
  const proj = e.project ? (e.project_id ? `<a href="#" data-open="${esc(e.project_id)}">${esc(e.project)}</a>` : esc(e.project)) : "";
  return `<li class="nitem${unread}"><span class="nicon ${g}${tone}"><svg viewBox="0 0 24 24" aria-hidden="true">${ACT_ICON[g]}</svg></span>
    <div class="ntext"><p>${esc(e.text)}</p><small>${proj ? proj + " · " : ""}${esc(e.actor)} · <time datetime="${esc(e.ts)}" title="${esc(e.ts.replace("T", " "))}">${ago(e.ts)}</time></small></div></li>`;
}
function renderActivity() {
  const list = ACT.filter((e) => AFILTER === "all" || actGroup(e) === AFILTER);
  $("#notifList").innerHTML = list.map(actItem).join("") || `<li class="nempty">Nothing here yet. Actions you take appear here.</li>`;
  document.querySelectorAll("[data-af]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.af === AFILTER)));
}
async function loadActivity() {
  try { ACT = await api("/api/activity"); } catch (_) { return; }
  const unread = ACT.filter((e) => e.ts > seenTs()).length, badge = $("#bellCount");
  badge.hidden = !unread; badge.textContent = unread > 9 ? "9+" : String(unread);
  $("#bellBtn").setAttribute("aria-label", unread ? `Activity, ${unread} unread` : "Activity");
  if (!$("#notif").hidden) renderActivity();
  const dash = $("#dashActivity");
  if (dash) dash.innerHTML = ACT.slice(0, 5).map(actItem).join("") || `<li class="nempty">No activity yet.</li>`;
}
function markRead() {
  try { if (ACT[0]) localStorage.setItem("dg_seen", ACT[0].ts); } catch (_) {}
  loadActivity();
}
function setNotif(open) {
  $("#notif").hidden = !open; $("#bellBtn").setAttribute("aria-expanded", String(open));
  if (open) renderActivity(); else markRead();
}
$("#bellBtn").onclick = (e) => { e.stopPropagation(); setNotif($("#notif").hidden); };
$("#markRead").onclick = markRead;
document.querySelectorAll("[data-af]").forEach((b) => (b.onclick = () => { AFILTER = b.dataset.af; renderActivity(); }));
document.addEventListener("click", (e) => {
  const link = e.target.closest("[data-open]");
  if (link && e.target.closest(".nlist")) { e.preventDefault(); if (!$("#notif").hidden) setNotif(false); openProject(link.dataset.open); return; }
  if (!$("#notif").hidden && !e.target.closest(".bellwrap")) setNotif(false);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#notif").hidden) setNotif(false); });
setInterval(() => { if (!document.hidden) loadActivity(); }, 20000);

/* ---------------------------------------------------------------- boot */
// Sign-in screen is a UI preview only: no authentication in this local build (Entra ID SSO is on the backlog).
const entered = () => { try { return sessionStorage.getItem("dg_entered") === "1"; } catch (_) { return true; } };
if (!entered()) location.replace("/signin.html");
$("#signOut").onclick = () => {
  fetch("/api/activity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "sign_out" }), keepalive: true }).catch(() => {});
  try { sessionStorage.removeItem("dg_entered"); sessionStorage.setItem("dg_signedout", "1"); } catch (_) {}
  dgTransition("Signing you out…", "Your work is saved on this computer", "/signin.html");
};
(async () => {
  try { META = await api("/api/meta"); await refreshList(); await loadActivity(); TAB = ""; render();
    try { if (sessionStorage.getItem("dg_welcome") === "1") { sessionStorage.removeItem("dg_welcome"); setTimeout(() => toast("Signed in to the local test build.", false, "Welcome to DesignGuard"), 450); } } catch (_) {} }
  catch (e) { $("#main").innerHTML = `<p class="warn">Could not reach the DesignGuard server: ${esc(e.message)}. Start it with "python run.py".</p>`; }
})();

/* ---------------------------------------------------------------- global search (top bar) */
// Live results as you type: projects (name, address, suburb, state, status) and pages. ↑/↓ to move, Enter to open, Esc to close.
// Ctrl+K or "/" focuses the search from anywhere. The dashboard table and sidebar list still filter as before.
const PAGES = [
  ["Dashboard", "", "Overview, recent assessments and activity"], ["New assessment", "details", "Start a project and upload drawings"],
  ["Rule library", "rules", "Rules, clauses and validation status"], ["Actions", "actions", "Tracked actions and sign-off"],
  ["Reports", "reports", "PDF and CSV reports"], ["Quality Gate", "qg", "Client redlines and change register"], ["Settings", "settings", "Access, roles and data"],
];
let SHITS = [], SACTIVE = 0;
const hl = (text, q) => {
  const t = String(text ?? ""), terms = q.split(/\s+/).filter(Boolean);
  const term = terms.find((w) => t.toLowerCase().includes(w)); if (!term) return esc(t);
  const i = t.toLowerCase().indexOf(term);
  return esc(t.slice(0, i)) + "<mark>" + esc(t.slice(i, i + term.length)) + "</mark>" + esc(t.slice(i + term.length));
};
function searchProjects(q) {
  const terms = q.split(/\s+/).filter(Boolean);
  const hay = (p) => [p.name, p.address, p.suburb, p.state, p.revision, OUTCOME_LABEL[p.outcome] || "not assessed"].join(" ").toLowerCase();
  const score = (p) => { const n = String(p.name || "").toLowerCase(); return n.startsWith(terms[0]) ? 0 : n.includes(terms[0]) ? 1 : 2; };
  return LIST.filter((p) => terms.every((t) => hay(p).includes(t))).sort((a, b) => score(a) - score(b));
}
function renderSearch() {
  const box = $("#searchResults"), q = $("#search").value.trim().toLowerCase();
  const projects = q ? searchProjects(q).slice(0, 8) : LIST.slice(0, 5);
  const pages = q ? PAGES.filter(([l, , d]) => (l + " " + d).toLowerCase().includes(q)) : [];
  SHITS = [...projects.map((p) => ({ kind: "project", p })), ...pages.map((g) => ({ kind: "page", g }))];
  SACTIVE = Math.min(SACTIVE, Math.max(SHITS.length - 1, 0));
  let i = -1;
  const proj = (p) => { i++; return `<button type="button" class="sitem" role="option" data-i="${i}" aria-selected="${i === SACTIVE}">
      <span class="pav ${esc(p.outcome || "NONE")}" aria-hidden="true">${esc(initials(p.name))}<i></i></span>
      <span class="stext"><b>${hl(p.name, q)}</b><small>${[p.address, p.suburb].filter(Boolean).map((x) => hl(x, q)).join(", ") || "No address"} · ${esc(p.state || "-")}</small></span>
      <span class="sstat ${esc(p.outcome || "NONE")}">${p.outcome ? esc(OUTCOME_LABEL[p.outcome]) : "Not assessed"}</span></button>`; };
  const page = ([l, , d]) => { i++; return `<button type="button" class="sitem" role="option" data-i="${i}" aria-selected="${i === SACTIVE}">
      <span class="sico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
      <span class="stext"><b>${hl(l, q)}</b><small>${esc(d)}</small></span></button>`; };
  box.innerHTML = (projects.length ? `<p class="sgroup">${q ? `Projects <span>${searchProjects(q).length}</span>` : "Recent projects"}</p>${projects.map(proj).join("")}` : "")
    + (pages.length ? `<p class="sgroup">Pages</p>${pages.map(page).join("")}` : "")
    + (!SHITS.length ? `<div class="sempty"><b>No projects match “${esc($("#search").value.trim())}”</b>
        <span>Try a lot number, street or suburb.</span><button type="button" class="btn primary" id="sNew">Start a new assessment</button></div>` : "")
    + (SHITS.length ? `<p class="sfoot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></p>` : "");
  const n = $("#sNew"); if (n) n.onclick = () => { closeSearch(true); $("#newBtn").click(); };
}
function openSearch() { renderSearch(); $("#searchResults").hidden = false; $("#search").setAttribute("aria-expanded", "true"); }
function closeSearch(clear) {
  $("#searchResults").hidden = true; $("#search").setAttribute("aria-expanded", "false");
  if (clear) { $("#search").value = ""; applySearch(); }
}
function pickSearch(i) {
  const h = SHITS[i]; if (!h) return;
  closeSearch(true); $("#search").blur();
  if (h.kind === "project") openProject(h.p.id);
  else if (h.g[1] === "qg") location.href = "/qg/";
  else document.querySelector(h.g[1] ? `.nav[data-view="${h.g[1]}"]` : "#dashBtn").click();
}
$("#search").addEventListener("focus", openSearch);
$("#search").addEventListener("input", () => { SACTIVE = 0; openSearch(); });
$("#search").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault(); if (!SHITS.length) return;
    SACTIVE = (SACTIVE + (e.key === "ArrowDown" ? 1 : -1) + SHITS.length) % SHITS.length; renderSearch();
    $("#searchResults").querySelector(`[data-i="${SACTIVE}"]`)?.scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") { e.preventDefault(); pickSearch(SACTIVE); }
  else if (e.key === "Escape") { e.stopPropagation(); closeSearch(false); $("#search").blur(); }
});
$("#searchResults").addEventListener("mousedown", (e) => e.preventDefault());   // keep focus while clicking
$("#searchResults").addEventListener("click", (e) => { const b = e.target.closest(".sitem"); if (b) pickSearch(+b.dataset.i); });
$("#searchResults").addEventListener("mousemove", (e) => {
  const b = e.target.closest(".sitem"); if (!b || +b.dataset.i === SACTIVE) return;
  SACTIVE = +b.dataset.i; $("#searchResults").querySelectorAll(".sitem").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
});
$("#search").addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== $("#search")) closeSearch(false); }, 120));
document.addEventListener("keydown", (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) { e.preventDefault(); $("#search").focus(); $("#search").select(); }
});


/* ---------------------------------------------------------------- WA compliance guides */
const DENSITY_CODES = ["R2", "R2.5", "R5", "R10", "R12.5", "R15", "R17.5", "R20", "R25", "R30", "R35", "R40", "R50", "R60", "R80",
  "R-MD25", "R-MD30", "R-MD35", "R-MD40", "R-MD50", "R-MD60"];
const GSTATUS = { match: ["Matches R-Codes", "ok"], mismatch: ["Differs from R-Codes", "FAIL"], source_needed: ["Source needed", "VERIFY"],
  needs_judgement: ["Needs judgement", "REVIEW"], not_in_reference: ["Not in reference", "draft"] };
const keyLabel = (k) => { const m = k.match(/^(.*?)_(m2|m|pct)$/), b = (m ? m[1] : k).replace(/_/g, " ");
  return b[0].toUpperCase() + b.slice(1) + (m ? ` (${{ m: "m", m2: "m²", pct: "%" }[m[2]]})` : ""); };
const GDECISION = { accept: "Guide value accepted", correct: "Corrected", not_applicable: "Not applicable" };
let GUIDE = null, GTAB = "results", GFILTER = "attention", GCELL = null, GEDIT = false, REFCODE = "R40";
const parseLinks = (text) => String(text || "").split("\n").map((l) => l.split("|").map((x) => x.trim()))
  .filter((p) => p.length === 2 && /^https?:\/\//.test(p[1])).map(([label, url]) => ({ label, url }));
const reviewer = () => { try { return localStorage.getItem("dg_reviewer") || ""; } catch (_) { return ""; } };
const rememberReviewer = (n) => { try { localStorage.setItem("dg_reviewer", n); } catch (_) {} };
const askName = (title, message, ok) => dgAsk({ input: true, icon: "sign", title, message, ok, label: "Reviewer name",
  value: reviewer(), placeholder: "Full name" }).then((n) => { if (n) rememberReviewer(n); return n; });
const gchip = (s) => s ? `<span class="tag ${GSTATUS[s][1]}">${GSTATUS[s][0]}</span>` : `<span class="muted">Not checked</span>`;
const glinks = (links) => (links || []).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label || l.url)}</a>`).join(" · ");
const openGuide = (id, edit = false) => { GUIDE = id; GTAB = "results"; GFILTER = "attention"; GCELL = null; GEDIT = edit; TAB = "guide"; P = null; render(); };

async function renderGuides() {
  const [list, ref] = await Promise.all([api("/api/guides"), api("/api/reference/wa-rcodes")]);
  const lib = ref.library;
  $("#main").innerHTML = pageHead("WA COMPLIANCE", "Compliance guides",
    "Council and estate guides are checked against R-Codes Volume 1 and verified by a named reviewer. Only verified figures are used on drawings.",
    `<button class="btn primary" id="gUpBtn">Upload guide</button>`) +
    `<ol class="gflow"><li><b>1 · DesignGuard checks</b><span>Each figure is compared with the R-Codes table for its density code.</span></li>
      <li><b>2 · Results</b><span>Matches, differs, source needed or needs judgement, with table and page.</span></li>
      <li><b>3 · Human verification</b><span>A named reviewer accepts or corrects each figure, then publishes.</span></li></ol>
    <form class="panel" id="gUpload" hidden><h3>Upload a guide</h3>
      <div class="grid gup">
        <label class="f">Guide name<input name="name" required maxlength="200" placeholder="e.g. City of Wanneroo Residential Compliance Guide v7"></label>
        <label class="f">Authority<select name="authority"><option value="council">Council</option><option value="estate">Estate / developer</option><option value="state">State-wide</option></select></label>
        <label class="f">Short name<input name="authority_slug" required pattern="[a-z0-9-]+" maxlength="80" placeholder="e.g. wanneroo"></label>
        <label class="f">State<select name="state">${Object.entries(META.states).map(([k, v]) => `<option value="${k}" ${k === "WA" ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
      </div>
      <label class="f">Policy links (one per line: label | https://…)<textarea name="links" rows="2" placeholder="Wanneroo local planning policies | https://www.wanneroo.wa.gov.au/localplanningpolicies"></textarea></label>
      <label class="f">Guide PDF<input type="file" name="file" accept="application/pdf,.pdf" required></label>
      <div class="row" style="margin-top:12px"><button class="btn primary" type="submit">Upload and read rows</button><button class="btn" type="button" id="gUpCancel">Cancel</button></div></form>
    <section class="card"><div class="card-h"><div><h2>${esc(lib.name)}</h2><small class="muted">${esc(lib.edition)}</small></div>
      <div class="row">${ref.verified ? `<span class="tag ok">Verified by ${esc(lib.verified_by)} · ${esc(lib.verified_on)}</span>` : `<span class="tag VERIFY">Not verified</span>`}
      <button class="btn" id="refView">View reference values</button></div></div></section>
    <section class="card"><div class="card-h"><h2>Guides</h2></div><div class="scroll">
      <table class="gtable"><thead><tr><th>Guide</th><th>Rows</th><th>Matches</th><th>Differs</th><th>Source needed</th><th>Judgement</th><th>Decided</th><th>Status</th><th aria-label="Actions"></th></tr></thead><tbody>
      ${list.map((g) => `<tr class="click" data-g="${esc(g.id)}"><td><b>${esc(g.name)}</b><br><small class="muted">${esc(g.authority)} · ${esc(g.authority_slug)} · ${esc(g.state)}</small></td>
        <td>${g.rows}</td><td>${g.counts.match}</td><td>${g.counts.mismatch}</td><td>${g.counts.source_needed}</td><td>${g.counts.needs_judgement + g.counts.not_in_reference}</td>
        <td>${g.decided}/${g.cells}</td><td>${g.readable === false ? `<span class="tag FAIL">Text not readable</span>` : g.published_on ? `<span class="tag ok">Published ${esc(g.published_on)}</span>`
          : g.cells ? `<span class="tag REVIEW">In review</span>` : `<span class="tag draft">Not checked</span>`}</td>
        <td><button class="btn sm" data-ge="${esc(g.id)}" aria-label="Edit or delete ${esc(g.name)}">Edit</button></td></tr>`).join("")
        || `<tr><td colspan="9" class="muted">No guides yet. Upload a council or estate guide to start.</td></tr>`}</tbody></table></div></section>`;
  const form = $("#gUpload");
  $("#gUpBtn").onclick = () => { form.hidden = false; form.name.focus(); };
  $("#gUpCancel").onclick = () => { form.hidden = true; };
  $("#refView").onclick = () => { TAB = "reference"; render(); };
  $("#main").querySelectorAll("[data-g]").forEach((r) => (r.onclick = () => openGuide(r.dataset.g)));
  $("#main").querySelectorAll("[data-ge]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); openGuide(b.dataset.ge, true); }));
  form.onsubmit = (e) => { e.preventDefault(); busy(form.querySelector("[type=submit]"), async () => {
    const fd = new FormData(form);
    fd.set("links", JSON.stringify(parseLinks(fd.get("links"))));
    const g = await api("/api/guides", { method: "POST", body: fd });
    toast(g.readable ? `${g.rows.length} rows read. Confirm them against the PDF.` : "The PDF's text can't be read.", !g.readable);
    GUIDE = g.id; GTAB = "rows"; GFILTER = "attention"; GEDIT = false; TAB = "guide"; render();
  }); };
}

async function renderReference() {
  const ref = await api("/api/reference/wa-rcodes"), lib = ref.library;
  const codes = [...new Set(ref.items.map((i) => i.code).filter(Boolean))];
  const part = (c) => (parseFloat(c.replace(/^R-?MD/, "R").slice(1)) <= 25 ? "B" : "C");
  const items = ref.items.filter((i) => (i.code === REFCODE || i.part === part(REFCODE)) && !(i.conditions && i.conditions.wall_length && i.conditions.wall_length !== 9));
  $("#main").innerHTML = pageHead("WA COMPLIANCE", esc(lib.name), `${esc(lib.edition)}. Values entered from the published R-Codes; a named reviewer verifies them once before any guide can be decided.`,
    `<button class="btn" id="refBack">Back to guides</button>`) +
    `<p class="note">${glinks(lib.links)}${lib.notes ? `<br>${esc(lib.notes)}` : ""}</p>
    <section class="card"><div class="card-h"><div class="row">${ref.verified ? `<span class="tag ok">Verified by ${esc(lib.verified_by)} · ${esc(lib.verified_on)}</span>`
      : `<span class="tag VERIFY">Not verified</span><span class="muted">Editing any value clears verification.</span>`}</div>
      <div class="row gref"><label class="f" style="margin:0">Density code <select id="refCode">${codes.map((c) => `<option ${c === REFCODE ? "selected" : ""}>${c}</option>`).join("")}</select></label>
      ${ref.verified ? "" : `<button class="btn primary" id="refVerify">Verify reference library</button>`}</div></div>
      <div class="scroll"><table><thead><tr><th>Item</th><th>Value</th><th>Applies</th><th>Source</th></tr></thead><tbody>
      ${items.map((i) => `<tr><td><b>${esc(keyLabel(i.key))}</b><br><small class="mono muted">${esc(i.key)}</small>${i.conditions ? `<br><small class="muted">${esc(Object.entries(i.conditions).map(([k, v]) => `${k.replace("_", " ")} ≤ ${v === 999 ? "any" : v}`).join(", "))}</small>` : ""}</td>
        <td><b>${i.value}${esc(i.unit === "m2" ? " m²" : i.unit === "%" ? "%" : i.unit ? " " + i.unit : "")}</b> <small class="muted">${i.op}</small></td>
        <td>${i.code ? esc(i.code) : "Part " + esc(i.part)}</td><td>${esc(i.table)} · p.${i.page}<br><small class="muted">${esc(i.clause)}</small></td></tr>`).join("")}</tbody></table>
      <p class="hint" style="padding:0 22px 16px">Tables 2a/2b are shown for walls up to 9 m long; longer walls use the matching column of the table.</p></div></section>`;
  $("#refBack").onclick = () => go("guides");
  $("#refCode").onchange = (e) => { REFCODE = e.target.value; renderReference(); };
  const v = $("#refVerify");
  if (v) v.onclick = async () => {
    const n = await askName("Verify the R-Codes reference library?", "You confirm these values match the operative R-Codes Volume 1. Guides can be decided once this is verified.", "Verify");
    if (n) busy(v, async () => { await api("/api/reference/wa-rcodes/verify", { method: "POST", body: JSON.stringify({ by: n }) }); toast("Reference library verified."); renderReference(); });
  };
}

function guideCells(g) {
  const out = [];
  g.rows.forEach((r) => Object.keys(r.values).forEach((code) => out.push({ r, code, res: (r.results || {})[code], dec: (r.review || {})[code] })));
  return out;
}

async function renderGuide() {
  const [g, ref] = await Promise.all([api(`/api/guides/${GUIDE}`), api("/api/reference/wa-rcodes")]);
  const cells = guideCells(g), checked = cells.some((c) => c.res);
  const count = (s) => cells.filter((c) => c.res && c.res.status === s).length;
  const undecided = cells.filter((c) => c.res && !(c.dec && c.dec.decision));
  const tabs = [["rows", "Rows"], ["results", "Check results"], ["publish", "Publish"]];
  $("#main").innerHTML = pageHead(esc(g.authority.toUpperCase() + " GUIDE · " + g.state), esc(g.name),
    `Uploaded ${esc(g.uploaded_on.slice(0, 10))}${g.rows_confirmed_by ? ` · rows confirmed by ${esc(g.rows_confirmed_by)}` : " · rows not yet confirmed"}${g.published_on ? ` · published ${esc(g.published_on)} by ${esc(g.published_by || "")}` : ""}`,
    `<div class="row"><button class="btn" id="gEdit" aria-expanded="${GEDIT}">Edit details</button><button class="btn" id="gBack">All guides</button></div>`) +
    (GEDIT ? guideEditPanel(g) : "") +
    (g.links && g.links.length ? `<p class="note">${glinks(g.links)}</p>` : "") +
    (!ref.verified ? `<p class="note gwarn">R-Codes reference not yet verified. Results are shown, but rows can't be decided until a named reviewer verifies the reference library. <a href="#" id="gRef">Open reference</a></p>` : "") +
    (g.readable === false ? `<div class="panel"><p class="warn">Text not readable — re-export the PDF from its source file (Word or Excel), then upload it again.</p></div>`
      : !g.rows.length ? `<div class="panel"><p class="warn">No density-code (R-Code) columns were found. This guide is organised another way (for example by lot type), so it needs the estate or council plans as sources — a later phase.</p></div>`
      : kpis([["Matches R-Codes", count("match"), "pass"], ["Differs from R-Codes", count("mismatch"), "fail"], ["Source needed", count("source_needed"), "verify"],
          ["Needs judgement", count("needs_judgement") + count("not_in_reference"), "review"], ["Decided", `${cells.length - undecided.length - cells.filter((c) => !c.res).length}/${cells.filter((c) => c.res).length}`]]) +
        `<div class="row" style="margin:14px 0"><div class="seg" role="group" aria-label="Guide sections">${tabs.map(([k, l]) => `<button data-gt="${k}" aria-pressed="${GTAB === k}">${l}</button>`).join("")}</div>
          <button class="btn primary" id="gCompare">${checked ? "Re-check against R-Codes" : "Check against R-Codes"}</button></div><div id="gBody"></div>`);
  $("#gBack").onclick = () => go("guides");
  const gr = $("#gRef"); if (gr) gr.onclick = (e) => { e.preventDefault(); TAB = "reference"; render(); };
  $("#gEdit").onclick = () => { GEDIT = !GEDIT; renderGuide(); };
  if (GEDIT) bindGuideEdit(g);
  if (!g.rows.length) return;
  $("#main").querySelectorAll("[data-gt]").forEach((b) => (b.onclick = () => { GTAB = b.dataset.gt; GCELL = null; renderGuide(); }));
  $("#gCompare").onclick = (e) => busy(e.currentTarget, async () => {
    const r = await api(`/api/guides/${g.id}/compare`, { method: "POST" });
    toast(r.changed_cells && r.changed_cells.length ? `Checked. ${r.changed_cells.length} figure(s) changed since last time and need a new decision.` : "Checked against the R-Codes.");
    GTAB = "results"; renderGuide();
  });
  ({ rows: guideRows, results: guideResults, publish: guidePublish })[GTAB](g, ref, cells, undecided);
}

function guideEditPanel(g) {
  const locked = g.published_on ? "disabled" : "";
  const opt = (v, l, cur) => `<option value="${v}" ${v === cur ? "selected" : ""}>${l}</option>`;
  return `<form class="panel gdecide" id="gEditForm"><h3>Edit guide details</h3>
    <div class="grid gup">
      <label class="f">Guide name<input name="name" required maxlength="200" value="${esc(g.name)}"></label>
      <label class="f">Authority<select name="authority" ${locked}>${opt("council", "Council", g.authority)}${opt("estate", "Estate / developer", g.authority)}${opt("state", "State-wide", g.authority)}</select></label>
      <label class="f">Short name<input name="authority_slug" required pattern="[a-z0-9-]+" maxlength="80" value="${esc(g.authority_slug)}" ${locked}></label>
      <label class="f">State<select name="state" ${locked}>${Object.entries(META.states).map(([k, v]) => opt(k, esc(v), g.state)).join("")}</select></label>
    </div>
    ${g.published_on ? `<p class="hint">Authority, short name and state are locked because this guide's rules are published. To move it, delete the guide and upload it again.</p>` : ""}
    <label class="f">Policy links (one per line: label | https://…)<textarea name="links" rows="2">${esc((g.links || []).map((l) => `${l.label} | ${l.url}`).join("\n"))}</textarea></label>
    <label class="f">Your name<input name="by" required maxlength="120" value="${esc(reviewer())}"></label>
    <div class="row gedit-actions"><button class="btn primary" type="submit">Save changes</button><button class="btn" type="button" id="gEditCancel">Cancel</button>
      <button class="btn danger" type="button" id="gDelete">Delete guide</button></div></form>`;
}

function bindGuideEdit(g) {
  const f = $("#gEditForm");
  $("#gEditCancel").onclick = () => { GEDIT = false; renderGuide(); };
  f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector("[type=submit]"), async () => {
    const d = Object.fromEntries(new FormData(f).entries()), body = { by: d.by, name: d.name, links: parseLinks(d.links) };
    if (!g.published_on) Object.assign(body, { authority: d.authority, authority_slug: d.authority_slug, state: d.state });
    rememberReviewer(d.by.trim());
    await api(`/api/guides/${g.id}`, { method: "PATCH", body: JSON.stringify(body) });
    toast("Guide details saved."); GEDIT = false; renderGuide();
  }); };
  $("#gDelete").onclick = async (e) => {
    const btn = e.currentTarget;
    const n = await dgAsk({ danger: true, input: true, label: "Your name", value: reviewer(), placeholder: "Full name", context: g.name, ok: "Delete guide",
      title: "Delete this guide?", message: "The guide, its PDF and every decision on it are removed. This can't be undone."
        + (g.published_on ? " Its published rules stop applying to drawings (a backup of the rules file is kept)." : "") });
    if (!n) return;
    rememberReviewer(n);
    busy(btn, async () => {
      await api(`/api/guides/${g.id}`, { method: "DELETE", body: JSON.stringify({ by: n }) });
      META = await api("/api/meta"); GUIDE = null; GEDIT = false; toast("Guide deleted."); go("guides");
    });
  };
}

function guideRows(g) {
  const keys = [...new Set(g.rows.map((r) => r.key).concat(["primary_street_setback_m", "secondary_street_setback_m", "wall_height_max_m",
    "building_height_pitched_m", "building_height_skillion_concealed_m", "site_area_min_m2", "site_cover_max_pct", "open_space_min_pct"]).filter(Boolean))].sort();
  const codes = Object.keys(g.rows[0].values);
  const text = (f, v) => `<textarea data-f="${f}" rows="1" aria-label="${f}">${esc(v || "")}</textarea>`;
  const pdf = `/api/guides/${esc(g.id)}/file`;
  $("#gBody").innerHTML = `<div class="gsplit"><details class="gpdfbox" open><summary>Guide PDF <small class="muted">— compare each row with the table</small>
      <a href="${pdf}" target="_blank" rel="noopener">Open in new tab</a></summary>
      <iframe class="gpdf" src="${pdf}#page=1&view=FitH" title="Guide PDF"></iframe></details>
    <section class="card"><div class="card-h"><div><h2>Rows read from the PDF</h2><small class="muted">Fix any cell the reader got wrong, then confirm. Blank = not stated.</small></div>
      <button class="btn primary" id="gConfirm">Rows confirmed</button></div><div class="scroll">
    <table class="gedit" style="min-width:${600 + codes.length * 120}px"><colgroup><col style="width:16%"><col style="width:16%"><col style="width:230px">${codes.map(() => "<col>").join("")}<col></colgroup>
    <thead><tr><th>Item</th><th>Sub-item</th><th>R-Codes figure</th>${codes.map((c) => `<th>${esc(c)}</th>`).join("")}<th>Reference</th></tr></thead><tbody>
    ${g.rows.map((r, i) => `<tr data-i="${i}"><td>${text("item", r.item)}</td><td>${text("sub", r.sub)}</td>
      <td><select data-f="key" title="${esc(r.key ? keyLabel(r.key) : "None (judgement)")}"><option value="">None (judgement)</option>${keys.map((k) => `<option value="${k}" ${k === r.key ? "selected" : ""}>${esc(keyLabel(k))}</option>`).join("")}</select></td>
      ${codes.map((c) => `<td><textarea data-v="${esc(c)}" rows="1" aria-label="${esc(c)}">${esc(r.values[c] || "")}</textarea></td>`).join("")}
      <td>${text("reference", r.reference)}</td></tr>`).join("")}</tbody></table></div></section></div>`;
  const fit = (t) => { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; };
  $("#gBody").querySelectorAll(".gedit textarea").forEach((t) => { fit(t); t.oninput = () => fit(t); });
  $("#gConfirm").onclick = async (e) => {
    const btn = e.currentTarget;
    const n = await askName("Confirm the rows?", "You confirm these rows match the guide PDF. Re-check against the R-Codes afterwards.", "Confirm rows");
    if (!n) return;
    const rows = g.rows.map((r, i) => {
      const tr = $(`#gBody tr[data-i="${i}"]`), v = (s) => tr.querySelector(s).value.trim();
      const values = {}; codes.forEach((c) => { values[c] = v(`[data-v="${CSS.escape(c)}"]`) || null; });
      return { ...r, item: v('[data-f="item"]'), sub: v('[data-f="sub"]'), key: v('[data-f="key"]') || null, reference: v('[data-f="reference"]'), values };
    });
    busy(btn, async () => { await api(`/api/guides/${g.id}/rows`, { method: "PUT", body: JSON.stringify({ rows, by: n }) });
      await api(`/api/guides/${g.id}/compare`, { method: "POST" }); toast("Rows confirmed and checked against the R-Codes."); GTAB = "results"; renderGuide(); });
  };
}

function guideResults(g, ref, cells) {
  const filters = [["attention", "Needs attention"], ["mismatch", "Differs"], ["source_needed", "Source needed"], ["needs_judgement", "Needs judgement"],
    ["undecided", "Undecided"], ["all", "All"]];
  const keep = (c) => c.res && (GFILTER === "all" || (GFILTER === "undecided" ? !(c.dec && c.dec.decision)
    : GFILTER === "attention" ? c.res.status !== "match" && !(c.dec && c.dec.decision)
    : GFILTER === "needs_judgement" ? ["needs_judgement", "not_in_reference"].includes(c.res.status) : c.res.status === GFILTER));
  const list = cells.filter(keep);
  const unit = (c) => (c.res.unit === "m2" ? " m²" : c.res.unit === "%" ? "%" : c.res.unit ? " " + c.res.unit : "");
  $("#gBody").innerHTML = `${GCELL ? decidePanel(g, ref) : ""}
    <section class="card"><div class="card-h"><h2>Check results</h2><div class="seg" role="group" aria-label="Filter results">
      ${filters.map(([k, l]) => `<button data-gf="${k}" aria-pressed="${GFILTER === k}">${l}</button>`).join("")}</div></div>
    ${cells.some((c) => c.res) ? `<div class="scroll"><table class="gtable gres"><colgroup><col style="width:24%"><col style="width:72px"><col style="width:14%"><col style="width:84px"><col style="width:16%"><col style="width:168px"><col style="width:14%"><col style="width:180px"></colgroup>
    <thead><tr><th>Item</th><th>Code</th><th>Guide</th><th>R-Codes</th><th>Source</th><th>Result</th><th>Guide's own status</th><th>Decision</th></tr></thead><tbody>
    ${list.map((c) => `<tr><td><b>${esc(c.r.item)}</b><br><small class="muted">${esc(c.r.sub)}</small></td><td>${esc(c.code)}</td>
      <td>${esc(c.r.values[c.code] || "—")}</td><td>${c.res.rcodes == null ? "—" : esc(c.res.rcodes + unit(c))}</td>
      <td>${c.res.table ? `${esc(c.res.table)} · p.${c.res.page}` : "—"}${c.res.note ? `<br><small class="muted">${esc(c.res.note)}</small>` : ""}</td>
      <td>${gchip(c.res.status)}</td><td><small class="muted">${esc(c.r.guide_status || "—")}</small></td>
      <td>${c.dec && c.dec.decision ? `<span class="tag ${c.dec.decision === "not_applicable" ? "draft" : "ok"}">${GDECISION[c.dec.decision]}${c.dec.decision === "correct" ? " to " + esc(c.dec.value) : ""}</span>
        <br><small class="muted">${esc(c.dec.by)} · ${esc(c.dec.on)}${c.dec.citation ? " · " + esc(c.dec.citation) : ""}</small><br>` : ""}
        <button class="btn sm" data-dc="${esc(c.r.id)}|${esc(c.code)}" ${ref.verified ? "" : "disabled title='Verify the reference library first'"}>${c.dec && c.dec.decision ? "Change" : "Decide"}</button></td></tr>`).join("")
      || `<tr><td colspan="8" class="muted">Nothing in this view.</td></tr>`}</tbody></table></div>` : `<p class="panel muted">Not checked yet. Use “Check against R-Codes”.</p>`}</section>`;
  $("#gBody").querySelectorAll("[data-gf]").forEach((b) => (b.onclick = () => { GFILTER = b.dataset.gf; renderGuide(); }));
  $("#gBody").querySelectorAll("[data-dc]").forEach((b) => (b.onclick = () => { const [id, code] = b.dataset.dc.split("|"); GCELL = { id, code }; renderGuide(); }));
  if (GCELL) bindDecide(g);
}

function decidePanel(g) {
  const r = g.rows.find((x) => x.id === GCELL.id), res = r.results[GCELL.code] || {};
  const differs = ["mismatch", "source_needed"].includes(res.status);
  return `<form class="panel gdecide" id="gDecide"><h3>Decide: ${esc(r.item)} · ${esc(r.sub)} · ${esc(GCELL.code)}</h3>
    <p class="hint">Guide says <b>${esc(r.values[GCELL.code] || "—")}</b>; R-Codes ${res.rcodes == null ? "has no figure" : `say <b>${esc(res.rcodes)}</b> (${esc(res.table)}, p.${res.page})`}. ${gchip(res.status)}
      ${differs ? "<br>Accepting the guide's figure needs a citation of the policy that varies the R-Codes (e.g. a council LPP clause)." : ""}</p>
    <div class="checks" role="radiogroup">${[["accept", "Accept guide value"], ["correct", "Correct to value"], ["not_applicable", "Not applicable"]].map(([k, l], i) =>
      `<label><input type="radio" name="decision" value="${k}" ${(!differs && i === 0) || (differs && k === "correct") ? "checked" : ""}> ${l}</label>`).join("")}</div>
    <div class="grid"><label class="f">Corrected value<input name="value" placeholder="e.g. ${res.rcodes ?? ""}${res.unit === "m2" ? "m²" : res.unit || ""}" value="${differs && res.rcodes != null ? esc(res.rcodes + (res.unit === "m2" ? "m²" : res.unit || "")) : ""}"></label>
      <label class="f">Citation (policy and clause)<input name="citation" maxlength="300"></label>
      <label class="f">Note<input name="note" maxlength="1000"></label>
      <label class="f">Reviewer name<input name="by" required maxlength="120" value="${esc(reviewer())}"></label></div>
    <div class="row" style="margin-top:12px"><button class="btn primary" type="submit">Save decision</button><button class="btn" type="button" id="gDecCancel">Cancel</button></div></form>`;
}

function bindDecide(g) {
  const f = $("#gDecide");
  f.scrollIntoView({ block: "nearest" });
  $("#gDecCancel").onclick = () => { GCELL = null; renderGuide(); };
  f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector("[type=submit]"), async () => {
    const d = Object.fromEntries(new FormData(f).entries());
    rememberReviewer(d.by.trim());
    await api(`/api/guides/${g.id}/review`, { method: "PUT", body: JSON.stringify({ row_id: GCELL.id, code: GCELL.code, decision: d.decision,
      by: d.by, value: d.value || null, citation: d.citation || null, note: d.note || null }) });
    toast("Decision saved."); GCELL = null; renderGuide();
  }); };
}

function guidePublish(g, ref, cells, undecided) {
  const decided = cells.filter((c) => c.dec && ["accept", "correct"].includes(c.dec.decision));
  $("#gBody").innerHTML = `<section class="panel"><h3>Publish verified rules</h3>
    <p class="hint">Decided figures that DesignGuard can measure on drawings (setbacks, wall and building height, lot size, frontage, site cover, open space, garage width)
      become validated rules for projects with authority <b>${esc(g.authority_slug)}</b> and a matching density code. Other decided figures stay here as a verified checklist.
      Undecided figures are left out. Publishing again replaces the previous version (kept as a backup).</p>
    ${kpis([["Decided (accept / correct)", decided.length, "pass"], ["Undecided", undecided.length, "review"]])}
    ${undecided.length ? `<p class="warn" style="margin-top:12px">Undecided: ${undecided.slice(0, 12).map((c) => esc(`${c.r.sub || c.r.item} ${c.code}`)).join(", ")}${undecided.length > 12 ? ` and ${undecided.length - 12} more` : ""}</p>` : ""}
    <div class="row" style="margin-top:14px"><button class="btn primary" id="gPublish" ${ref.verified && decided.length ? "" : "disabled"}>Publish verified rules</button></div></section>`;
  $("#gPublish").onclick = async (e) => {
    const btn = e.currentTarget;
    const n = await askName("Publish verified rules?", `Decided figures from ${g.name} become validated rules used on drawings for ${g.authority_slug}.`, "Publish");
    if (n) busy(btn, async () => {
      const r = await api(`/api/guides/${g.id}/publish`, { method: "POST", body: JSON.stringify({ by: n }) });
      META = await api("/api/meta"); toast(`Published ${r.published_rules} verified rule(s).`); renderGuide();
    });
  };
}

async function guideNotice(p) {
  const slug = p.council || p.estate, box = $("#guideNotice");
  if (!slug || !box) return;
  const list = await api("/api/guides"), mine = list.filter((x) => x.authority_slug === slug);
  const lib = [...(META.libraries.councils.WA || []), ...(META.libraries.estates.WA || [])].some((l) => l.id === slug);
  const msgs = [];
  if (mine.length && !mine.some((x) => x.published_on)) msgs.push(`Guide for ${slug} not yet verified — its rules are not applied.`);
  if (lib && !p.density_code) msgs.push("Set the density code (Property details) so WA guide rules apply.");
  if (msgs.length && $("#guideNotice")) $("#guideNotice").innerHTML = `<div class="panel">${msgs.map((m) => `<p class="warn">${esc(m)}</p>`).join("")}</div>`;
}
