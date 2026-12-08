// model.js — what a desktop, panel, link group, layer and tool are, and how linked settings work (v3).
//
//   desktop = { panels: [panel], groups: {id: group}, t, fps, loop, expressions }   (views/desktops/)
//   panel   = { id, type: "2d" | "1d", name, title, width, settings, link, template }  (inside desktops; templates: views/templates/)
//   link    = null | { group: id, own: [keys] }   a linked panel reads every setting from its group,
//             except its "own" keys (human 2026-10-01: linked panels replace subpanels — you see which
//             settings are shared and can make any of them the panel's own, or share it again)
//   group   = { id, type, color, settings }       the shared values
//   line    = (1D) { id, run, q, picks: {dim: value in the dim's own coordinate}, pickAs: {dim: coord shown},
//                    timeMode: "follow"|"fixed", fixedTime, label, color, dash, width, visible }
//             A 1D panel has an x axis (a coordinate: time, r_max, θ_foot, r, …) and a y axis (a *kind*:
//             "twist angle", "current", "energy", …); its lines are any datatypes with both (human 2026-10-01).
//   tool    = { id, type: "now" | "line" | "contour", ... }   see newTool()
//   vars    = { name: variable }   named values in the sidebar (v5); a setting holds "$name" instead of a value
import * as R from "./render.js";
import { compileAnalytic } from "./data.js";

export const S = {
  version: 5, desktopName: null, panels: [], groups: {}, vars: {}, style: {}, trange: {}, t: null, fps: 8, loop: true, expressions: "", analytics: "", nextId: 1,
};
export let store = null;
export function setStore(s) { store = s; }
export const newId = () => S.nextId++;
const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

export const srcOf = (run, q) => store.runs[runOf(run)]?.source(q);
export const firstRun = () => Object.keys(store.runs)[0];
export const runNames = () => Object.keys(store.runs).sort();      // menus: alphabetical, not load order

// ---- variables (v5, human 2026-10-05): named values in the sidebar that settings point at --------------------
//   dataset  {name, type: "dataset", value: run}                 a panel's / line's dataset
//   number   {name, type: "number", value}                       picks (r_max …), fixed time, tool positions, levels;
//            value may be a LIST [3, 5, 8] (v5.3): a line's pick draws one curve per value, a tool one rule per
//            value, levels take all values; where one number is needed the first value is used
//   measured {name, type: "measured", panel, line, op, at}       read off a 1D line every frame (max, x at max, …)
//   fit      {name, type: "fit", panel, tool, line, param, run, recipe}   a number of a fit tool's fit, one per dataset (v8.10)
// A setting that follows a variable stores the string "$name". Links share the look; variables share data choices.
export const isRef = v => typeof v === "string" && v[0] === "$";
export const varOf = v => (isRef(v) ? S.vars?.[v.slice(1)] || null : null);
export const MEASURED = new Map();                       // measured variable -> its value at the current frame
// v5.15: a measured variable of a line that follows a list has one value per curve (an array); MEASURED_REF holds
// that list's reference ("$rmaxs"), so tools following the variable use the list's colours
export const MEASURED_REF = new Map();
// v8.10 (human 2026-10-16: "take a measurement of say this k so other things can use it … it saves it per dataset so
// that its easy to plot them with right dataset in other plots"): a fit variable's values, name -> Map(run -> value, or
// a list for a line that follows a list), computed in measure.js for every dataset that has the line's quantity.
// Where one is read, the dataset is the context (a plot: its own dataset; an analytic parameter: its dataset menu),
// else the variable's own `run`.
export const FITVALS = new Map();
let RUN_CTX = null;
/** The dataset fit variables are read for, until set again; returns the previous one (to put back). */
export function setRunContext(r) { const old = RUN_CTX; RUN_CTX = r ?? null; return old; }
export function fitValue(x, run = null) { const v = FITVALS.get(x.name)?.get(runOf(run ?? RUN_CTX ?? x.run)); return v ?? NaN; }
export const validVarName = n => /^[A-Za-z_]\w*$/.test(n);
/** The run a dataset setting means ("baseline-19", or "$A" -> A's value). */
export function runOf(v) { if (!isRef(v)) return v; const x = varOf(v); return x && x.type === "dataset" ? x.value : null; }
export const runLabel = v => (isRef(v) ? `${v.slice(1)} · ${runOf(v) ?? "?"}` : String(v ?? ""));
/** The number a number setting means (a number, or "$n" -> a number / measured variable; a list -> its first). */
export function numOf(v) {
  if (!isRef(v)) return v;
  const x = varOf(v);
  if (!x) return NaN;
  if (x.type === "number") return Number(Array.isArray(x.value) ? x.value[0] : x.value);
  if (x.type === "measured") { const m = MEASURED.get(x.name); return Array.isArray(m) ? m[0] ?? NaN : m ?? NaN; }
  if (x.type === "config") return configValues(x)[0] ?? NaN;
  if (x.type === "fit") { const f = fitValue(x); return Array.isArray(f) ? f[0] ?? NaN : f; }
  return NaN;
}
/** A config variable's numbers (v7.4, human 2026-10-14: "configs of data as an accessible variable … plot an r_max
 *  for my datas twist_rmax 1 and 2"): {type: "config", run: a dataset or "$A", keys: [config names]} → the dataset's
 *  config values, in order (one key: one number; several: a list, e.g. both edges of the twist band). */
export function configValues(x) {
  const conf = store.runs[runOf(x.run)]?.conf || {};
  return (x.keys || []).map(k => (typeof conf[k] === "number" ? conf[k] : NaN));
}
/** All numbers a setting means: [v], or every value of a list variable (v5.3). */
export function listOf(v) {
  if (v === null || v === undefined || v === "") return [];
  if (!isRef(v)) return [Number(v)];
  const x = varOf(v);
  if (x?.type === "number" && Array.isArray(x.value)) return x.value.map(Number);
  if (x?.type === "measured" && Array.isArray(MEASURED.get(x.name))) return [...MEASURED.get(x.name)];   // one per curve (v5.15)
  if (x?.type === "config") return configValues(x);                                                     // v7.4
  if (x?.type === "fit") { const f = fitValue(x); return Array.isArray(f) ? [...f] : [f]; }              // v8.10
  return [numOf(v)];
}
/** The colour of value k of a list variable: its own colour list, else the series colours in order (v5.4). */
export function listColor(v, k) {
  if (v?.type === "measured") { const r = MEASURED_REF.get(v.name); return listColor(r ? varOf(r) : null, k); }   // the line's list (v5.15)
  return v?.colors?.[k] || R.SERIES_COLORS[k % 10];
}
/** A line tool's rules: [[value, colour]]; a list-valued tool draws one rule per value, in the list's colours
 *  unless the tool opted out (tool.listColors === false). */
export function toolRules(t) {
  if (t.mode === "time") return [[S.t + num1(t.offset, 0), t.color]];
  const vals = listOf(t.value), v = varOf(t.value), byList = vals.length > 1 && t.listColors !== false;
  return vals.map((x, k) => [x, byList ? listColor(v, k) : t.color]);
}
// ---- variables everywhere (v5.7, human 2026-10-05: "pretty much anything physically possible to be altered by
// variables") ----------------------------------------------------------------------------------------------------
/** A number setting as a number: its variable's value if it follows one; `dflt` when unset / not a number. */
export const num1 = (v, dflt) => { const x = numOf(v); return x === null || x === undefined || !Number.isFinite(Number(x)) ? dflt : Number(x); };
const NUM_KEYS = ["vmin", "vmax", "linthresh", "decades", "aspect", "ymin", "ymax"];
/** Settings as drawn: number settings that follow a variable become numbers. Picks, fixed times, tool positions and
 *  lines keep their references (they expand lists and read coordinates themselves). */
export function resolved(s) {
  const out = { ...s };
  for (const k of NUM_KEYS) if (isRef(out[k])) out[k] = numOf(out[k]);
  for (const k of ["view", "yview", "fonts"]) {
    if (out[k] && Object.values(out[k]).some(isRef)) out[k] = Object.fromEntries(Object.entries(out[k]).map(([a, b]) => [a, isRef(b) ? numOf(b) : b]));
  }
  return out;
}
/** Text with {name} replaced by that variable's value: a number, a list ("3, 5, 8"), a dataset's run, a measured
 *  value (updated every frame). Unknown names stay as typed. */
export function subVars(text) {
  if (text === null || text === undefined) return text;
  return String(text).replace(/\{([A-Za-z_]\w*)\}/g, (m, n) => {
    const v = S.vars?.[n];
    if (!v) return m;
    if (v.type === "dataset") return String(v.value);
    if (v.type === "measured") { const m = MEASURED.get(n); return Array.isArray(m) ? m.map(R.fmt).join(", ") : R.fmt(m); }
    if (v.type === "config") return configValues(v).map(R.fmt).join(", ");
    if (v.type === "fit") { const f = fitValue(v); return Array.isArray(f) ? f.map(R.fmt).join(", ") : R.fmt(f); }
    return Array.isArray(v.value) ? v.value.map(x => R.fmt(Number(x))).join(", ") : R.fmt(Number(v.value));
  });
}
/** Desktop style (v5.8): font sizes / widths for the whole desktop; S.style holds only what differs from these. */
export const STYLE_DEFAULTS = { title: 12, label: 12, tick: 11, legend: 11, cbar: 11, cbarTick: 10, lineScale: 1, frame: 1, ticklen: 4, family: "system-ui, sans-serif" };
export function styleNow() {
  const s = S.style || {}, out = {};
  for (const [k, d] of Object.entries(STYLE_DEFAULTS)) out[k] = typeof d === "number" ? Math.max(0, num1(s[k], d)) : (s[k] || d);
  return out;
}
/** Text typed for a number variable: "3" -> 3, "3, 5, 8" -> [3, 5, 8]; null if not numbers. */
export function parseNumberValue(text) {
  const t = String(text ?? "").split(/[,\s]+/).filter(Boolean).map(Number);
  if (!t.length || !t.every(isFinite)) return null;
  return t.length === 1 ? t[0] : t;
}
export const numberText = v => (Array.isArray(v) ? v.join(", ") : String(v ?? ""));
/** A typed list ("2, 4, rmax") -> numbers; variable names (with or without $) are resolved. */
export function parseListRefs(text) {
  return String(text ?? "").split(/[,\s]+/).filter(Boolean).flatMap(t => {
    const n = t.replace(/^\$/, "");
    return validVarName(n) && S.vars?.[n] ? listOf("$" + n) : [Number(t)];
  }).filter(isFinite);
}
/** Names of the variables an object refers to. */
export function refsIn(obj) { return new Set([...JSON.stringify(obj ?? null).matchAll(/\$([A-Za-z_]\w*)/g)].map(m => m[1])); }
export function newVarName(type) {
  if (type === "dataset") for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (!S.vars[c]) return c;
  if (type === "config") for (const n of ["band", "conf"]) for (let i = 0; i < 99; i++) { const c = i ? n + i : n; if (!S.vars[c]) return c; }
  const stem = type === "number" ? "n" : type === "measured" ? "m" : "D";
  for (let i = 1; ; i++) if (!S.vars[stem + i]) return stem + i;
}
/** Every stored setting (panels, groups, variables): fn(container, key) for each leaf value. */
function walkValues(fn) {
  const walk = o => {
    if (!o || typeof o !== "object") return;
    for (const k of Object.keys(o)) { if (o[k] && typeof o[k] === "object") walk(o[k]); else fn(o, k); }
  };
  for (const p of S.panels) walk(p.settings);
  for (const g of Object.values(S.groups)) walk(g.settings);
  for (const v of Object.values(S.vars)) walk(v);
}
export function renameVar(old, nw) {
  if (!S.vars[old] || S.vars[nw] || !validVarName(nw)) return false;
  S.vars = Object.fromEntries(Object.entries(S.vars).map(([k, x]) => (k === old ? [nw, { ...x, name: nw }] : [k, x])));
  const re = new RegExp(`\\$${old}\\b`, "g");
  walkValues((o, k) => { if (typeof o[k] === "string" && o[k].includes("$" + old)) o[k] = o[k].replace(re, () => "$" + nw); });
  if (MEASURED.has(old)) { MEASURED.set(nw, MEASURED.get(old)); MEASURED.delete(old); }
  return true;
}
/** Delete a variable; whatever followed it keeps its current value. */
export function deleteVar(name) {
  const v = S.vars[name];
  if (!v) return;
  const m0 = [MEASURED.get(name)].flat()[0];
  const lit = v.type === "dataset" ? v.value : v.type === "number" ? Number(Array.isArray(v.value) ? v.value[0] : v.value) : (isFinite(m0) ? m0 : 0);
  const litText = v.type === "number" && Array.isArray(v.value) ? v.value.join(", ") : String(lit);
  const re = new RegExp(`\\$${name}\\b`, "g");
  delete S.vars[name]; MEASURED.delete(name);
  walkValues((o, k) => {
    const x = o[k];
    if (typeof x !== "string" || !x.includes("$" + name)) return;
    o[k] = x === "$" + name ? lit : x.replace(re, () => litText);
  });
}
/** Which panels (ids) and how many 1D lines use variable `name`. */
export function usesOf(name) {
  const re = new RegExp(`\\$${name}\\b`), panels = [];
  let lines = 0;
  for (const p of S.panels) {
    const s = eff(p);
    if (!re.test(JSON.stringify(s))) continue;
    panels.push(p.id);
    for (const l of s.lines || []) if (re.test(JSON.stringify(l))) lines++;
  }
  return { panels, lines };
}
/** Point every dataset setting showing `run` (in the given panels, or all) at `ref`. Returns how many changed. */
export function bindRun(run, ref, panelIds = null) {
  let n = 0;
  const fix = s => {
    if (!s) return;
    if (s.run === run) { s.run = ref; n++; }
    for (const l of s.lines || []) if (l.run === run) { l.run = ref; n++; }
  };
  for (const p of S.panels) if (!panelIds || panelIds.includes(p.id)) fix(p.settings);
  for (const g of Object.values(S.groups)) if (!panelIds || membersOf(g.id).some(p => panelIds.includes(p.id))) fix(g.settings);
  return n;
}

// ---- linking -----------------------------------------------------------------------------------------------
const GROUP_COLORS = ["#2f6fd0", "#d0612f", "#2a9d5b", "#9b4fc4", "#c49a1f", "#1f9fb0", "#c43f6f"];
export function newGroupColor() {
  const used = new Set(Object.values(S.groups).map(x => x.color));
  return GROUP_COLORS.find(c => !used.has(c)) || GROUP_COLORS[Object.keys(S.groups).length % GROUP_COLORS.length];
}
export const groupOf = p => (p.link ? S.groups[p.link.group] || null : null);

// ---- sharing scopes in a figure (v7.2, human 2026-10-13: "more links between the same plot type for different
// datasets than for different plot types of same dataset") ------------------------------------------------------
//   A figure (a link group laid out in rows and columns) says per FAMILY of settings how it is shared:
//   g.scope[family] = "col" | "row"  — the same value in each figure column / row, kept in the panels' own settings
//   and copied to the column / row when it changes (app.js syncScoped); absent = the usual: shared by every linked
//   panel ("all", the group's value) unless a panel made it its own (link.own; every panel own = "own").
export const SCOPE_FAMILIES = [
  ["dataset", "dataset", ["run"]],
  ["data", "quantity / lines", ["q", "lines"]],
  ["axes", "axes & slices", ["xdim", "ydim", "meridional", "mirror", "logx", "logy", "picks", "timeMode", "fixedTime", "xaxis", "ykind", "abs"]],
  ["colour", "colour map", ["cmap", "reverse", "norm", "linthresh", "decades", "cbarPos"]],
  ["limits", "colour limits", ["limits", "vmin", "vmax", "vsym", "symmetric"]],
  ["view", "pan & zoom", ["view", "yview", "ylim", "ymin", "ymax", "xsym", "ysym", "xdrag", "ydrag"]],
  ["tools", "tools", ["tools"]],
  ["labels", "axis labels & legend", ["labels", "legend", "legendPos", "fonts"]],
  ["style", "size, scale, averaging", ["aspect", "lockAspect", "scale", "avg"]],
];
const FAMILY_OF = new Map(SCOPE_FAMILIES.flatMap(([f, , keys]) => keys.map(k => [k, f])));
export const familyOf = k => FAMILY_OF.get(k) || null;
export const familyKeys = f => SCOPE_FAMILIES.find(x => x[0] === f)?.[2] || [];
/** "col" | "row" when key k is shared per figure column / row in group g; else "all" (the usual linking).
 *  (A v5.12 figure's g.viewMode "col" / "row" is the pan & zoom family's scope.) */
export function scopeOf(g, k) {
  const f = familyOf(k);
  if (!g?.figure || !f) return "all";
  const sc = g.scope?.[f] ?? (f === "view" ? g.viewMode : null);
  return sc === "col" || sc === "row" ? sc : "all";
}
/** The dataset a panel shows: a 2D panel's dataset; a 1D panel's dataset setting if its lines use it (or it has none),
 *  else the dataset of its first recorded line. Lines of this dataset follow it when a figure row changes dataset. */
export function panelRun(s, type) {
  if (type === "2d") return s.run ?? null;
  const runs = (s.lines || []).filter(l => !isFn(l) || isAn(l)).map(l => l.run);
  return !runs.length || runs.includes(s.run) ? s.run ?? runs[0] ?? null : runs[0];
}

export const isLinked = (p, k) => { const g = groupOf(p); return !!g && !p.link.own.includes(k) && k in g.settings && scopeOf(g, k) === "all"; };
export const membersOf = gid => S.panels.filter(p => p.link?.group === gid);

/** Effective settings: the group's values for linked keys, the panel's own for the rest. */
export function eff(p) {
  const g = groupOf(p), s = { ...p.settings };
  if (g) for (const k of Object.keys(g.settings)) if (!p.link.own.includes(k) && scopeOf(g, k) === "all") s[k] = g.settings[k];
  // v5.15 per-tool sharing: the shared tools this panel has not made its own (hideShared), then its own (ownTools)
  if (s.ownTools || s.hideShared) {
    const hide = new Set(s.hideShared || []);
    s.tools = [...(s.tools || []).filter(t => !hide.has(t.id)), ...(s.ownTools || [])];
    delete s.ownTools; delete s.hideShared;
  }
  return s;
}
/** Read/write settings of a panel: writes to a linked key change every panel in the group. */
export const ctxPanel = p => ({
  get: k => (isLinked(p, k) ? groupOf(p).settings[k] : p.settings[k]),
  set: (k, v) => { if (isLinked(p, k)) groupOf(p).settings[k] = v; else p.settings[k] = v; },
  inGroup: () => !!groupOf(p), linked: k => isLinked(p, k), toggleLink: k => toggleLink(p, k),
  own: k => !!groupOf(p) && p.link.own.includes(k),
  // v7.2: "col" / "row" when k is shared with this panel's figure column / row (and not made its own)
  scope: k => { const g = groupOf(p), sc = scopeOf(g, k); return g && !p.free && sc !== "all" && !p.link.own.includes(k) ? sc : null; },
  // a flag that belongs to another setting (± with its window, v5.12): shared exactly when that setting is
  setWith: (k, v, like) => { if (isLinked(p, like)) groupOf(p).settings[k] = v; else p.settings[k] = v; },
});
/** Make key k this panel's own (copying the shared value), or share it again. */
export function toggleLink(p, k) {
  const g = groupOf(p);
  if (!g) return;
  if (scopeOf(g, k) !== "all") {                         // v7.2: per column / row — own ↔ shared with them again
    if (p.link.own.includes(k)) p.link.own = p.link.own.filter(x => x !== k);           // (the app copies their value)
    else { p.settings[k] = clone(p.settings[k]); p.link.own.push(k); }
    return;
  }
  if (isLinked(p, k)) { p.settings[k] = clone(g.settings[k]); p.link.own.push(k); }          // shared -> own (keeps the value)
  else {                                                                                       // own / never set -> shared
    p.link.own = p.link.own.filter(x => x !== k);
    // v5.13 fix: a setting the group never had used to be made "own" here (and its value lost); now this panel's
    // value becomes the shared one
    if (!(k in g.settings)) g.settings[k] = clone(p.settings[k]);
  }
}
/** Panel b joins a's group (made from a's settings if a isn't linked yet). b keeps `own` keys: its data —
 *  2D: dataset + datatype; 1D: its lines + y axis (x axis, zoom, styles stay shared, like apt_fig sharex). */
export function linkPanels(a, b, own = a.type === "1d" ? ["run", "lines", "ykind", "yview"] : ["run", "q"]) {
  let g = groupOf(a);
  if (!g) {
    const id = `g${newId()}`;
    g = S.groups[id] = { id, type: a.type, color: newGroupColor(), settings: clone(eff(a)) };
    a.link = { group: id, own: [] };
  }
  b.settings = { ...clone(eff(b)) };
  b.link = { group: g.id, own: own.filter(k => k in g.settings) };
}
/** Leave the group, keeping the current look as own settings; a group of one dissolves. */
export function unlinkPanel(p) {
  const g = groupOf(p);
  if (!g) return;
  p.settings = clone(eff(p)); p.link = null;
  const rest = membersOf(g.id);
  if (rest.length < 2) { for (const q of rest) { q.settings = clone(eff(q)); q.link = null; } delete S.groups[g.id]; }
}

// ---- axes catalogue (standard dims: r, theta, time, r_max, theta_foot, s, s/s_max ...) ---------------
export function axisInfo(id) {
  // 2026-11-05 (GR data): a manifest may name its time unit (time_units, e.g. "r_g/c"); Aperture4's R_*/c otherwise
  if (id === "time") return { id, label: "t", units: Object.values(store.runs).find(r => r.m.time_units)?.m.time_units || "R_*/c", scale: "linear" };
  for (const run of Object.values(store.runs)) { const c = run.coord(id); if (c) return { id, label: c.label, units: c.units, scale: c.scale || "linear" }; }
  return { id, label: id, units: "", scale: "linear" };
}
export const axisLabel = id => { const a = axisInfo(id); return a.units ? `${a.label} [${a.units}]` : a.label; };
// v8.1 (UI review §2): the x-axis menu in a fixed order (it followed whichever manifest loaded first)
const AXIS_ORDER = ["time", "r", "theta", "r_max", "theta_foot", "s_norm", "r_out"];
export function axisCatalog() {
  const ids = new Set(["time"]);
  for (const run of Object.values(store.runs))
    for (const [n, c] of Object.entries(run.m.coords)) { ids.add(n); if (c.alt) Object.keys(c.alt).forEach(a => ids.add(a)); }
  const rank = a => { const i = AXIS_ORDER.indexOf(a); return i < 0 ? 99 : i; };
  return [...ids].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
/** How source `src` provides axis `id`: {dim, values} (the dim, or an alternative coordinate of it). */
export function fitAxis(src, id) {
  if (!src) return null;
  if (id === "time") return src.hasTime ? { dim: "time", values: src.times } : null;
  for (const d of src.spaceDims) {
    const c = src.run.m.coords[d];
    if (d === id) return { dim: d, values: c.values };
    if (c.alt && c.alt[id]) return { dim: d, values: c.alt[id].values, alt: id };
  }
  return null;
}
export const quantitiesFor = (run, id) => Object.values(store.runs[runOf(run)]?.sources || {}).filter(s => fitAxis(s, id)).map(s => s.name);
/** y-axis kinds that have data along x axis `id` (any run): [{kind, units}] */
export function kindsFor(id) {
  const out = new Map();
  for (const run of Object.values(store.runs)) for (const s of Object.values(run.sources)) if (fitAxis(s, id) && !out.has(s.kind)) out.set(s.kind, s.units);
  return [...out].map(([kind, units]) => ({ kind, units }));
}
let SECTION_ORDER = ["along field lines", "along the surface", "volume integrals", "maps", "raw fields", "expressions"];
/** v6.1: the data manager's group order (data/groups.json) — groups only change how datatypes are listed. */
export function setSectionOrder(order) { if (Array.isArray(order) && order.length) SECTION_ORDER = [...order, "expressions"]; }
export const sectionRank = n => { const i = SECTION_ORDER.indexOf(n); return i < 0 ? 99 : i; };
/** Datatypes of a run that fit x axis `id` (null = any 2D map) and, if given, y kind: [[section, [[name, label]]]] */
export function datatypes(run, id, kind = null) {
  const groups = new Map();
  for (const s of Object.values(store.runs[runOf(run)]?.sources || {})) {
    if (s.isAn) continue;                               // v7: analytic functions go on 1D panels as analytic lines
    if (id ? !fitAxis(s, id) : s.spaceDims.length < 1) continue;
    if (kind && s.kind !== kind) continue;
    if (!groups.has(s.section)) groups.set(s.section, []);
    groups.get(s.section).push([s.name, s.label]);
  }
  return [...groups].sort((a, b) => sectionRank(a[0]) - sectionRank(b[0]));
}
/** Coordinates a dim can be given in: its own + alternatives: [[name, label, values]] */
export function coordChoices(src, d) {
  if (d === "time") return [["time", "t", src.times]];
  const c = src.run.m.coords[d], out = [[d, c.label + (c.units ? ` [${c.units}]` : ""), c.values]];
  for (const [a, v] of Object.entries(c.alt || {})) out.push([a, v.label + (v.units ? ` [${v.units}]` : ""), v.values]);
  return out;
}

export function dimCoord(src, d) {
  if (d === "time") return { values: src.times, label: "t", units: src.run.m.time_units || "R_*/c", scale: "linear" };
  return src.run.m.coords[d];
}
export function indexer(values) {                     // nearest index, ascending or descending coordinates
  if (values.length < 2 || values[values.length - 1] >= values[0]) return v => R.nearestIndex(values, v);
  const rev = values.slice().reverse(), n = values.length;
  return v => { const k = R.nearestIndex(rev, v); return k < 0 ? -1 : n - 1 - k; };
}
/** The coordinate a pick is shown / typed in: `as` if the dim has it, else r_max if it has that, else its own. */
export function pickCoord(src, d, as = null) {
  const ch = coordChoices(src, d);
  return ch.find(c => c[0] === as) || ch.find(c => c[0] === "r_max") || ch[0];
}
/** Index along dim d: `value` is in d's own coordinate, or a variable ("$name") read in coordinate `as`. */
export function pickIndex(src, d, value, as = null) {
  if (isMeanPick(value)) return Math.floor(dimCoord(src, d).values.length / 2);   // averaged, not picked (v5.14)
  if (isRef(value)) {
    const vals = pickCoord(src, d, as)[2], v = numOf(value);
    return isFinite(v) ? Math.max(0, indexer(vals)(v)) : Math.floor(vals.length / 2);
  }
  const c = dimCoord(src, d).values;
  if (value === undefined || value === null) return Math.floor(c.length / 2);
  return Math.max(0, indexer(c)(value));
}
export const parseList = s => String(s ?? "").split(/[,\s]+/).filter(Boolean).map(Number).filter(isFinite);
export const extent = vals => { let a = Infinity, b = -Infinity; for (const v of vals) if (isFinite(v)) { if (v < a) a = v; if (v > b) b = v; } return [a, b]; };
export function isSpherical(src, xd, yd) {
  const g = src.run.m.geometry?.spherical;
  return !!g && xd !== yd && [xd, yd].every(d => d === g.r || d === g.theta);
}

// ---- constructors ------------------------------------------------------------------------------------------
export function newTool(type, extra = {}) {
  const base = { id: newId(), type, visible: true };
  if (type === "now") return { ...base, color: "#000000", dash: "dashed", width: 1, ...extra };
  if (type === "line") return { ...base, orient: "v", mode: "fixed", value: 0, offset: 0, color: "#555555", dash: "dotted", width: 1.2, ...extra };
  if (type === "contour") return { ...base, q: "Psi", levelMode: "rmax", levels: "2,4,6,8", color: "#39ff14", width: 1.2, ...extra };
  // v5.13 (1D): a horizontal line at each curve's mean; a least-squares fit of each curve. line: a line id or null (all);
  // over: "range" = the whole curve (inside the time range on a time axis, narrowed by from / to) | "shown" = the window
  if (type === "mean") return { ...base, line: null, along: null, over: "range", from: null, to: null, curveColors: true, color: "#555555", dash: "dashed", width: 1.2, label: null, ...extra };
  if (type === "fit") return { ...base, line: null, model: "poly", degree: 2, over: "shown", from: null, to: null, curveColors: true, color: "#555555", dash: "dashed", width: 1.4, show: true, ...extra };
  throw new Error(`unknown tool ${type}`);
}
const LABELS = () => ({ xlabel: null, ylabel: null, cbar: null });

export function settings2D(run, q) {
  const src = srcOf(run, q);
  const s = {
    run, q, xdim: null, ydim: null, meridional: true, mirror: false, picks: {}, timeMode: "follow", fixedTime: null,
    cmap: null, reverse: false, norm: "lin", linthresh: null, limits: "frame", vmin: null, vmax: null, symmetric: null,
    decades: 4, abs: false, logx: false, logy: false, lockAspect: true, aspect: 0.8, view: null, tools: [], labels: LABELS(), cbarPos: "auto",
  };
  if (src) setAxes2D(s, src);
  return s;
}
export function setAxes2D(s, src, xd, yd) {
  const g = src.run.m.geometry?.spherical, d = src.spaceDims;
  if (!xd || !yd) {
    if (g && d.includes(g.r) && d.includes(g.theta)) { xd = g.r; yd = g.theta; }
    else { const all = src.hasTime ? ["time", ...d] : d; xd = all[0]; yd = all[1] ?? all[0]; }
  }
  s.xdim = xd; s.ydim = yd;
  const hint = k => k !== "time" && src.run.m.coords[k]?.scale === "log";
  s.logx = hint(xd); s.logy = hint(yd);
  s.view = null;
  if (isSpherical(src, xd, yd)) s.aspect = Math.max(s.aspect || 0, 1.0);
  if ((xd === "time" || yd === "time") && !s.tools.some(t => t.type === "now")) s.tools.push(newTool("now", { color: "#ffffff" }));
}
export function settings1D(xaxis, run, ykind = null) {
  const s = {
    xaxis, ykind, run, lines: [], logx: axisInfo(xaxis).scale === "log", logy: false, abs: false,
    ylim: "auto", ymin: null, ymax: null, view: null, yview: null, aspect: 0.6, lockAspect: false, tools: [], labels: LABELS(),
  };
  if (xaxis === "time") s.tools.push(newTool("now"));
  return s;
}
export function newLine(run, q, extra = {}) {
  return { id: newId(), run, q, picks: {}, pickAs: {}, timeMode: "follow", fixedTime: null, label: null, color: null, dash: "solid", width: 1.6, visible: true, ...extra };
}
/** v3 1D "layers" (with series) -> lines (one per curve; legend styles carried over). */
export function newPanel(type, settings, extra = {}) {
  return { id: newId(), type, name: null, title: null, width: 560, pos: null, settings, link: null, ...extra };
}
export function cloneFresh(obj) {                     // deep copy with fresh ids (insert a setup, copy a panel)
  const c = clone(obj);
  const walk = o => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (o && typeof o === "object") { if ("id" in o && typeof o.id === "number") o.id = newId(); Object.values(o).forEach(walk); }
  };
  walk(c);
  return c;
}

/** v2.x desktops had subpanels: each extra subpanel becomes its own panel, linked to the first. */
/** Defaults for panels read from storage (the v3 subpanel and v4 layer formats went in v8.1: no saved desktop or
 *  setup used them, checked 2026-10-14). */
export function migrate(panels) {
  return panels.map(p => ({ link: null, title: null, ...p }));
}

// ---- the desktop shown when nothing is saved yet -------------------------------------------------------------
/** Also sets S.vars: dataset variables A (and B) and the number variable rmax that the example panels use. */
export function defaultDesktop() {
  const runs = Object.keys(store.runs), out = [];
  S.vars = {};
  if (!runs.length) return out;
  const r0 = runs.includes("baseline-19") ? "baseline-19" : runs[0];
  const r1 = runs.includes("baseline-18") && r0 !== "baseline-18" ? "baseline-18" : runs.find(r => r !== r0);
  S.vars.A = { name: "A", type: "dataset", value: r0 };
  if (r1) S.vars.B = { name: "B", type: "dataset", value: r1 };
  S.vars.rmax = { name: "rmax", type: "number", value: 3 };
  const run = "$A", other = r1 ? "$B" : null;
  const has = (q, r = run) => !!srcOf(r, q);
  // maps: B_φ/B with field lines, E∥/B linked to it, number density
  if (has("Bphi_over_B")) {
    const s = settings2D(run, "Bphi_over_B"); s.view = { x0: 0, x1: 12, y0: -8, y1: 8 }; s.aspect = 1.2;
    if (has("Psi")) s.tools.push(newTool("contour"));
    const a = newPanel("2d", s, { name: "B_φ/B" }); out.push(a);
    if (has("Epar_over_B")) {
      const b = newPanel("2d", JSON.parse(JSON.stringify(s)), { name: "E∥/B (linked)" });
      linkPanels(a, b); b.settings.q = "Epar_over_B"; groupOf(a).row = true; out.push(b);
    }
  }
  if (has("number_density")) {
    const s = settings2D(run, "number_density"); s.view = { x0: 0, x1: 12, y0: -8, y1: 8 }; s.aspect = 1.2; s.norm = "log"; s.decades = 5;
    out.push(newPanel("2d", s, { name: "number density" }));
  }
  const line = (r, q, picks, extra = {}) => newLine(r, q, { picks, ...extra });
  // along field lines: twist (measured solid, drive dashed in the same colour), like twist_time
  if (has("twist_angle")) {
    const s = settings1D("time", run, srcOf(run, "twist_angle").kind); s.abs = true;
    s.lines.push(line(run, "twist_angle", { r_max: "$rmax" }, { color: "#1f77b4" }));
    if (has("drive_twist")) s.lines.push(line(run, "drive_twist", { r_max: "$rmax" }, { color: "#1f77b4", dash: "dashed" }));
    if (other && has("twist_angle", other)) s.lines.push(line(other, "twist_angle", { r_max: "$rmax" }, { color: "#ff7f0e" }));
    out.push(newPanel("1d", s, { name: "twist angle" }));
  }
  if (has("line_current")) {
    const s = settings1D("time", run, srcOf(run, "line_current").kind); s.abs = true;
    for (const r of [run, other].filter(Boolean)) if (has("line_current", r)) s.lines.push(line(r, "line_current", { r_max: "$rmax" }));
    out.push(newPanel("1d", s, { name: "current" }));
  }
  if (has("twist_energy")) {
    const s = settings1D("time", run, srcOf(run, "twist_energy").kind);
    for (const r of [run, other].filter(Boolean)) if (has("twist_energy", r)) s.lines.push(line(r, "twist_energy", { r_out: 5 }));
    out.push(newPanel("1d", s, { name: "twist energy (r < 5)" }));
  }
  if (has("Bphi_surface")) {
    const s = settings1D("theta_foot", run, srcOf(run, "Bphi_surface").kind);
    for (const r of [run, other].filter(Boolean)) if (has("Bphi_surface", r)) s.lines.push(line(r, "Bphi_surface", {}));
    out.push(newPanel("1d", s, { name: "B_φ on the surface" }));
  }
  return out;
}

// ---- time range (v5.12, human 2026-10-06: "some runs are not the same length as others (for instance pairs1 crashed
// at around 70, is there a way I can change the available times?)"; "a long sim but only care about say post twist")
//   S.trange = {from, to, common, axes}: from / to a number or "$var" (unset = the data's own start / end);
//   common = only times every run on the desktop has (the range ends with the shortest run); axes: false = plots
//   with a time axis keep their full extent (default: they show the range unless they have their own window).
/** The time-dependent sources a panel shows. */
export function panelSources(panel) {
  const s = eff(panel);
  if (panel.type === "2d") { const src = srcOf(s.run, s.q); return src ? [src] : []; }
  return (s.lines || []).map(l => srcOf(l.run, l.q)).filter(Boolean);
}
const tTol = t => 1e-6 * Math.max(1, Math.abs(t));
/** The desktop's times: {all, times (inside the range; all of them if the range holds none), a, b, limited, empty,
 *  runs: [{run, t0, t1, n}] shortest first}. */
export function timeInfo() {
  const set = new Set(), runs = new Map();
  for (const p of S.panels) for (const src of panelSources(p)) {
    if (!src.hasTime || !src.times.length) continue;
    src.times.forEach(t => set.add(t));
    const r = runs.get(src.run.name) || { run: src.run.name, t0: Infinity, t1: -Infinity, n: 0 };
    r.t0 = Math.min(r.t0, src.times[0]); r.t1 = Math.max(r.t1, src.times.at(-1)); r.n = Math.max(r.n, src.times.length);
    runs.set(src.run.name, r);
  }
  const all = [...set].sort((x, y) => x - y), rs = [...runs.values()].sort((x, y) => x.t1 - y.t1), tr = S.trange || {};
  let a = num1(tr.from, -Infinity), b = num1(tr.to, Infinity);
  if (tr.common && rs.length > 1) { a = Math.max(a, ...rs.map(r => r.t0)); b = Math.min(b, rs[0].t1); }
  const limited = a > -Infinity || b < Infinity;
  const inR = limited ? all.filter(t => t >= a - tTol(a) && t <= b + tTol(b)) : all;
  return { all, times: inR.length ? inR : all, a, b, limited, empty: limited && !inR.length && all.length > 0, runs: rs };
}
/** The window plots with a time axis show: [a, b] (either may be infinite), or null = their full extent. */
export function timeWindow() {
  if (S.trange?.axes === false) return null;
  const w = timeInfo();
  return w.limited && !w.empty ? [w.a, w.b] : null;
}
/** A run that has ended (or not yet started) at time t keeps its last (first) frame: the note that says so. */
export function outsideNote(src, t) {
  if (!src?.hasTime || src.times.length < 2 || t === null || t === undefined) return null;
  const T = src.times, half = (T.at(-1) - T[0]) / (T.length - 1) / 2;
  if (t > T.at(-1) + half) return `${src.run.name} ends at t = ${R.fmt(T.at(-1))}: its last frame is shown`;
  if (t < T[0] - half) return `${src.run.name} starts at t = ${R.fmt(T[0])}: its first frame is shown`;
  return null;
}

/** A function line y = f(x) (v5.13) rather than a recorded datatype. Analytic lines (v7) are function lines too. */
export const isFn = l => typeof l?.fn === "string";

// ---- analytic functions (v7, human 2026-10-13: "a more general thing … define a new thing like
// Twist_angle_analytic = 2 * {line_current} * {r_max}^2 * sqrt(1 - 1/{r_max}) / {Bp} … when I then pull it into the
// function plotter gives me those things as options to put in numbers or variables") --------------------------------
//   line = { id, an: name, fn: its formula (kept so the line works where the definition is missing), run: the dataset
//            its data / config parameters come from, bind: {param: binding}, label, color, dash, width, visible }
//   binding = {mode: "x"} the panel's x axis · {mode: "value", value: number | "$var"} (a list: one curve per value)
//           · {mode: "data", q} a datatype of the line's dataset, read where the curve is (its x, the time, and the
//             value of a parameter named like its other dims: {r_max} …) · {mode: "conf", key} a config number
//           · {mode: "time"} the slider's time
/** An analytic line (v7). */
export const isAn = l => typeof l?.an === "string";
/** The analytic function a line uses: the desktop's definition (it follows edits), else the formula the line keeps. */
export function anDef(line) {
  const d = store.analytics?.[line.an];
  if (d) return d;
  try { const c = compileAnalytic(line.fn); return { name: line.an, formula: line.fn, label: line.anLabel || line.an, kind: line.anKind || line.anLabel || line.an, params: c.params, f: c.f, missing: true }; }
  catch (e) { return { name: line.an, formula: line.fn, label: line.an, params: [], error: e.message }; }
}
/** How each parameter is filled: the line's choice, else the automatic one (anDefault). */
export function anBindings(line, xaxis) {
  const run = store.runs[runOf(line.run)], out = {};
  for (const p of anDef(line).params) out[p] = line.bind?.[p] ?? anDefault(p, xaxis, run);
  return out;
}
/** The automatic choice for parameter p, from its name: the panel's x axis (same name; t / time on a time axis) · a
 *  datatype of the dataset · a config number · a number / measured variable · t / time = the slider's time · else a
 *  value to type ("each variable is a possible axis": any parameter can be set to the x axis by hand). */
export function anDefault(p, xaxis, run) {
  const isT = p === "t" || p === "time";
  if (p === xaxis || (isT && xaxis === "time")) return { mode: "x" };
  if (run?.sources[p] && !run.sources[p].isAn) return { mode: "data", q: p };
  if (typeof run?.conf?.[p] === "number") return { mode: "conf", key: p };
  if (["number", "measured", "config", "fit"].includes(S.vars?.[p]?.type)) return { mode: "value", value: "$" + p };
  if (isT) return { mode: "time" };
  return { mode: "value", value: null };
}
/** A new analytic line for definition `def` (data and config parameters from dataset `run`). */
export function newAnalyticLine(def, run) {
  return { id: newId(), an: def.name, fn: def.formula, anLabel: def.label, anKind: def.kind, run, bind: {}, label: null, color: null, dash: "solid", width: 1.6, visible: true };
}

/** A line's pick that averages its dim instead of picking a value (v5.14, human 2026-10-06: "mean along s/smax"):
 *  {mean: true, from, to} in the dim's shown coordinate (from / to: numbers or variables; null = the whole dim). */
export const isMeanPick = p => !!p && typeof p === "object" && p.mean === true;

// ---- per-tool sharing (v5.15, human 2026-10-06: "make each tool used a choice to link or unlink") -----------------
//   In a linked panel the group's tools are shared; settings.ownTools are this panel's own tools (an own copy of a
//   shared tool remembers it in .of) and settings.hideShared the ids of shared tools this panel does not draw.
/** Share tool t with the linked panels (share = true) or make it this panel's own; the other panels keep theirs. */
export function setToolShared(p, t, share) {
  const g = groupOf(p);
  if (!g) return;
  if (!("tools" in g.settings)) {                       // a group without a tools list: every member's tools are its own
    for (const q of membersOf(g.id)) { q.settings.ownTools = [...(q.settings.ownTools || []), ...(q.settings.tools || [])]; delete q.settings.tools; }
    g.settings.tools = [];
  }
  if (p.link.own.includes("tools")) {                    // all tools own (before v5.15): the same, per tool
    p.settings.ownTools = [...(p.settings.ownTools || []), ...(p.settings.tools || [])];
    p.settings.hideShared = [...new Set([...(p.settings.hideShared || []), ...g.settings.tools.map(x => x.id)])];
    p.link.own = p.link.own.filter(k => k !== "tools"); delete p.settings.tools;
  }
  const shared = g.settings.tools, own = p.settings.ownTools || [], hide = p.settings.hideShared || [];
  if (share) {
    p.settings.ownTools = own.filter(x => x !== t);
    if (t.of != null && shared.some(x => x.id === t.of)) p.settings.hideShared = hide.filter(id => id !== t.of);   // back to the shared one
    else { const n = { ...t }; delete n.of; shared.push(n); }
  } else {
    p.settings.ownTools = [...own, { ...clone(t), id: newId(), of: t.id }];
    p.settings.hideShared = [...hide, t.id];
  }
}
