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
  return (r.headers.get("content-type") || "").includes("json") ? r.json() : r;
}
function toast(msg, err = false) {
  const t = $("#toast"); t.textContent = msg; t.className = "show" + (err ? " err" : "");
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.className = ""), err ? 6000 : 2600);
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
async function refreshList() {
  const items = LIST = await api("/api/projects");
  $("#projectList").innerHTML = items.length ? items.map((p) => `
    <li><button data-id="${esc(p.id)}" aria-current="${P && P.id === p.id}">
      <span>${esc(p.name)}</span>
      <small>${esc(p.state || "")}${p.outcome ? " · " + esc(OUTCOME_LABEL[p.outcome]) : " · not assessed"}</small>
    </button></li>`).join("") : `<li class="muted" style="font-size:13px">No projects yet.</li>`;
  applySearch();
}
const matches = (p, q) => !q || [p.name, p.address, p.suburb, p.state].join(" ").toLowerCase().includes(q);
function applySearch() {
  const q = $("#search").value.trim().toLowerCase();
  $("#projectList").querySelectorAll("button[data-id]").forEach((b) => {
    b.parentElement.hidden = !matches(LIST.find((p) => p.id === b.dataset.id) || {}, q); });
  document.querySelectorAll("#recent tr[data-id]").forEach((tr) => {
    tr.hidden = !matches(LIST.find((p) => p.id === tr.dataset.id) || {}, q); });
}
$("#search").oninput = applySearch;
/* ---------------------------------------------------------------- responsive drawer + motion helpers */
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
function setDrawer(open) {
  document.body.classList.toggle("nav-open", open);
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
  document.querySelectorAll(".nav[data-view]").forEach((b) => b.setAttribute("aria-current", !P && TAB === b.dataset.view ? "page" : "false"));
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
  const views = { rules: renderRules, actions: renderActions, reports: renderReports, settings: renderSettings };
  if (!P && views[TAB]) return views[TAB]();
  if (!P && TAB !== "details") return renderDashboard();
  if (!P) { m.innerHTML = pageHead("NEW ASSESSMENT", "New assessment", "Set the property, client and overlays. The rules applied are chosen from these details.") + detailsForm(); bindDetails(); return; }
  m.innerHTML = titleBlock() + steps() + `<section id="tab"></section>`;
  m.querySelectorAll(".steps button").forEach((b) => (b.onclick = () => { TAB = b.dataset.tab; render(); }));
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
      <aside><section class="panel"><h3>How findings are graded</h3><p class="hint">Every finding shows the rule, design value, sheet location and corrective action.</p>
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
  const s = [["details", "Project"], ["drawings", "Drawings"], ["measures", "Measurements"], ["results", "Results"], ["revisions", "Revisions"]];
  return `<nav class="steps" role="tablist">${s.map(([k, l], i) => `<button role="tab" data-tab="${k}" aria-selected="${TAB === k}"><b>${i + 1}</b>${l}</button>`).join("")}</nav>`;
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
  if (del) del.onclick = (e) => { if (confirm("Delete this project and its uploaded drawings?")) busy(e.currentTarget, async () => {
    await api(`/api/projects/${P.id}`, { method: "DELETE" }); P = null; TAB = ""; await refreshList(); render(); toast("Project deleted."); }); };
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
  $("#tab").innerHTML = `<div class="panel"><h3>Drawing package</h3>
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
    const owner = prompt("Action owner (name or role)", "") ?? null; if (owner === null) return;
    await api(`/api/projects/${P.id}/actions`, { method: "POST", body: JSON.stringify({ fid: b.dataset.track, owner }) });
    P = await api(`/api/projects/${P.id}`); renderResults(); toast("Action added to the Actions board."); })));
  $("#rerun").onclick = (e) => busy(e.currentTarget, async () => {
    await api(`/api/projects/${P.id}/assess`, { method: "POST" }); P = await api(`/api/projects/${P.id}`); renderResults(); toast("Assessment updated."); });
}
function card(f) {
  return `<article class="finding ${f.status}">
    <header><span class="tag ${f.status}">${f.status}</span><h4>${esc(f.fid)} ${esc(f.title)}</h4>
      <span class="muted" style="font-size:12.5px">${esc(f.layer)} · ${esc(f.rule_id)}</span>${f.validated ? "" : ` <span class="tag draft">draft rule</span>`}</header>
    <div class="facts"><div><span>Required</span>${esc(f.requirement)}</div><div><span>Design</span>${esc(f.actual)}</div>
      <div><span>Location</span>${esc(f.location)}</div><div><span>Clause</span>${esc(f.clause)}</div></div>
    <p>${esc(f.explanation)}</p>${f.corrective_action ? `<p class="fix"><b>Corrective action:</b> ${esc(f.corrective_action)}</p>` : ""}
    ${f.status === "PASS" ? "" : (P.actions || []).some((a) => a.fid === f.fid)
      ? `<p class="muted" style="font-size:13px">Tracked on the Actions board.</p>`
      : `<div class="row" style="margin-top:12px"><button class="btn" data-track="${esc(f.fid)}">Create tracked action</button></div>`}</article>`;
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
      const who = prompt("Closing needs a named reviewer sign-off. Reviewer name:", "");
      if (!who || !who.trim()) { s.value = a.status; return; }
      body.signed_off_by = who.trim();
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

/* ---------------------------------------------------------------- boot */
// Sign-in screen is a UI preview only: no authentication in this local build (Entra ID SSO is on the backlog).
const entered = () => { try { return sessionStorage.getItem("dg_entered") === "1"; } catch (_) { return true; } };
if (!entered()) location.replace("/signin.html");
$("#signOut").onclick = () => { try { sessionStorage.removeItem("dg_entered"); } catch (_) {} location.href = "/signin.html"; };
(async () => {
  try { META = await api("/api/meta"); $("#ver").textContent = "v" + META.version; await refreshList(); TAB = ""; render(); }
  catch (e) { $("#main").innerHTML = `<p class="warn">Could not reach the DesignGuard server: ${esc(e.message)}. Start it with "python run.py".</p>`; }
})();
