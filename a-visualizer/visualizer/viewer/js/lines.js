// lines.js — the "+ line" form and the legend's line editor of 1D panels (human 2026-10-01): pick a dataset
// and a datatype that fits the panel's x and y axes (readable names, grouped by section), the value of every
// other dim (in any of its coordinates, e.g. r_max or θ_foot), then colour / style / label. Edits apply live.
// v5 (human 2026-10-05): datasets may be variables; values may be variable names; the header has one chip per
// dataset of the panel (swap / remove all its lines) and "+ dataset" (this panel's lines for another dataset).
import * as R from "./render.js";
import { S, store, srcOf, fitAxis, ctxPanel, eff, panelRun, datatypes, coordChoices, newLine, newId, indexer, pickIndex, pickCoord, isRef, runOf, runLabel, runNames, numOf, isFn, isMeanPick,
  isAn, anDef, anBindings, newAnalyticLine, axisLabel } from "./model.js";
import { compileFunction } from "./data.js";
import { el, select, popover, closePopover, colorPicker } from "./ui.js";
import { DASHES } from "./render.js";
import { runSelect, numRef, parseNumRef, newMeasuredVar, varPick, fontSize } from "./vars.js";
import { varOf } from "./model.js";
import { expansions } from "./panel1d.js";

/** Scale controls (v5.5): "÷ its own max", "÷ max of <datatype> on the same line" (e.g. the drive twist),
 *  "÷ its value at x =", "÷ number / variable". inherit = a line's control (first choice: as the panel). */
export function scaleControls(spec, onChange, run, xaxis, inherit = false) {
  const mode = spec === undefined ? (inherit ? "inherit" : "none") : spec === null ? "none" : spec.mode;
  const groups = datatypes(run, xaxis, null), all = groups.flatMap(([, it]) => it.map(([n]) => n));
  const defQ = all.includes("drive_twist") ? "drive_twist" : all[0];
  const set = patch => onChange({ ...(spec || {}), ...patch });
  const out = [select([...(inherit ? [["inherit", "as the panel"]] : []), ["none", "none"], ["max", "÷ its own max |y|"], ["mean", "÷ its own mean"], ["ref", "÷ max |y| of … (same line)"], ["at", "÷ its value at x ="], ["num", "÷ number / variable"]], mode,
    m => (m === "inherit" ? onChange(undefined) : m === "none" ? onChange(inherit ? { mode: "none" } : null) : set({ mode: m, q: spec?.q ?? defQ })),
    { title: "divide each curve, e.g. twist angle ÷ max |drive twist| of the same field line, to compare shapes" })];
  if (mode === "ref") out.push(groupedSelect(groups, spec.q ?? defQ, q => set({ q })));
  if (mode === "at") out.push(numRef(spec.at ?? null, v => set({ at: v }), { size: 6, placeholder: "x", title: "x position (a number or a variable)" }));
  if (mode === "num") out.push(numRef(spec.value ?? 1, v => set({ value: v ?? 1 }), { size: 6, title: "divide by (a number or a variable)" }));
  if (mode === "mean") out.push(numRef(spec.from ?? null, v => set({ from: v }), { size: 4, placeholder: "from", title: "mean from x = (empty = the start; on a time axis the desktop's time range)" }),
    numRef(spec.to ?? null, v => set({ to: v }), { size: 4, placeholder: "to", title: "mean to x = (empty = the end)" }));
  return out;
}

function keepOnScreen(box) {                                 // keep a re-filled pop-over on screen
  const r = box.getBoundingClientRect();
  if (r.bottom > innerHeight - 8) box.style.top = Math.max(8, innerHeight - r.height - 8) + "px";
  if (r.right > innerWidth - 8) box.style.left = Math.max(8, innerWidth - r.width - 8) + "px";
}
export function groupedSelect(groups, value, onchange, props = {}) {
  return el("select", { ...props, onchange: e => onchange(e.target.value) },
    groups.map(([sec, items]) => el("optgroup", { label: sec }, items.map(([v, lab]) => el("option", { value: v, selected: v === value }, lab)))));
}
const tokens = t => String(t ?? "").split(/[,\s]+/).filter(Boolean);
/** One typed value -> a pick: a variable ("$name", read in the shown coordinate) or the dim's own coordinate value. */
function pickOf(tok, vals, own) {
  const r = parseNumRef(tok);
  if (r.error || r.value === null) return undefined;
  if (isRef(r.value)) return r.value;
  const i = indexer(vals)(r.value);
  return i >= 0 ? own[i] : undefined;
}

/** Rows for the dims of `src` other than the x axis; writes into the draft line `d`. */
function dimRows(src, xdim, d, onChange, allowList) {
  const rows = [];
  for (const dim of src.dims) {
    if (dim === xdim) continue;
    if (dim === "time") {
      rows.push(el("div", { class: "pop-row" }, el("span", { class: "lab" }, "time"),
        el("select", { onchange: e => { d.timeMode = e.target.value; onChange(true); } },
          el("option", { value: "follow", selected: d.timeMode !== "fixed" && d.timeMode !== "mean" }, "follows the slider"),
          el("option", { value: "fixed", selected: d.timeMode === "fixed" }, "fixed at"),
          el("option", { value: "mean", selected: d.timeMode === "mean" }, "mean over")),                  // v5.14
        d.timeMode === "fixed" ? numRef(d.fixedTime ?? Number(R.fmt(S.t)), v => { d.fixedTime = v; onChange(); }, { size: 6, title: "time" }) : null,
        d.timeMode === "mean" ? [numRef(d.timeFrom ?? null, v => { d.timeFrom = v; onChange(); }, { size: 5, placeholder: "from", title: "from t = (empty = the start of the desktop's time range)" }), "–",
          numRef(d.timeTo ?? null, v => { d.timeTo = v; onChange(); }, { size: 5, placeholder: "to", title: "to t = (empty = its end)" })] : null));
      continue;
    }
    const choices = coordChoices(src, dim), as = pickCoord(src, dim, d.pickAs?.[dim])[0];
    const vals = choices.find(c => c[0] === as)[2], own = choices[0][2], p = d.picks?.[dim];
    // v5.14 (human 2026-10-06: "mean along s/smax"): one value, or the mean over (a range of) this dim
    const modeSel = el("select", { title: "one value, or the mean over this coordinate (a range of it: from – to, empty = all)", onchange: e => {
      if (e.target.value === "mean") { d.picks = { ...(d.picks || {}), [dim]: { mean: true, from: null, to: null } }; delete (d.pickValues || {})[dim]; }
      else { const rest = { ...(d.picks || {}) }; delete rest[dim]; d.picks = rest; }
      onChange(true);
    } }, el("option", { value: "value", selected: !isMeanPick(p) }, "="), el("option", { value: "mean", selected: isMeanPick(p) }, "mean over"));
    const coordSel = () => el("select", { title: "give the value in this coordinate", onchange: e => {
        d.pickAs = { ...(d.pickAs || {}), [dim]: e.target.value }; delete (d.pickValues || {})[dim];
        if (isMeanPick(d.picks?.[dim])) d.picks = { ...d.picks, [dim]: { mean: true, from: null, to: null } };   // the range was in the old coordinate
        onChange(true);
      } }, choices.map(([n, lab]) => el("option", { value: n, selected: n === as }, lab)));
    if (isMeanPick(p)) {
      const setP = (k, v) => { d.picks = { ...d.picks, [dim]: { ...d.picks[dim], [k]: v } }; onChange(); };
      rows.push(el("div", { class: "pop-row" }, el("span", { class: "lab" }, dim), coordSel(), modeSel,
        numRef(p.from ?? null, v => setP("from", v), { size: 5, placeholder: R.fmt(Math.min(...vals)), title: "from (empty = all)" }), "–",
        numRef(p.to ?? null, v => setP("to", v), { size: 5, placeholder: R.fmt(Math.max(...vals)), title: "to (empty = all)" })));
      continue;
    }
    const cur = d.pickValues?.[dim] ?? (isRef(p) ? p.slice(1) : R.fmt(vals[pickIndex(src, dim, p)]));
    const inp = el("input", { type: "text", size: allowList ? 14 : 8, value: cur, class: isRef(p) ? "numref bound" : "",
      title: (allowList ? "one value, or several separated by commas (one line each)" : "value") + " · or a variable's name, e.g. rmax (a list variable draws this line once per value)",
      onchange: e => {
        const first = tokens(e.target.value)[0], v = first === undefined ? undefined : pickOf(first, vals, own);
        inp.classList.toggle("bad", first !== undefined && v === undefined);
        if (v === undefined) return;
        d.pickValues = { ...(d.pickValues || {}), [dim]: e.target.value };
        d.picks = { ...(d.picks || {}), [dim]: v };
        d.pickAs = { ...(d.pickAs || {}), [dim]: as };
        onChange(isRef(v) !== isRef(p));
      } });
    rows.push(el("div", { class: "pop-row" }, el("span", { class: "lab" }, dim), coordSel(), modeSel, inp, varPick(inp)));
  }
  return rows;
}

/** "+ line": data (one or more new lines; comma-separated values of one dim make several) or (v8.8) an analytic function
 *  with its parameters set right here. New lines start with the panel's dataset. */
let addKind = "data";
export function openAddLine(panel, clientX, clientY, api) {
  const c = ctxPanel(panel), s = eff(panel), runs = Object.keys(store.runs);
  const run0 = panelRun(s, panel.type) || s.lines?.find(l => !isFn(l) || isAn(l))?.run || runs[0];
  const d = { run: run0, q: null, picks: {}, pickAs: {}, pickValues: {}, timeMode: "follow" };
  const defs = Object.values(store.analytics || {});
  let draft = defs.length ? newAnalyticLine(defs[0], run0) : null;
  const box = popover(clientX, clientY, []);
  const kindSw = () => el("span", { class: "modesw" }, ["data", "analytic"].map(k => el("button", { class: addKind === k ? "on" : "", title: k === "data" ? "a stored quantity of a dataset" : "an analytic function (Functions tab)",
    onclick: () => { addKind = k; draw(); } }, k)));
  const add = (l, e) => {
    const lines = c.get("lines") || [];
    lines.push(l); c.set("lines", lines);
    closePopover(); api.changed(panel, true);
    return lines;
  };
  const draw = () => {
    const title = el("div", { class: "pop-title" }, `add a line  (x: ${s.xaxis}${s.ykind ? `, y: ${s.ykind}` : ""})`);
    if (addKind === "analytic") {
      if (!draft) { box.replaceChildren(title, kindSw(), el("div", { class: "dim" }, "No functions yet: Functions tab in the sidebar → ＋")); keepOnScreen(box); return; }
      const def = anDef(draft);
      box.replaceChildren(title, kindSw(),
        el("div", { class: "pop-row" }, el("span", { class: "lab" }, "function"),
          select(defs.map(a => [a.name, `${a.label} (${a.name})`]), draft.an, v => { const a = store.analytics[v]; if (a) { draft = newAnalyticLine(a, draft.run); draw(); } })),
        el("div", { class: "pop-row an-formula" }, `${def.name} = ${def.formula}`),
        ...analyticParamRows(draft, s, () => {}, draw),              // each quantity / config parameter names its dataset
        el("div", { class: "pop-row" },
          el("button", { class: "on", onclick: () => { add(draft); } }, "add"),
          el("button", { onclick: closePopover }, "cancel")));
      keepOnScreen(box);
      return;
    }
    const groups = datatypes(d.run, s.xaxis, s.ykind);
    if (!groups.some(([, it]) => it.some(([n]) => n === d.q))) { d.q = groups[0]?.[1][0]?.[0] ?? null; d.picks = {}; d.pickValues = {}; }
    const src = d.q && srcOf(d.run, d.q), fit = src && fitAxis(src, s.xaxis);
    box.replaceChildren(
      el("div", { class: "pop-title", title: "only quantities with this panel's x axis" + (s.ykind ? " and y axis" : "") + " are listed · values can be variable names (e.g. rmax)" }, `add a line  (x: ${s.xaxis}${s.ykind ? `, y: ${s.ykind}` : ""})`),
      kindSw(),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "dataset"), runSelect(d.run, v => { d.run = v; draw(); })),
      groups.length ? el("div", { class: "pop-row" }, el("span", { class: "lab" }, "quantity"), groupedSelect(groups, d.q, v => { d.q = v; d.picks = {}; d.pickValues = {}; draw(); }))
                    : el("div", { class: "warn" }, `${runLabel(d.run)} has nothing with x = ${s.xaxis}${s.ykind ? ` and y = ${s.ykind}` : ""}`),
      ...(fit ? dimRows(src, fit.dim, d, redraw => redraw && draw(), true) : []),
      el("div", { class: "pop-row" },
        el("button", { class: "on", disabled: !fit, onclick: () => {
          const lines = c.get("lines") || [], listDim = Object.keys(d.pickValues || {}).find(k => tokens(d.pickValues[k]).length > 1);
          const make = picks => newLine(d.run, d.q, { picks, pickAs: { ...d.pickAs }, timeMode: d.timeMode, fixedTime: d.fixedTime ?? null, timeFrom: d.timeFrom ?? null, timeTo: d.timeTo ?? null });
          if (listDim) {
            const own = coordChoices(src, listDim)[0][2], vals = pickCoord(src, listDim, d.pickAs[listDim])[2];
            for (const tok of tokens(d.pickValues[listDim])) { const v = pickOf(tok, vals, own); if (v !== undefined) lines.push(make({ ...d.picks, [listDim]: v })); }
          } else lines.push(make({ ...d.picks }));
          c.set("lines", lines);
          if (!s.ykind) c.set("ykind", src.kind);
          closePopover(); api.changed(panel, true);
        } }, "add"),
        el("button", { onclick: closePopover }, "cancel"),
        el("button", { title: "a curve y = f(x) you type, e.g. a*x^2 + b", onclick: e => {
          const l = { id: newId(), fn: "x", run: d.run, label: null, color: null, dash: "dashed", width: 1.6, visible: true };
          const lines = add(l);
          openEditLine(panel, l.id, e.clientX, e.clientY, api, R.SERIES_COLORS[(lines.length - 1) % 10], "y = x");
        } }, "+ y = f(x)")));
    keepOnScreen(box);
  };
  draw();
}

/** Legend click: edit one line (dataset, datatype, dim values, colour, style, label), live. */
export function openEditLine(panel, lineId, clientX, clientY, api, defaultColor, autoLabel) {
  const c = ctxPanel(panel), s = eff(panel);
  const lines = c.get("lines") || [], line = lines.find(l => l.id === lineId);
  if (!line) return;
  const push = (rebuild = false) => { c.set("lines", lines); api.changed(panel, rebuild); };
  const box = popover(clientX, clientY, []);
  if (isAn(line)) return editAnalytic(panel, line, lines, push, box, api, defaultColor);          // v7
  if (isFn(line)) return editFunction(panel, line, lines, push, box, api, defaultColor);
  const draw = () => {
    const groups = datatypes(line.run, s.xaxis, s.ykind), src = srcOf(line.run, line.q), fit = src && fitAxis(src, s.xaxis);
    const lab = el("input", { type: "text", size: 30, value: line.label ?? autoLabel });
    lab.addEventListener("input", () => { line.label = lab.value === autoLabel || lab.value === "" ? null : lab.value; push(); });
    lab.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === "Escape") closePopover(); });
    box.replaceChildren(
      el("div", { class: "pop-title" }, "line"),
      lab,
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "dataset"), runSelect(line.run, v => { line.run = v; push(); draw(); })),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "quantity"), groupedSelect(groups.length ? groups : [["", [[line.q, line.q]]]], line.q, v => { line.q = v; line.picks = {}; push(); draw(); })),
      ...(fit ? dimRows(src, fit.dim, line, redraw => { push(); if (redraw) draw(); }, false) : [el("div", { class: "warn" }, src ? `${line.q} has no ${s.xaxis} axis in ${runLabel(line.run)}`
        : `${line.q} is not cached for ${runLabel(line.run)}: compute it in the data manager (🗂 data), then ⟳ refresh data`)]),
      ...(() => {                                       // v5.4: a list line's colours come from its list variable
        const sub = expansions(line, s.xaxis)[0];
        if (!sub) return [colorPicker(line.color || defaultColor, col => { line.color = col; push(); }, api.usedColors())];
        const name = String(sub.ref).slice(1), follow = line.listColors !== false;
        return [el("label", { class: "chk", title: "on: each value has the colour set for it in the sidebar (the same in every line); off: shades of this line's own colour" },
            el("input", { type: "checkbox", checked: follow, onchange: e => { line.listColors = e.target.checked ? undefined : false; push(); draw(); } }),
            `colours from the list "${name}" (one per value, set in the sidebar)`),
          follow ? null : colorPicker(line.color || defaultColor, col => { line.color = col; push(); }, api.usedColors())];
      })(),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "scale"),
        scaleControls(line.scale, v => { if (v === undefined) delete line.scale; else line.scale = v; push(); draw(); }, line.run, s.xaxis, true)),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "average"), "±",              // v5.13
        numRef(line.avg ?? null, v => { if (v === null) delete line.avg; else line.avg = v; push(); }, { size: 3, placeholder: s.avg != null ? String(isRef(s.avg) ? s.avg.slice(1) : s.avg) : "0",
          title: "average over ±N frames (profiles) or a running mean over ±N points (time series); empty = as the panel; 0 = none" }), "frames"),
      el("div", { class: "pop-row" }, "style",
        el("select", { onchange: e => { line.dash = e.target.value; push(); } }, Object.keys(DASHES).map(k => el("option", { value: k, selected: k === (line.dash || "solid") }, k))),
        "width", numRef(line.width ?? 1.6, w => { if (isRef(w) || w > 0) { line.width = w; push(); } }, { size: 3, title: "line width (a number or a variable)" }),
        el("label", { class: "chk" }, el("input", { type: "checkbox", checked: line.visible !== false, onchange: e => { line.visible = e.target.checked; push(); } }), "shown")),
      el("div", { class: "pop-row pop-sep" },
        el("button", { onclick: () => { lines.push({ ...JSON.parse(JSON.stringify(line)), id: S.nextId++, color: null, label: null }); closePopover(); push(true); } }, "duplicate"),
        el("button", { onclick: () => { lines.splice(lines.indexOf(line), 1); closePopover(); push(true); } }, "remove line"),
        el("button", { onclick: () => { line.label = null; line.color = null; line.dash = "solid"; line.width = 1.6; push(); draw(); } }, "↺ automatic style"),
        el("button", { title: "make a variable from this line (max, min, x at max, value now …) that tools and picks can follow", onclick: () => { closePopover(); newMeasuredVar({ panel: panel.id, line: line.id }); } }, "measure → variable"),
        el("button", { onclick: closePopover }, "done")),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "legend text"), fontSize(c, "legend", () => api.changed(panel, false))),   // v8.9.6
      el("div", { class: "pop-hint" }, `automatic label: ${autoLabel} · your label is used as typed: {v} = this curve's list value, {name} = a variable's value · changes apply immediately`));
    keepOnScreen(box);
  };
  draw();
}

/** Editor of a function line y = f(x) (v5.13, human 2026-10-06: "plotting analytic functions … a quadratic to see how it
 *  fits data"). The formula takes x, t (the slider's time), number variables (a list draws one curve per value; a
 *  measured variable its value now) and, if a dataset is chosen, the numbers of its config. Live as you type. */
function editFunction(panel, line, lines, push, box, api, defaultColor) {
  const draw = () => {
    const run = runOf(line.run), conf = (run && store.runs[run]?.conf) || {};
    const confNums = Object.entries(conf).filter(([, v]) => typeof v === "number").map(([k]) => k);
    const vars = Object.values(S.vars).filter(v => ["number", "measured", "config", "fit"].includes(v.type)).map(v => v.name);
    const f = el("input", { type: "text", size: 34, value: line.fn, class: "numref", title: "e.g. a*x^2 + b*x + c, 2*pi*x, sqrt(x), exp(-x/tau), x^1.5" });
    const err = el("div", { class: "warn" });
    const check = () => { try { compileFunction(f.value, conf, n => vars.includes(n)); err.textContent = ""; return true; } catch (e) { err.textContent = e.message; return false; } };
    f.addEventListener("input", () => { if (check()) { line.fn = f.value; push(); } });
    f.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === "Escape") closePopover(); });
    const lab = el("input", { type: "text", size: 30, value: line.label ?? "", placeholder: `y = ${line.fn}` });
    lab.addEventListener("input", () => { line.label = lab.value === "" ? null : lab.value; push(); });
    const sub = expansions(line)[0];
    box.replaceChildren(
      el("div", { class: "pop-title" }, "function line"),
      el("div", { class: "pop-row" }, "y =", f), err,
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "label"), lab),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "config of"),
        select([["", "(none)"], ...runNames().map(r => [r, r]), ...Object.values(S.vars).filter(v => v.type === "dataset").map(v => ["$" + v.name, `${v.name} · ${v.value}`])],
          line.run ?? "", v => { line.run = v || null; push(); draw(); }, { title: "a dataset whose config numbers (e.g. the drive's) the formula may use by name" })),
      sub ? el("label", { class: "chk", title: "on: each value has the colour set for it in the sidebar; off: shades of this line's own colour" },
          el("input", { type: "checkbox", checked: line.listColors !== false, onchange: e => { line.listColors = e.target.checked ? undefined : false; push(); draw(); } }),
          `colours from the list "${sub.fnvar}" (one curve per value)`) : null,
      !sub || line.listColors === false ? colorPicker(line.color || defaultColor, col => { line.color = col; push(); }, api.usedColors()) : null,
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "scale"),
        scaleControls(line.scale, v => { if (v === undefined) delete line.scale; else line.scale = v; push(); draw(); }, line.run || runNames()[0], eff(panel).xaxis, true)),
      el("div", { class: "pop-row" }, "style",
        el("select", { onchange: e => { line.dash = e.target.value; push(); } }, Object.keys(DASHES).map(k => el("option", { value: k, selected: k === (line.dash || "solid") }, k))),
        "width", numRef(line.width ?? 1.6, w => { if (isRef(w) || w > 0) { line.width = w; push(); } }, { size: 3 }),
        el("label", { class: "chk" }, el("input", { type: "checkbox", checked: line.visible !== false, onchange: e => { line.visible = e.target.checked; push(); } }), "shown")),
      el("div", { class: "pop-row pop-sep" },
        el("button", { onclick: () => { lines.push({ ...JSON.parse(JSON.stringify(line)), id: S.nextId++, color: null, label: null }); closePopover(); push(true); } }, "duplicate"),
        el("button", { onclick: () => { lines.splice(lines.indexOf(line), 1); closePopover(); push(true); } }, "remove line"),
        el("button", { onclick: closePopover }, "done")),
      el("div", { class: "pop-hint" }, "Names: x, t (the slider's time), pi, e" + (vars.length ? `, variables: ${vars.join(", ")}` : "") +
        (confNums.length ? `, config: ${confNums.slice(0, 12).join(", ")}${confNums.length > 12 ? " …" : ""}` : "") +
        ". Functions: sqrt abs exp log ln log10 sin cos tan asin acos atan atan2 sign min max pow. Powers: x^2. A list variable draws one curve per value."));
    check();
    keepOnScreen(box);
  };
  draw();
}

/** Every datatype of a dataset (any dims), grouped by section: what an analytic line's {parameter} can read. */
function allDatatypes(run) {
  const groups = new Map();
  for (const s of Object.values(store.runs[runOf(run)]?.sources || {})) {
    if (s.isAn) continue;
    if (!groups.has(s.section)) groups.set(s.section, []);
    groups.get(s.section).push([s.name, s.label]);
  }
  return [...groups];
}
/** Editor of an analytic line (v7, human 2026-10-13: "when I then pull it into the function plotter gives me those
 *  things as options to put in numbers or variables … so long as when I apply it onto a panel it gives me the
 *  appropriate options"). Which function, the dataset its datatypes / config numbers come from, and what fills each
 *  {parameter}: the x axis, a number or variable (var ▾; a list draws one curve per value), a datatype, a config
 *  number or the slider's time. "automatic" rows follow the parameter's name (anDefault). Live. */
/** The rows that set what fills each {parameter} of analytic line `line` (the line editor and "+ line" → analytic):
 *  the x axis, a number or variable (a list draws one curve per value), a quantity, a config number or the slider's time;
 *  v8.8: a quantity / config number from its own dataset (default: the line's). push() applies, redraw() redraws. */
export function analyticParamRows(line, s, push, redraw) {
  const def = anDef(line), b = anBindings(line, s.xaxis);
  const setB = (p, nb) => { line.bind = { ...(line.bind || {}), [p]: nb }; push(); redraw(); };
  const resetB = p => { const nb = { ...(line.bind || {}) }; delete nb[p]; line.bind = nb; push(); redraw(); };
  const scalar = p => ["value", "conf", "time"].includes(b[p]?.mode);
  const runB = x => (x.run !== undefined && x.run !== null ? x.run : line.run);
  // where a quantity is read: along the x axis or one number; its other dims from parameters named like them
  const dataNote = (q, brun) => {
    const src = srcOf(brun, q);
    if (!src) return el("span", { class: "warn" }, `not cached for ${runOf(brun) ?? "this dataset"}`);
    const fit = fitAxis(src, s.xaxis), parts = [fit ? `along ${axisLabel(s.xaxis)}` : "one number"];
    for (const d of src.spaceDims) {
      if (fit && d === fit.dim) continue;
      const ch = coordChoices(src, d), pp = def.params.find(x => scalar(x) && ch.some(c => c[0] === x));
      parts.push(pp ? `${ch.find(c => c[0] === pp)[0]} = {${pp}}` : `${ch[0][1].replace(/ \[.*\]$/, "")}: its middle value`);
    }
    if (src.hasTime && !(fit && fit.dim === "time")) parts.push(["t", "time"].some(x => b[x]?.mode === "value") ? "at t = {t}" : "at the slider's time");
    return el("span", { class: "dim", title: parts.join(", ") }, "ⓘ");
  };
  const prow = p => {
    const x = b[p], own = !!line.bind?.[p], brun = runB(x), R0 = store.runs[runOf(brun)];
    const confNums = Object.entries(R0?.conf || {}).filter(([, v]) => typeof v === "number").map(([k]) => k);
    const allQ = allDatatypes(brun), firstQ = allQ[0]?.[1][0]?.[0] ?? null;
    const modeSel = select([["x", `x axis (${axisLabel(s.xaxis)})`], ["value", "number / variable"], ["data", "quantity"], ["conf", "config number"], ["time", "slider's time"]], x.mode,
      v => setB(p, v === "data" ? { mode: v, q: x.q ?? (R0?.sources[p] ? p : firstQ), run: x.run } : v === "conf" ? { mode: v, key: x.key ?? (confNums.includes(p) ? p : confNums[0] ?? p), run: x.run }
        : v === "value" ? { mode: v, value: x.value ?? null } : { mode: v }), { title: "what fills it" });
    // v8.10: a fit variable (one value per dataset) gets the same dataset menu
    const fitVar = x.mode === "value" && varOf(x.value)?.type === "fit";
    const dsSel = x.mode === "data" || x.mode === "conf" || fitVar
      ? runSelect(brun, v => setB(p, { ...x, run: v === line.run ? undefined : v }), { title: fitVar ? "the dataset whose value of the fit variable it takes" : "the dataset it comes from", class: "an-ds" }) : null;
    const ctl = x.mode === "value" ? numRef(x.value ?? null, v => setB(p, { mode: "value", value: v }), { size: 8, placeholder: "number / variable", title: `{${p}}: a number, or a variable (a list draws one curve per value)` })
      : x.mode === "data" ? [groupedSelect(allQ.length ? allQ : [["", [[x.q, x.q]]]], x.q, v => setB(p, { ...x, mode: "data", q: v })), dataNote(x.q, brun)]
      : x.mode === "conf" ? select(confNums.length ? confNums.map(k => [k, `${k} = ${R.fmt(R0.conf[k])}`]) : [[x.key ?? p, `${x.key ?? p} (not in this dataset's config)`]], x.key ?? p, v => setB(p, { ...x, mode: "conf", key: v }))
      : null;
    // v7.1: an empty value draws nothing — say so here
    const empty = x.mode === "value" && (x.value === null || x.value === undefined || x.value === "");
    return el("div", { class: "pop-row" }, el("span", { class: "lab", title: store.anParams?.[line.an]?.[p] || "" }, `{${p}}`), modeSel, dsSel, ctl,
      empty ? el("span", { class: "warn", title: "nothing is drawn until it has a value" }, `⚠ needs a value${p === "r_max" || p === "rmax" ? " (which field line)" : ""}`) : null,
      own ? el("button", { class: "tog", title: "back to the automatic choice (from the parameter's name)", onclick: () => resetB(p) }, "↺") : el("span", { class: "dim", title: "chosen from the parameter's name" }, "auto"));
  };
  return def.params.map(prow);
}
function editAnalytic(panel, line, lines, push, box, api, defaultColor) {
  const draw = () => {
    const s = eff(panel), def = anDef(line), b = anBindings(line, s.xaxis);
    const lab = el("input", { type: "text", size: 30, value: line.label ?? "", placeholder: def.label });
    lab.addEventListener("input", () => { line.label = lab.value === "" ? null : lab.value; push(); });
    lab.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === "Escape") closePopover(); });
    const defs = Object.values(store.analytics || {}), sub = expansions(line, s.xaxis)[0];
    box.replaceChildren(
      el("div", { class: "pop-title" }, "analytic function"),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "function"),
        select([...defs.map(a => [a.name, `${a.label} (${a.name})`]), ...(def.missing || !defs.length ? [[line.an, `${line.an} (kept in this line)`]] : [])], line.an, v => {
          const a = store.analytics[v]; if (!a) return;
          Object.assign(line, { an: v, fn: a.formula, anLabel: a.label, anKind: a.kind }); push(true); draw();
        })),
      el("div", { class: "pop-row an-formula" }, `${def.name} = ${def.formula}`),
      (() => {                                            // v7.1: why nothing is drawn, at the top
        const need = def.params.filter(p => b[p].mode === "value" && (b[p].value === null || b[p].value === undefined || b[p].value === ""));
        return need.length ? el("div", { class: "warn" }, `Nothing is drawn yet: give ${need.map(p => `{${p}}`).join(", ")} a value (a number, or a variable from var ▾; a list draws one curve per value).`) : null;
      })(),
      def.missing ? el("div", { class: "warn" }, `"${line.an}" is not in this desktop's analytic functions: the line uses the formula it kept`) : null,
      def.error ? el("div", { class: "warn" }, def.error) : null,
      ...analyticParamRows(line, s, push, draw),                     // each quantity / config parameter names its dataset
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "label"), lab),
      sub ? el("label", { class: "chk", title: "on: each value has the colour set for it in the sidebar; off: shades of this line's own colour" },
          el("input", { type: "checkbox", checked: line.listColors !== false, onchange: e => { line.listColors = e.target.checked ? undefined : false; push(); draw(); } }),
          `colours from the list "${String(sub.ref).slice(1)}" (one curve per value)`) : null,
      !sub || line.listColors === false ? colorPicker(line.color || defaultColor, col => { line.color = col; push(); }, api.usedColors()) : null,
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "scale"),
        scaleControls(line.scale, v => { if (v === undefined) delete line.scale; else line.scale = v; push(); draw(); }, line.run || runNames()[0], s.xaxis, true)),
      el("div", { class: "pop-row" }, "style",
        el("select", { onchange: e => { line.dash = e.target.value; push(); } }, Object.keys(DASHES).map(k => el("option", { value: k, selected: k === (line.dash || "solid") }, k))),
        "width", numRef(line.width ?? 1.6, w => { if (isRef(w) || w > 0) { line.width = w; push(); } }, { size: 3 }),
        el("label", { class: "chk" }, el("input", { type: "checkbox", checked: line.visible !== false, onchange: e => { line.visible = e.target.checked; push(); } }), "shown")),
      el("div", { class: "pop-row pop-sep" },
        el("button", { onclick: () => { lines.push({ ...JSON.parse(JSON.stringify(line)), id: S.nextId++, color: null, label: null }); closePopover(); push(true); } }, "duplicate"),
        el("button", { onclick: () => { lines.splice(lines.indexOf(line), 1); closePopover(); push(true); } }, "remove line"),
        el("button", { title: "make a variable from this line (max, min, x at max, value now …)", onclick: () => { closePopover(); newMeasuredVar({ panel: panel.id, line: line.id }); } }, "measure → variable"),
        el("button", { onclick: closePopover }, "done")),
      el("div", { class: "pop-hint" }, "Each {parameter}: the x axis, a number or variable (a list draws one curve per value; several lists: every combination, colours by the first), " +
        "a quantity of the dataset (read along the x axis at the slider's time; its other dims, e.g. r_max, from the parameter of that name), a config number, or the slider's time. " +
        "Edit the formula in the header's “analytic functions” box; every line using it follows."));
    keepOnScreen(box);
  };
  draw();
}

// ---- datasets of a 1D panel (v5) -------------------------------------------------------------------------------
const colorOf = (l, lines) => l.color || R.SERIES_COLORS[Math.max(0, lines.indexOf(l)) % 10];
/** Lines that belong to a dataset: recorded lines and analytic lines (v7), not plain y = f(x) lines. */
// v8.9 (human 2026-10-15: "once I can pick each variable I don't need it to be correlated with a dataset"): analytic
// lines are not under a dataset (each quantity / config parameter names its own); only recorded lines are
const hasRun = l => !isFn(l);
/** Header chips: one per dataset of the panel's lines (click: swap it / remove its lines), "+ line", "+ dataset". */
export function datasetChips(panel, api) {
  const lines = (eff(panel).lines || []).filter(hasRun), vals = [...new Set(lines.map(l => l.run))];
  const chips = vals.map(rv => {
    const first = lines.find(l => l.run === rv);
    return el("button", { class: "dchip" + (isRef(rv) ? " bound" : ""), title: `the lines of ${runLabel(rv)}: click to swap their dataset or remove them`,
      onclick: e => openDatasetChip(panel, rv, e.clientX, e.clientY, api) }, el("span", { class: "dot", style: `background:${colorOf(first, lines)}` }), runLabel(rv));
  });
  return [...chips,
    el("button", { class: "addline", title: "add a line: pick a dataset and a quantity that fits this panel's axes", onclick: e => openAddLine(panel, e.clientX, e.clientY, api) }, "+ line"),
    vals.length ? el("button", { class: "addline", title: "add this panel's lines again for another dataset", onclick: e => openAddDataset(panel, e.clientX, e.clientY, api) }, "+ dataset") : null];
}
function openDatasetChip(panel, rv, x, y, api) {
  const c = ctxPanel(panel), lines = c.get("lines") || [], mine = lines.filter(l => l.run === rv && hasRun(l));
  popover(x, y, [
    el("div", { class: "pop-title" }, `${mine.length} line${mine.length > 1 ? "s" : ""} of ${runLabel(rv)}`),
    el("div", { class: "pop-row" }, el("span", { class: "lab" }, "dataset"), runSelect(rv, v => { for (const l of mine) l.run = v; c.set("lines", lines); closePopover(); api.changed(panel, true); })),
    isRef(rv) ? el("div", { class: "pop-hint" }, `These lines follow variable ${rv.slice(1)}: change it in the sidebar to change every plot that uses it. Picking here changes only these lines.`) : null,
    el("div", { class: "pop-row pop-sep" },
      el("button", { onclick: () => { c.set("lines", lines.filter(l => l.run !== rv || !hasRun(l))); closePopover(); api.changed(panel, true); } }, "remove these lines"),
      el("button", { onclick: closePopover }, "done")),
  ]);
}
/** Copy the lines of one dataset for another: one new colour (same line styles), or same colours + a new style. */
function openAddDataset(panel, x, y, api) {
  const c = ctxPanel(panel), lines = c.get("lines") || [], vals = [...new Set(lines.filter(hasRun).map(l => l.run))];
  const runs = runNames(), shown = new Set(vals.map(runOf));
  const d = { from: vals[0], to: runs.find(r => !shown.has(r)) || runs[0], style: null };
  const box = popover(x, y, []);
  const addFor = (src, to, style) => {
    const usedCols = new Set(lines.map(l => colorOf(l, lines))), col = R.SERIES_COLORS.find(k => !usedCols.has(k)) || R.SERIES_COLORS[lines.length % 10];
    const order = Object.keys(DASHES), had = [...new Set(src.map(l => l.dash || "solid"))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const free = order.filter(k => !had.includes(k)), next = k => free[had.indexOf(k) % Math.max(1, free.length)] || "dashed";
    for (const l of src) {
      const n = { ...JSON.parse(JSON.stringify(l)), id: newId(), run: to, label: null };
      if (style === "colour") n.color = col; else { n.color = colorOf(l, lines); n.dash = next(l.dash || "solid"); }
      lines.push(n);
    }
    c.set("lines", lines); api.changed(panel, true);
  };
  const draw = () => {
    const src = lines.filter(l => l.run === d.from && hasRun(l)), auto = new Set(src.map(l => colorOf(l, lines))).size <= 1 ? "colour" : "dash";
    box.replaceChildren(
      el("div", { class: "pop-title" }, "add these lines for another dataset"),
      vals.length > 1 ? el("div", { class: "pop-row" }, el("span", { class: "lab" }, "copy"), select(vals.map(v => [v, `the lines of ${runLabel(v)}`]), d.from, v => { d.from = v; draw(); })) : null,
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "for"), runSelect(d.to, v => { d.to = v; draw(); })),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "style"),
        select([["colour", "one new colour, same line styles"], ["dash", "same colours, a new line style"]], d.style || auto, v => { d.style = v; })),
      el("div", { class: "pop-row" },
        el("button", { class: "on", onclick: () => { addFor(src, d.to, d.style || auto); closePopover(); } }, `add ${src.length} line${src.length > 1 ? "s" : ""}`),
        el("button", { onclick: closePopover }, "cancel")),
      el("div", { class: "pop-hint" }, "Same quantities and values (r_max …), new dataset. Pick a dataset variable to switch the new lines together later."));
    keepOnScreen(box);
  };
  draw();
}
