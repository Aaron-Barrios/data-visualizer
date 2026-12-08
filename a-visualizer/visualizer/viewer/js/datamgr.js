// datamgr.js — the data manager page. v6.0 (human 2026-10-07: "a side tool that allows me to easily make up the data
// for the visualizer … as a webpage"); v6.1: datasets as columns, rows selectable, editable groups; v6.2 (human:
// "I want this to work more like a filesystem … drag a measurement to another group and then drag groups around …
// drag around columns in the same way"): drag and drop for columns, rows → groups, groups; click a name to rename it
// (like the visualizer's titles); ⋯ or right-click for actions; raw fields copied from a dataset's own dumps.
// Data: `python -m datamgr status --json` via serve.py; computing, copying, deleting and renaming need serve.py's token.
const $ = id => document.getElementById(id);
// hover boxes (v8.4): every title shows quickly, styled like the viewer's
let tipEl = null, tipFor = null, tipTimer = 0;
function hideTip() { clearTimeout(tipTimer); tipEl?.remove(); tipEl = null; tipFor = null; }
document.addEventListener("mouseover", e => {
  const t = e.target.closest?.("[title], [data-tip]");
  if (!t || t === tipFor) return;
  if (t.hasAttribute("title")) { const v = t.getAttribute("title"); t.removeAttribute("title"); if (v) t.dataset.tip = v; }
  if (!t.dataset.tip) return;
  hideTip(); tipFor = t;
  tipTimer = setTimeout(() => {
    if (tipFor !== t || !t.isConnected) return;
    tipEl = document.createElement("div"); tipEl.className = "tipbox"; tipEl.textContent = t.dataset.tip; document.body.append(tipEl);
    const r = t.getBoundingClientRect(), b = tipEl.getBoundingClientRect();
    let y = r.bottom + 6; if (y + b.height > innerHeight - 4) y = Math.max(4, r.top - b.height - 6);
    tipEl.style.left = Math.max(4, Math.min(r.left, innerWidth - b.width - 6)) + "px"; tipEl.style.top = y + "px";
  }, 300);
});
document.addEventListener("mouseout", e => { if (tipFor && !tipFor.contains(e.relatedTarget)) hideTip(); });
for (const ev of ["mousedown", "keydown", "wheel"]) document.addEventListener(ev, hideTip, true);
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "class") e.className = v; else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}
function toast(msg, warn = false) {
  const t = $("toast"); t.textContent = msg; t.classList.toggle("warn", warn); t.style.opacity = 1;
  clearTimeout(t._h); t._h = setTimeout(() => (t.style.opacity = 0), warn ? 8000 : 3500);
}
const fmtMB = x => (x >= 1000 ? (x / 1000).toFixed(2) + " GB" : (x >= 100 ? x.toFixed(0) : x >= 1 ? x.toFixed(1) : x.toFixed(2)) + " MB");

// ---- the token: serve.py prints a link carrying it; it is kept here, and serve.py keeps the same one (v6.2) ------
const TK = "aptvis.dmtoken";
const m0 = location.hash.match(/token=([\w-]+)/);
if (m0) { localStorage.setItem(TK, m0[1]); history.replaceState(null, "", location.pathname); }
const token = () => localStorage.getItem(TK) || "";
function tokenBox() {
  const box = $("tokenbox");
  if (token()) { box.replaceChildren(h("span", { class: "dim", title: "changes need the token serve.py printed; this browser keeps it" }, "token ✓")); return; }
  const inp = h("input", { type: "text", size: 26, placeholder: "token from serve.py's terminal" });
  box.replaceChildren(h("span", { class: "warn", title: "other users of the server can reach serve.py: the token shows a change comes from you" },
    "changes need the token (once): "), inp,
    h("button", { onclick: () => { if (inp.value.trim()) { localStorage.setItem(TK, inp.value.trim()); tokenBox(); } } }, "use"));
}
async function post(what, body) {
  if (!token()) { toast("paste the token from serve.py's terminal first (top right) — needed once", true); return { ok: false, error: "no token" }; }
  const r = await fetch(`../api/dm/${what}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Token": token() }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  if (r.status === 403) { localStorage.removeItem(TK); tokenBox(); }
  return j;
}

// ---- state ------------------------------------------------------------------------------------------------------
let ST = null, JOBS = [];
const selected = new Set();
const COLS = "aptvis.dm.cols";                                         // {order: [...], hidden: [...]} per browser
const colPrefs = () => { try { return JSON.parse(localStorage.getItem(COLS)) || {}; } catch { return {}; } };
const saveCols = p => localStorage.setItem(COLS, JSON.stringify(p));
const STATE_CLASS = { "up to date": "s-up", "made before the data manager (kept)": "s-kept", "out of date (method changed)": "s-out",
  "raw field": "s-raw", "raw field (copied from the dumps)": "s-raw", "derived data (stored only)": "s-derived" };

async function load() {
  $("info").textContent = "reading…";
  try {
    const r = await fetch("../api/dm/status", { cache: "no-store" }), j = await r.json();
    if (!j.ok) throw new Error(j.error || `HTTP ${r.status}`);
    ST = j;
    const mb = j.rows.reduce((a, x) => a + x.MB, 0);
    $("info").textContent = `${j.methods.length} methods · ${j.datasets.length} datasets · ${fmtMB(mb)} stored · ${j.store}`;
    render();
  } catch (e) {
    $("info").textContent = "";
    $("grid").replaceChildren(h("div", { class: "warn" }, `Could not read the data manager: ${e.message}. It needs the newer serve.py (restart it) and the datamgr package.`));
  }
}
function render() { renderGrid(); renderMethods(); renderYaxes(); renderErrors(); renderSelBar(); focusFromHash(); }
// v8.1 tabs (UI review §4.5): Data (the grid: the place to compute) · Methods · y-axis groups
function showTab(t) {
  for (const b of document.querySelectorAll("#tabs button")) b.classList.toggle("on", b.dataset.tab === t);
  for (const s of ["data", "methods", "yaxes"]) $(`tab-${s}`).hidden = s !== t;
  localStorage.setItem("dm.tab", t);
}
document.querySelectorAll("#tabs button").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));
showTab(localStorage.getItem("dm.tab") || "data");
/** v8.1 (UI review §4.5): the viewer's "not cached" links open this page on the cell (#focus=quantity|dataset). */
let focused = null;
function focusFromHash() {
  const m = /focus=([^|]+)\|(.+)$/.exec(location.hash);
  if (!m || focused === location.hash) return;
  focused = location.hash;
  const q = decodeURIComponent(m[1]), run = decodeURIComponent(m[2]);
  const td = [...document.querySelectorAll("td.cell")].find(t => t.dataset.q === q && t.dataset.run === run);
  showTab("data");
  if (!td) return toast(`${q} × ${run} is not in the grid (is the dataset column hidden, or the method missing?)`, true);
  td.scrollIntoView({ block: "center", inline: "center" });
  td.classList.add("flash");
  setTimeout(() => { const b = td.getBoundingClientRect(); cellMenu({ pageX: b.left + scrollX, pageY: b.bottom + scrollY }, q, run, rowsModel().by.get(`${q}|${run}`) || null); }, 350);
}

// ---- model -------------------------------------------------------------------------------------------------------
function columns() {
  const p = colPrefs(), names = ST.datasets.map(d => d.name);
  const order = [...(p.order || []).filter(n => names.includes(n)), ...names.filter(n => !(p.order || []).includes(n))];
  return { order, shown: order.filter(n => !(p.hidden || []).includes(n)), hidden: order.filter(n => (p.hidden || []).includes(n)) };
}
function setCols(fn) { const p = colPrefs(); fn(p); saveCols(p); renderGrid(); }
const dsInfo = n => ST.datasets.find(d => d.name === n) || { name: n };
function rowsModel() {
  const by = new Map(ST.rows.map(r => [`${r.quantity}|${r.run}`, r])), meth = new Map(ST.methods.map(x => [x.name, x]));
  const names = [...new Set([...ST.methods.map(x => x.name), ...ST.rows.map(r => r.quantity)])];
  const isRaw = n => !meth.has(n) && ST.rows.some(r => r.quantity === n && r.raw);
  const groupOf = n => ST.groups.of[n] || meth.get(n)?.group || (isRaw(n) ? "raw fields" : "no method (stored only)");
  const order = [...ST.groups.order];
  for (const n of names) if (!order.includes(groupOf(n))) order.push(groupOf(n));
  const label = n => ST.groups.labels?.[n] || meth.get(n)?.label || ST.rows.find(r => r.quantity === n)?.label || n;
  names.sort((a, b) => (order.indexOf(groupOf(a)) - order.indexOf(groupOf(b))) || label(a).localeCompare(label(b)));
  return { by, meth, names, groupOf, order: order.filter(g => names.some(n => groupOf(n) === g)), label, isRaw };
}
const computable = n => ST.methods.some(x => x.name === n) || ST.rows.some(r => r.quantity === n && r.raw);
const simRuns = () => ST.datasets.filter(d => d.kind !== "derived").map(d => d.name);

// ---- drag and drop -----------------------------------------------------------------------------------------------
const DT = { col: "application/x-dm-col", rows: "application/x-dm-rows", group: "application/x-dm-group" };
let dragging = null;                                              // {type, value}: dataTransfer can't be read on dragover
function dragStart(e, type, value) {
  dragging = { type, value };
  e.dataTransfer.setData(DT[type], JSON.stringify(value));
  e.dataTransfer.effectAllowed = "move";
  document.body.classList.add("dragging-" + type);
}
function dragEnd() { dragging = null; document.body.className = document.body.className.replace(/\bdragging-\w+/g, "").trim(); clearMarks(); }
document.addEventListener("dragend", dragEnd);
function clearMarks() { for (const el of document.querySelectorAll(".drop-before,.drop-after,.dropin")) el.classList.remove("drop-before", "drop-after", "dropin"); }
function dropZone(el, accepts, onOver, onDrop) {
  el.addEventListener("dragover", e => { if (!dragging || !accepts.includes(dragging.type)) return; e.preventDefault(); clearMarks(); onOver(e, el); });
  el.addEventListener("dragleave", () => el.classList.remove("drop-before", "drop-after", "dropin"));
  el.addEventListener("drop", e => { if (!dragging || !accepts.includes(dragging.type)) return; e.preventDefault(); const d = dragging; dragEnd(); onDrop(e, el, d); });
}
const half = (e, el, horizontal) => { const r = el.getBoundingClientRect(); return horizontal ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2; };
async function moveRows(names, group) {
  const j = await post("group", { action: "set", names, group });
  toast(j.ok ? `${names.length > 1 ? names.length + " quantities" : names[0]} → "${group}"` : `could not: ${j.error}`, !j.ok);
  if (j.ok) { selected.clear(); load(); }
}

// ---- the grid ---------------------------------------------------------------------------------------------------
function renderGrid() {
  const { shown, hidden } = columns(), M = rowsModel(), body = [];
  for (const g of M.order) {
    const inG = M.names.filter(n => M.groupOf(n) === g);
    const head = h("tr", { class: "sec" }, h("td", { colspan: shown.length + 2 },
      h("span", { class: "handle", title: "drag to reorder the groups" }, "⠿"),
      h("span", { class: "grp", title: "click to rename this group", onclick: e => renameBox(e, g, `rename group "${g}"`, async v => {
        const j = await post("group", { action: "rename", old: g, new: v }); toast(j.ok ? `renamed to "${v}"` : j.error, !j.ok); if (j.ok) load(); }) }, g),
      h("span", { class: "dim" }, ` · ${inG.length}`), h("span", { class: "dim hint" }, "drop quantities here to move them")));
    head.draggable = true;
    head.addEventListener("dragstart", e => dragStart(e, "group", g));
    dropZone(head, ["rows", "group"], (e, el) => el.classList.add(dragging.type === "rows" ? "dropin" : half(e, el) ? "drop-after" : "drop-before"),
      async (e, el, d) => {
        if (d.type === "rows") return moveRows(d.value, g);
        if (d.value === g) return;
        const order = ST.groups.order.filter(x => x !== d.value), at = order.indexOf(g) + (half(e, el) ? 1 : 0);
        const j = await post("group", { action: "move", group: d.value, index: Math.max(0, at) }); if (j.ok) load(); else toast(j.error, true);
      });
    body.push(head);
    for (const n of inG) {
      const rowMB = ST.rows.filter(r => r.quantity === n).reduce((a, r) => a + r.MB, 0);
      const rowhead = h("td", { class: "rowhead", oncontextmenu: e => { e.preventDefault(); rowMenu(e, n); } },
        h("span", { class: "handle", title: "drag onto a group heading to move it (all ticked rows if this one is ticked)" }, "⠿"),
        h("span", { class: "name", title: "click to rename (only the shown name changes)", onclick: e => renameLabel(e, n) }, M.label(n)),
        h("button", { class: "more", title: "actions", onclick: e => rowMenu(e, n) }, "⋯"),
        h("div", { class: "dim" }, `${n}${M.isRaw(n) ? " · raw field" : ""}${rowMB ? " · " + fmtMB(rowMB) : ""}`));
      const tr = h("tr", { class: selected.has(n) ? "selrow" : null },
        h("td", { class: "pick" }, h("input", { type: "checkbox", checked: selected.has(n) || null, onchange: e => { e.target.checked ? selected.add(n) : selected.delete(n); renderGrid(); renderSelBar(); } })),
        rowhead,
        shown.map(run => {
          const r = M.by.get(`${n}|${run}`);
          if (!r) return h("td", { class: "cell s-none", "data-q": n, "data-run": run, onclick: e => cellMenu(e, n, run, null), title: "not stored" }, computable(n) ? "—" : "");
          const full = r.outputs && r.layout !== "static" ? `${r.steps}/${r.outputs}` : `${r.steps}`;
          return h("td", { class: `cell ${STATE_CLASS[r.state] || "s-other"}`, "data-q": n, "data-run": run, onclick: e => cellMenu(e, n, run, r), title: `${r.state} · ${r.layout} · ${r.dims.join(" × ")}\n${healthText(r)}` },
            full, h("div", { class: "dim" }, fmtMB(r.MB)));
        }));
      rowhead.draggable = true;
      rowhead.addEventListener("dragstart", e => dragStart(e, "rows", selected.has(n) ? [...selected] : [n]));
      dropZone(tr, ["rows"], (e, el) => el.classList.add("dropin"), (e, el, d) => (M.groupOf(n) !== M.groupOf(d.value[0]) || d.value.length > 1) && moveRows(d.value, M.groupOf(n)));
      body.push(tr);
    }
  }
  const newGroup = h("tr", { class: "newgroup" }, h("td", { colspan: shown.length + 2 }, "＋ drop quantities here to put them in a new group"));
  dropZone(newGroup, ["rows"], (e, el) => el.classList.add("dropin"), (e, el, d) => {
    renameBox(e, "", "name of the new group", v => moveRows(d.value, v));
  });
  body.push(newGroup);

  const ths = shown.map(n => {
    const d = dsInfo(n), mb = ST.rows.filter(r => r.run === n).reduce((a, r) => a + r.MB, 0);
    const th = h("th", { class: "colhead", title: `${d.kind || ""} · ${d.path || d.note || ""}\ndrag to reorder · click the name to rename · ⋯ / right-click: actions`,
      oncontextmenu: e => { e.preventDefault(); colMenu(e, n); } },
      h("span", { class: "name", onclick: e => renameDataset(e, n) }, n), h("button", { class: "more", title: "actions", onclick: e => colMenu(e, n) }, "⋯"),
      h("div", { class: "dim" }, `${d.kind === "derived" ? "derived" : (d.outputs ?? "?") + " outputs"} · ${fmtMB(mb)}`),
      (d.tags || []).length || d.follow ? h("div", {}, (d.tags || []).map(t => h("span", { class: "tagchip" }, t)),
        d.follow ? h("span", { class: "follow", title: `new outputs are computed automatically: ${d.follow === "stored" ? "everything stored for it" : d.follow.join(", ")}` }, "↻ follow") : null) : null);
    th.draggable = true;
    th.addEventListener("dragstart", e => dragStart(e, "col", n));
    dropZone(th, ["col"], (e, el) => el.classList.add(half(e, el, true) ? "drop-after" : "drop-before"), (e, el, dd) => {
      if (dd.value === n) return;
      const after = half(e, el, true);
      setCols(p => { const o = columns().order.filter(x => x !== dd.value); o.splice(o.indexOf(n) + (after ? 1 : 0), 0, dd.value); p.order = o; });
    });
    return th;
  });
  const head = h("tr", {}, h("th", { class: "pick" }, h("input", { type: "checkbox", title: "select every row", checked: (M.names.length && M.names.every(n => selected.has(n))) || null,
      onchange: e => { M.names.forEach(n => e.target.checked ? selected.add(n) : selected.delete(n)); renderGrid(); renderSelBar(); } })),
    h("th", { class: "corner" }, "quantity ", h("button", { class: "small", onclick: e => addDatasetForm(e), title: "add a dataset (a column) from a folder" }, "+ dataset"),
      // v6.3 (human 2026-10-13: "the total storage cost in the top left box")
      h("div", { class: "total", title: "everything stored for the visualizer: every dataset, hidden columns included" },
        `total ${fmtMB(ST.rows.reduce((a, r) => a + r.MB, 0))}`)), ths);
  $("grid").replaceChildren(
    hidden.length ? h("div", { class: "hiddenbar" }, "hidden datasets: ", hidden.map(n => h("button", { class: "small", title: "show it again", onclick: () => setCols(p => { p.hidden = (p.hidden || []).filter(x => x !== n); }) }, n))) : "",
    h("table", {}, h("thead", {}, head), h("tbody", {}, body)));
}

// ---- pop-ups ----------------------------------------------------------------------------------------------------
let popEl = null;
function closePop() { popEl?.remove(); popEl = null; }
document.addEventListener("mousedown", e => { if (popEl && !popEl.contains(e.target)) closePop(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closePop(); });
function pop(e, kids) {
  closePop();
  popEl = h("div", { class: "pop", style: `left:${Math.min(e.pageX, scrollX + innerWidth - 360)}px;top:${e.pageY + 8}px` }, kids);
  document.body.append(popEl);
  return popEl;
}
/** A small text box like the visualizer's title editor: Enter applies, Escape cancels. */
function renameBox(e, value, title, apply, extra = []) {
  const inp = h("input", { type: "text", size: 30, value });
  const go = async () => { const v = inp.value.trim(); if (!v || v === value) return closePop(); closePop(); await apply(v); };
  inp.addEventListener("keydown", ev => { if (ev.key === "Enter") go(); });
  pop(e, [h("b", {}, title), inp, h("div", { class: "row" }, h("button", { class: "on", onclick: go }, "rename"), h("button", { onclick: closePop }, "cancel"), extra)]);
  inp.focus(); inp.select();
}
function renameLabel(e, n) {
  const M = rowsModel(), own = ST.methods.find(x => x.name === n)?.code_label;
  renameBox(e, M.label(n), `shown name of ${n}`, async v => { const j = await post("group", { action: "label", name: n, label: v }); toast(j.ok ? `shown as "${v}"` : j.error, !j.ok); if (j.ok) load(); },
    ST.groups.labels?.[n] ? [h("button", { onclick: async () => { closePop(); const j = await post("group", { action: "label", name: n, label: "" }); if (j.ok) load(); } }, `↺ ${own || n}`)] : []);
}
function renameDataset(e, n) {
  renameBox(e, n, `rename dataset ${n}`, async v => {
    if (!confirm(`Rename ${n} to ${v}? Its stored data moves with it. Saved visualizer desktops that use "${n}" will need the new name (pick it in their dataset menus).`)) return;
    const j = await post("datasets", { action: "rename", name: n, new: v }); toast(j.ok ? `renamed to ${v}` : j.error, !j.ok);
    if (j.ok) { setCols(p => { p.order = (p.order || []).map(x => (x === n ? v : x)); p.hidden = (p.hidden || []).map(x => (x === n ? v : x)); }); load(); }
  });
}
/** Health of a stored quantity (v8.1, UI review §4.7): method version, when written, outputs, NaN fraction, size. */
function healthText(r) {
  const out = r.layout === "static" ? "one array" : `${r.steps}${r.outputs ? ` of ${r.outputs}` : ""} outputs` + (r.steps ? ` (steps ${r.first}–${r.last})` : "")
    + (r.outputs && r.layout !== "static" && r.steps < r.outputs ? ` · ${r.outputs - r.steps} missing` : "");
  return [out, `NaN ${r.nan == null ? "not recorded" : (100 * r.nan).toFixed(r.nan < 0.01 ? 2 : 0) + " %"}`, fmtMB(r.MB),
    `written ${r.made ? r.made.replace("T", " ") : "before 2026-10-14 (not recorded)"}`, `version ${r.version || "?"}`].join(" · ");
}
function cellMenu(e, name, run, r) {
  const sim = dsInfo(run).kind !== "derived", raw = r?.raw || rowsModel().isRaw(name);
  pop(e, [h("b", {}, `${name} · ${run}`),
    r ? [h("div", { class: "dim" }, r.state), h("div", { class: "health" }, healthText(r))] : h("div", { class: "dim" }, "not stored"),
    computable(name) && sim ? h("button", { onclick: () => { closePop(); startCache([name], [run], "", false); } }, raw ? (r ? "copy the missing outputs" : "copy it from the dumps") : (r ? "compute the missing outputs" : "compute it")) : h("div", { class: "dim" }, sim ? "no saved method: it can't be computed here" : "derived data: nothing to compute"),
    computable(name) && sim && r ? h("button", { onclick: () => { closePop(); if (confirm(`Redo every output of ${name} for ${run}?`)) startCache([name], [run], "", true); } }, raw ? "copy everything again" : "recompute everything") : null,
    r ? h("button", { onclick: () => { closePop(); dropIt([name], [run]); } }, `delete it (${fmtMB(r.MB)})…`) : null,
    h("a", { href: "index.html", target: "_blank" }, "open the visualizer")]);
}
function rowMenu(e, name) {
  const M = rowsModel(), stored = ST.rows.filter(r => r.quantity === name), mb = stored.reduce((a, r) => a + r.MB, 0);
  pop(e, [h("b", {}, M.label(name)), h("div", { class: "dim" }, `${name} · stored for ${stored.length} dataset${stored.length === 1 ? "" : "s"} · ${fmtMB(mb)}`),
    computable(name) ? h("button", { onclick: () => { closePop(); startCache([name], simRuns(), "", false); } }, "fill in the missing outputs for every dataset") : null,
    computable(name) && stored.length ? h("button", { onclick: () => { closePop(); if (confirm(`Redo ${name} for every dataset?`)) startCache([name], simRuns(), "", true); } }, "redo everything, every dataset") : null,
    stored.length ? h("button", { onclick: () => { closePop(); dropIt([name], stored.map(r => r.run)); } }, `delete it in every dataset (${fmtMB(mb)})…`) : null,
    h("button", { onclick: ev => renameLabel(ev, name) }, "rename (shown name)…"),
    groupPicker([name])]);
}
function groupPicker(names) {
  const M = rowsModel(), all = [...new Set([...ST.groups.order, ...M.order])];
  const sel = h("select", {}, all.map(g => h("option", { value: g }, g)), h("option", { value: "__new" }, "＋ new group…"));
  sel.value = M.groupOf(names[0]);
  return h("div", { class: "row" }, "group", sel, h("button", { onclick: async ev => {
    if (sel.value === "__new") return renameBox(ev, "", "name of the new group", v => moveRows(names, v));
    closePop(); moveRows(names, sel.value);
  } }, "move"));
}
function colMenu(e, n) {
  const d = dsInfo(n), stored = ST.rows.filter(r => r.run === n), mb = stored.reduce((a, r) => a + r.MB, 0);
  pop(e, [h("b", {}, n), h("div", { class: "dim" }, `${d.kind} · ${d.path || d.note || ""}${d.outputs != null ? ` · ${d.outputs} outputs` : ""} · ${stored.length} quantities, ${fmtMB(mb)}`),
    h("button", { onclick: ev => cardForm(ev, n) }, "card: notes, tags, config…"),
    d.kind !== "derived" ? h("button", { onclick: ev => followForm(ev, n) }, d.follow ? "↻ following: change / stop…" : "↻ follow (compute new outputs automatically)…") : null,
    h("button", { onclick: () => { closePop(); setCols(p => { p.hidden = [...new Set([...(p.hidden || []), n])]; }); } }, "hide"),
    h("button", { onclick: ev => renameDataset(ev, n) }, "rename…"),
    d.kind !== "derived" ? h("button", { onclick: ev => rawFields(ev, n) }, "raw fields from its dumps…") : null,
    d.kind !== "derived" ? h("button", { onclick: () => { closePop(); const all = ST.methods.map(x => x.name);
      if (confirm(`Compute every method's missing outputs for ${n} (${all.length} methods)? Maps take ~100 MB each.`)) startCache(all, [n], "", false); } }, "compute every method's missing outputs…") : null,
    h("button", { onclick: async () => { closePop();
      if (!confirm(stored.length ? `Remove dataset ${n} AND delete its ${stored.length} stored quantities (${fmtMB(mb)})? This cannot be undone.` : `Remove dataset ${n} from the list?`)) return;
      const j = await post("datasets", { action: "remove", name: n, drop_data: stored.length > 0 });
      toast(j.ok ? `removed ${n}` : `could not: ${j.error}`, !j.ok); if (j.ok) load(); } }, stored.length ? `remove (deletes ${fmtMB(mb)})…` : "remove from the list")]);
}
/** A dataset's card (v8.1, UI review §4.8): notes, tags, its recorded config numbers and what is stored. */
function cardForm(e, n) {
  const d = dsInfo(n), stored = ST.rows.filter(r => r.run === n);
  const notes = h("textarea", { rows: 4, placeholder: "what this run is, what it showed, what is wrong with it …" }); notes.value = d.notes || "";
  const tags = h("input", { type: "text", size: 36, value: (d.tags || []).join(", "), placeholder: "no-pairs, cooling, profile-test" });
  const conf = Object.entries(d.conf || {}).map(([k, v]) => `${k} = ${Array.isArray(v) ? `[${v.join(", ")}]` : v}`).join(" · ");
  pop(e, [h("div", { class: "card" }, h("b", {}, `${n} — card`),
    h("div", { class: "dim" }, `${d.kind} · ${d.path || d.note || ""}${d.outputs != null ? ` · ${d.outputs} outputs` : ""}`),
    h("div", {}, "notes"), notes, h("div", { class: "row" }, "tags", tags),
    conf ? h("div", { class: "dim" }, `config: ${conf}`) : null,
    h("div", { class: "dim" }, `stored: ${stored.map(r => r.quantity).join(", ") || "nothing yet"}`),
    h("div", { class: "row" }, h("button", { class: "on", onclick: async () => {
      const j = await post("meta", { action: "card", name: n, notes: notes.value, tags: tags.value });
      toast(j.ok ? `card of ${n} saved` : `could not: ${j.error}`, !j.ok); if (j.ok) { closePop(); load(); }
    } }, "save"), h("button", { onclick: closePop }, "cancel")))]);
  notes.focus();
}
/** Follow a running simulation (v8.1, UI review §4.6): serve.py computes the chosen quantities for its new outputs. */
function followForm(e, n) {
  const d = dsInfo(n), stored = [...new Set(ST.rows.filter(r => r.run === n).map(r => r.quantity))].filter(computable);
  const cur = d.follow === "stored" ? new Set(stored) : new Set(d.follow || []);
  const all = h("input", { type: "checkbox", checked: d.follow === "stored" || !d.follow || null });
  const boxes = stored.map(q => h("label", {}, h("input", { type: "checkbox", value: q, checked: cur.has(q) || null }), " ", rowsModel().label(q)));
  pop(e, [h("div", { class: "card" }, h("b", { title: "every 5 minutes serve.py looks for new outputs and computes these for them (a job each time); restart serve.py once" }, `follow ${n} ⓘ`),

    h("label", { class: "row" }, all, "everything stored for it (also quantities added later)"),
    h("div", { class: "runs" }, boxes),
    h("div", { class: "row" },
      h("button", { class: "on", onclick: async () => {
        const pick = boxes.map(b => b.querySelector("input")).filter(i => i.checked).map(i => i.value);
        const names = all.checked ? "stored" : pick.length ? pick : null;
        if (!names) return toast("tick something, or press stop", true);
        const j = await post("meta", { action: "follow", name: n, names }); toast(j.ok ? `${n}: following` : `could not: ${j.error}`, !j.ok); if (j.ok) { closePop(); load(); }
      } }, "follow"),
      d.follow ? h("button", { onclick: async () => { const j = await post("meta", { action: "follow", name: n, names: null }); toast(j.ok ? `${n}: not following` : j.error, !j.ok); if (j.ok) { closePop(); load(); } } }, "stop") : null,
      h("button", { onclick: closePop }, "cancel")))]);
}
/** The 2D fields in a dataset's own dumps: copy the ticked ones into the store (not a computation). */
async function rawFields(e, n) {
  const box = pop(e, [h("b", {}, `raw fields of ${n}`), h("span", { class: "dim" }, "reading its dumps…")]);
  const j = await post("fields", { run: n });
  if (!j.ok) { box.replaceChildren(h("b", {}, `raw fields of ${n}`), h("div", { class: "warn" }, j.error)); return; }
  const have = new Set(ST.rows.filter(r => r.run === n).map(r => r.quantity));
  const maps = ST.rows.filter(r => r.run === n && r.layout === "per_step" && r.steps), d = dsInfo(n);
  const perOut = maps.length ? maps[0].MB / maps[0].steps : 0.52, est = fmtMB(perOut * (d.outputs || 0));
  const boxes = j.fields.map(f => h("label", { title: have.has(f) ? "stored already" : `copy ${f} for every output (≈ ${est})` },
    h("input", { type: "checkbox", value: f, checked: have.has(f) || null, disabled: have.has(f) || null }), " ", f));
  box.replaceChildren(h("b", {}, `raw fields of ${n}`), h("div", { class: "dim", title: `the 2D datasets in its fld.*.h5 dumps, copied as they are (float16 per output) — no computing` }, `≈ ${est} each`),
    h("div", { class: "runs" }, boxes),
    h("div", { class: "row" }, h("button", { class: "on", onclick: () => {
      const pick = boxes.map(b => b.querySelector("input")).filter(i => i.checked && !i.disabled).map(i => i.value);
      if (!pick.length) return toast("tick at least one field", true);
      closePop(); startCache(pick, [n], "", false);
    } }, "copy ticked"), h("button", { onclick: closePop }, "cancel")));
}
function addDatasetForm(e) {
  const path = h("input", { type: "text", size: 52, value: ST.data_root || "" });
  const list = h("div", { class: "runs col" }, h("span", { class: "dim" }, "paste a folder and list its runs"));
  const doScan = async () => {
    list.replaceChildren(h("span", { class: "dim" }, "listing…"));
    const j = await post("scan", { path: path.value.trim() });
    if (!j.ok) { list.replaceChildren(h("span", { class: "warn" }, j.error)); return; }
    if (!j.runs.length) { list.replaceChildren(h("span", { class: "dim" }, "no Aperture4 runs (fld.*.h5) there")); return; }
    list.replaceChildren(...j.runs.map(r => h("div", { class: "row", "data-path": r.path },
      h("input", { type: "checkbox", disabled: r.registered_as ? true : null }), h("input", { type: "text", size: 22, value: r.registered_as || r.name, disabled: r.registered_as ? true : null }),
      h("span", { class: "dim" }, `${r.outputs ?? 0} outputs${r.registered_as ? ` · already added as ${r.registered_as}` : ""}`))));
  };
  path.addEventListener("keydown", ev => { if (ev.key === "Enter") doScan(); });
  pop(e, [h("b", {}, "add datasets (columns)"), h("div", { class: "row" }, path, h("button", { onclick: doScan }, "list runs")), list,
    h("div", { class: "row" }, h("button", { class: "on", onclick: async () => {
      const picks = [...list.querySelectorAll("div.row")].filter(r => r.querySelector("input[type=checkbox]")?.checked)
        .map(r => ({ path: r.dataset.path, name: r.querySelector("input[type=text]").value.trim() }));
      if (!picks.length) return toast("tick at least one run", true);
      closePop();
      for (const p of picks) { const j = await post("datasets", { action: "add", name: p.name, path: p.path, kind: "simulation" }); if (!j.ok) toast(`${p.name}: ${j.error}`, true); }
      toast(`added ${picks.map(p => p.name).join(", ")}`); load();
    } }, "add ticked"), h("button", { onclick: closePop }, "cancel")),
    ]);
}
function renderSelBar() {
  if (!ST) return;
  const names = [...selected];
  if (!names.length) { $("selbar").replaceChildren(); $("selbar").style.display = "none"; return; }
  const rows = ST.rows.filter(r => selected.has(r.quantity)), mb = rows.reduce((a, r) => a + r.MB, 0);
  $("selbar").style.display = "flex";
  $("selbar").replaceChildren(h("b", {}, `${names.length} selected`), h("span", { class: "dim" }, "drag one of them onto a group to move them all"),
    h("button", { onclick: () => startCache(names.filter(computable), simRuns(), "", false) }, "fill in missing (every dataset)"),
    rows.length ? h("button", { onclick: () => dropIt(names, [...new Set(rows.map(r => r.run))]) }, `delete in every dataset (${fmtMB(mb)})…`) : null,
    h("button", { onclick: e => pop(e, [h("b", {}, "move the selected rows"), groupPicker(names)]) }, "move to group…"),
    h("button", { onclick: () => { selected.clear(); renderGrid(); renderSelBar(); } }, "clear"));
}

// ---- methods -----------------------------------------------------------------------------------------------------
function renderMethods() {
  const where = n => [...new Set(ST.rows.filter(r => r.quantity === n).map(r => r.run))];
  const groups = [...new Set(ST.methods.map(x => x.yaxis))].sort();
  const rows = ST.methods.map(x => {
    const code = h("tr", { style: "display:none" }, h("td", { colspan: 6 }, h("pre", { class: "code" }, x.source || "(no source)"), h("div", { class: "dim" }, x.description || "")));
    const renamed = x.label !== x.code_label, ws = where(x.name);
    return [h("tr", {},
      h("td", {}, h("b", {}, x.label), renamed ? h("div", { class: "over", title: "renamed on this page; the code says otherwise" }, `code: ${x.code_label} `,
          x.path ? h("button", { class: "small", title: "write the shown name into the method's code (nothing is recomputed)", onclick: async () => {
            if (!confirm(`Write "${x.label}" as the label in ${x.path}? Only the @dm.register line changes; nothing is recomputed.`)) return;
            const j = await post("meta", { action: "push-label", name: x.name }); toast(j.ok ? "written into the code" : `could not: ${j.error}`, !j.ok); if (j.ok) load(); } }, "→ code") : null) : null,
        h("div", { class: "dim" }, x.name)),
      h("td", {}, h("span", { class: "linkish", title: "click to move it to another y-axis group", onclick: e => yaxisForm(e, [x.name], x.yaxis, groups) }, x.yaxis),
        x.yaxis !== x.code_yaxis ? h("div", { class: "over" }, `code: ${x.code_yaxis}`) : null, x.units ? h("div", { class: "dim" }, x.units) : null),
      h("td", { class: "dim" }, x.axes.join(" × ")),
      h("td", { class: "dim" }, x.group),
      h("td", { class: "dim" }, ws.length ? ws.join(", ") : "not stored", h("div", {}, x.version)),
      h("td", {}, h("button", { class: "small", onclick: () => { code.style.display = code.style.display === "none" ? "" : "none"; } }, "code"),
        x.path ? null : h("span", { class: "warn" }, " not saved"))), code];
  });
  $("methods").replaceChildren(h("table", { class: "mt" },
    h("thead", {}, h("tr", {}, ["quantity", "y-axis group", "axes", "group", "stored in · version", ""].map(t => h("th", {}, t)))), h("tbody", {}, rows)));
}
function yaxisForm(e, names, cur, groups) {
  const inp = h("input", { type: "text", size: 28, value: cur, list: "yax-list" });
  pop(e, [h("b", { title: "quantities in one group share a y axis in the visualizer · empty = the code's group · nothing is recomputed" }, `y-axis group of ${names.join(", ")} ⓘ`), inp, h("datalist", { id: "yax-list" }, groups.map(g => h("option", { value: g }))),

    h("div", { class: "row" }, h("button", { class: "on", onclick: async () => {
      const j = await post("meta", { action: "yaxis", names, group: inp.value.trim() }); toast(j.ok ? "moved" : `could not: ${j.error}`, !j.ok); if (j.ok) { closePop(); load(); }
    } }, "set"), h("button", { onclick: closePop }, "cancel"))]);
  inp.focus(); inp.select();
}
/** y-axis groups (v8.1, UI review §4.2): each group, its units, the quantities in it (one physical quantity should
 *  be one group: two groups that hold the same thing can be merged by moving the quantities). */
function renderYaxes() {
  const by = new Map();
  for (const x of ST.methods) { if (!by.has(x.yaxis)) by.set(x.yaxis, []); by.get(x.yaxis).push(x); }
  const yu = ST.groups.yunits || {}, all = [...by.keys()].sort();
  $("yaxes").replaceChildren(h("table", { class: "mt" }, h("thead", {}, h("tr", {}, ["y-axis group", "units", "quantities"].map(t => h("th", {}, t)))),
    h("tbody", {}, [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([g, xs]) => {
      const codeUnits = [...new Set(xs.map(x => x.code_units).filter(Boolean))];
      const units = h("input", { type: "text", size: 12, value: yu[g] || "", placeholder: codeUnits.join(" / ") || "none" });
      units.addEventListener("change", async () => { const j = await post("meta", { action: "yunits", group: g, units: units.value.trim() }); toast(j.ok ? `${g}: units ${units.value.trim() || "(none)"}` : `could not: ${j.error}`, !j.ok); if (j.ok) load(); });
      return h("tr", {}, h("td", {}, h("b", {}, g)),
        h("td", {}, units, codeUnits.length > 1 ? h("div", { class: "warn" }, `the methods say ${codeUnits.join(" vs ")}`) : null),
        h("td", {}, xs.map(x => h("div", {}, h("span", { class: "linkish", title: "move to another y-axis group", onclick: e => yaxisForm(e, [x.name], g, all) }, x.label),
          h("span", { class: "dim" }, ` ${x.name}${x.code_units ? " · " + x.code_units : ""}`)))));
    }))));
}
function renderErrors() {
  const errs = Object.entries(ST.load_errors || {});
  $("errors").replaceChildren(...(errs.length ? [h("h2", { class: "warn" }, "Method files that did not load"), ...errs.map(([f, e]) => h("div", { class: "warn" }, `${f}: ${e}`))] : []));
}

// ---- jobs ---------------------------------------------------------------------------------------------------------
async function startCache(names, runs, steps, rewrite) {
  if (!names.length || !runs.length) return toast("nothing to do", true);
  const j = await post("cache", { names, runs, steps, rewrite });
  if (!j.ok) return toast(`could not start: ${j.error}`, true);
  toast(`started: ${names.length > 3 ? names.length + " quantities" : names.join(", ")} for ${runs.length > 3 ? runs.length + " datasets" : runs.join(", ")}`);
  pollJobs(true);
}
async function dropIt(names, runs) {
  const rows = ST.rows.filter(r => names.includes(r.quantity) && runs.includes(r.run)), mb = rows.reduce((a, r) => a + r.MB, 0);
  if (!rows.length) return;
  if (!confirm(`Delete ${rows.length} stored ${rows.length > 1 ? "quantities" : "quantity"} (${fmtMB(mb)}): ${names.join(", ")} in ${runs.join(", ")}? This cannot be undone.`)) return;
  const j = await post("drop", { names, runs });
  toast(j.ok ? `deleted ${rows.length} (${fmtMB(mb)})` : `delete failed: ${j.error || j.out}`, !j.ok);
  selected.clear(); load();
}
// Jobs (v8, human 2026-10-14: "when I compute new things it adds to jobs and then this just clutters, jobs don't seem
// to go away"): jobs at work are listed in full; a finished job shrinks to one line and goes away by itself after
// 10 minutes (a failed or stopped one stays until you clear it); "clear" hides the finished ones now. The last jobs
// stay readable under "earlier jobs". Hidden ids are remembered in this browser only.
const active = j => j.state === "running" || j.state === "waiting";
const HIDE_KEY = "dm.hiddenJobs";
const hiddenJobs = () => { try { return new Set(JSON.parse(localStorage.getItem(HIDE_KEY) || "[]")); } catch { return new Set(); } };
function hideJobs(ids) { const s = hiddenJobs(); ids.forEach(i => s.add(i)); localStorage.setItem(HIDE_KEY, JSON.stringify([...s].slice(-300))); renderJobs(); }
const ago = t => { const m = Math.round((Date.now() / 1000 - t) / 60); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const jobWhat = j => `${j.methods.length > 4 ? j.methods.length + " quantities" : j.methods.join(", ")} · ${j.runs.join(", ")}`;
function jobLog(j) { return h("pre", { class: "code", style: "display:none" }, (j.log || []).join("\n") + (j.error ? "\n" + j.error : "")); }
function renderJobs() {
  const hid = hiddenJobs(), now = Date.now() / 1000;
  const run = JOBS.filter(active);
  const fin = JOBS.filter(j => !active(j) && !hid.has(j.id) && (j.state !== "done" || now - (j.updated || 0) < 600));
  const rest = JOBS.filter(j => !active(j) && !fin.includes(j));
  const full = j => {
    const frac = j.total ? j.done / j.total : 0, log = jobLog(j);
    return h("div", { class: "job" }, h("b", {}, j.methods.length > 4 ? `${j.methods.length} quantities` : j.methods.join(", ")), h("span", {}, j.runs.join(", ")),
      h("div", { class: "bar" + (j.state === "waiting" ? " wait" : "") }, h("div", { style: `width:${(100 * frac).toFixed(0)}%` })),
      h("span", { class: "dim" }, j.state === "waiting" ? `waiting: another job is writing ${j.run || "this dataset"} (one job per dataset at a time)`
        : `${j.run || ""} ${j.done}/${j.total}` + (j.eta_s ? ` · ~${Math.ceil(j.eta_s / 60)} min left` : "")),
      h("button", { onclick: async () => { const r = await post("cancel", { job: j.id }); toast(r.ok ? "cancelling…" : r.error, !r.ok); } }, "cancel"),
      h("button", { onclick: () => { log.style.display = log.style.display === "none" ? "block" : "none"; } }, "log"), log);
  };
  const line = (j, hide = true) => {
    const log = jobLog(j), bad = j.state !== "done";
    return h("div", { class: "jobline" + (bad ? " bad" : "") }, h("span", { class: bad ? "warn" : "ok" }, bad ? "✗" : "✓"),
      h("span", {}, jobWhat(j)), h("span", { class: "dim" }, `${j.state} ${ago(j.updated || j.started)}` + (j.error ? ` · ${j.error.slice(0, 120)}` : "")),
      h("button", { class: "small", onclick: () => { log.style.display = log.style.display === "none" ? "block" : "none"; } }, "log"),
      hide ? h("button", { class: "small", title: "hide this job", onclick: () => hideJobs([j.id]) }, "×") : null, log);
  };
  const parts = [];
  if (run.length || fin.length) parts.push(h("h2", {}, "Jobs", fin.length ? h("button", { class: "small", style: "margin-left:10px", onclick: () => hideJobs(fin.map(j => j.id)) }, `clear ${fin.length} finished`) : null));
  parts.push(...run.map(full), ...fin.map(j => line(j)));
  if (rest.length) parts.push(h("details", { class: "oldjobs" }, h("summary", { class: "dim" }, `earlier jobs (${rest.length})`), ...rest.map(j => line(j, false))));
  $("jobs").replaceChildren(...parts);
}
let pollTimer = null, wasRunning = false;
async function pollJobs(soon = false) {
  clearTimeout(pollTimer);
  try { const r = await fetch("../api/dm/jobs", { cache: "no-store" }); JOBS = (await r.json()).jobs || []; } catch { JOBS = []; }
  renderJobs();
  const running = JOBS.some(active);
  if (wasRunning && !running) load();
  wasRunning = running;
  pollTimer = setTimeout(pollJobs, running || soon ? 2000 : 10000);
}

$("howto").textContent = `import sys; sys.path.insert(0, "/data/personal/Nicholas_Rackers/claude_work")   # until datamgr moves into Aperture_plotting
import datamgr as dm

@dm.register(axes=("theta", "r"), label="E∥/B", yaxis="E∥/B")        # axes: dm.AXES names or dm.Axis(...); yaxis = its y-axis group
def my_Epar_over_B(data):                                             # data = the run at one output
    B2 = data.B1**2 + data.B2**2 + data.B3**2
    return (data.E1 * data.B1 + data.E2 * data.B2 + data.E3 * data.B3) / B2

dm.check(my_Epar_over_B, "baseline-19")        # 3 outputs: small plot, numbers, cost of caching it all
dm.save(my_Epar_over_B)                        # -> datamgr/methods/my_Epar_over_B.py (shows up here)
dm.cache("my_Epar_over_B", runs=["baseline-19"])   # or "compute" on this page (Data tab)

ds = dm.dataset("no-pair-1")                   # read what is stored: its quantities are attributes
ds.twist_angle.sel(r_max=3)                    # -> over time;  ds.twist_angle.sel(t=40) -> over r_max
ds.B1.at(t=40)                                 # maps: one output at a time`;
$("reload").onclick = load;
tokenBox(); load(); pollJobs();
