// settings.js — the settings box of a panel. v8.4 (human 2026-10-15): one line per axis, colour on two lines, tools as
// summaries, few words — the help is in hover boxes. In a linked panel each row ends with its sharing tag (v8.3).
import * as R from "./render.js";
import { sectionRank, store, srcOf, fitAxis, axisCatalog, axisLabel, axisInfo, kindsFor, datatypes, dimCoord, isSpherical, newTool, setAxes2D, runOf, runLabel, isRef, numOf, pickIndex, listOf, isFn, setToolShared, isAn, anDef } from "./model.js";
import { axesFor } from "./panel2d.js";
import { el, select, num, text, check, toggle, colorPicker, popover, closePopover, editText } from "./ui.js";
import { openAddLine, openEditLine, groupedSelect, scaleControls } from "./lines.js";
import { expansions, legendSpot, LEGEND_SPOTS } from "./panel1d.js";
import { runSelect, numRef, varBind, newMeasuredVar, fontSize, newFitVar } from "./vars.js";

const copy = o => JSON.parse(JSON.stringify(o));

/** A settings row. In a linked panel: 🔗 = `keys` shared with the group (click: make them this panel's own). */
function row(ctx, keys, label, ...controls) {
  const inG = keys.length > 0 && ctx.inGroup();
  // v5.13 fix (human 2026-10-06: "the setting says own and I change it it changes other linked things"): a row whose
  // settings were partly shared (1D y window: y range shared, y zoom own) said "own" while editing it still changed
  // the linked panels. Now it says "🔗 part" and one click makes the whole row own. Settings never set (neither
  // shared nor own) don't count.
  // v7.2: a setting can also be shared per figure column / row (ctx.scope: "col" | "row"): "🔗 col" / "🔗 row"
  const sharedK = k => ctx.linked(k) || !!ctx.scope(k);
  const known = inG ? keys.filter(k => sharedK(k) || ctx.own(k)) : [], shared = known.filter(sharedK);
  const all = shared.length > 0 && shared.length === known.length, linked = shared.length > 0;
  // the row's main setting (its first) says per column / per row (a row can hold keys of two families, e.g. |value|)
  const sc = all && shared.length ? ctx.scope(shared[0]) : null;
  const who = sc === "col" ? "the plots in this figure column" : sc === "row" ? "the plots in this figure row" : "the linked panels";
  // v8 (human 2026-10-14): a shared row is tinted. v8.3 (human 2026-10-15: "the right hand side of each setting row to
  // have a more clear visual of Own, ROW, Col, ALL"): a tag at the row's right end says how it is shared; click it to
  // change this plot (shared / own) or, in a figure, how every plot shares this family of settings.
  const st = !linked ? "own" : !all ? "part" : sc || "all";
  const tag = inG ? scopeTag(ctx, st, `${SCOPE_TIP[st]}${st === "part" ? ` (${shared.join(", ")} shared)` : ""} — click to change`,
    (mode) => { keys.forEach(k => { if (sharedK(k) !== (mode === "shared")) ctx.toggleLink(k); }); ctx.done(); }, keys) : null;
  return el("div", { class: "row" + (inG ? (linked ? " linked" : " own") : ""), title: inG ? `${SCOPE_TIP[st].replace(/^./, c => c.toUpperCase())}` : null },
    label ? el("span", { class: "lab" + (label instanceof Node ? " short" : "") }, label) : null, ...controls, tag);
}
const SCOPE_TIP = { all: "shared by every linked plot", col: "shared by the plots in this figure column", row: "shared by the plots in this figure row",
  own: "this plot's own", part: "partly shared" };
/** The tag at a row's right end (ALL / COL / ROW / OWN / PART) and its menu. setThis("shared" | "own") changes this plot;
 *  in a figure the menu also sets, for every plot, each family of settings the row holds (the Sharing table's lines). */
function scopeTag(ctx, st, title, setThis, keys) {
  const fams = ctx.familyOf ? [...new Set(keys.map(k => ctx.familyOf(k)).filter(Boolean))] : [];
  const open = e => {
    const fig = fams.length && ctx.isFigure && ctx.isFigure();
    const choice = (label, on, fn, tip) => el("button", { class: "menuitem" + (on ? " on" : ""), title: tip, onclick: () => { closePopover(); fn(); } }, (on ? "● " : "○ ") + label);
    popover(e.clientX, e.clientY, [
      el("div", { class: "pop-title" }, "sharing"),
      el("div", { class: "menu" },
        el("div", { class: "dim" }, "this plot"),
        choice(fig ? "as the figure says" : "shared", st !== "own" && st !== "part", () => setThis("shared"), "edits change the plots it is shared with"),
        choice("its own", st === "own", () => setThis("own"), "edits change only this plot"),
        fig ? fams.map(f => {
          const fm = ctx.familyMode(f);
          return [el("hr"), el("div", { class: "dim" }, `every plot · ${ctx.familyLabel(f)}`),
            ...[["all", "all share it"], ["col", "per column"], ["row", "per row"], ["own", "each its own"]].map(([m, lab]) => choice(lab, fm === m, () => ctx.figureScope(f, m)))];
        }) : null)]);
  };
  return el("button", { class: `scopetag s-${st}`, title, onclick: open }, st.toUpperCase());
}
/** Collapsible section; open/closed is remembered per section title (human 2026-10-01). */
export function section(title, ...rows) {
  const key = "aptvis.sec." + title, closed = localStorage.getItem(key) === "closed";
  const d = el("details", { class: "sec", open: !closed }, el("summary", { class: "sec-title" }, title), ...rows);
  d.addEventListener("toggle", () => { if (!d.dataset.filtering) localStorage.setItem(key, d.open ? "open" : "closed"); });
  return d;
}

/** Slider over a coordinate's values; calls onPick(value). */
function coordSlider(values, value, onPick, label) {
  const i0 = value === undefined || value === null ? Math.floor(values.length / 2) : Math.max(0, values.reduce((b, v, i) => (Math.abs(v - value) < Math.abs(values[b] - value) ? i : b), 0));
  const lab = el("span", { class: "val" }, `${label} = ${R.fmt(values[i0])}`);
  return [el("input", { type: "range", min: 0, max: values.length - 1, value: i0,
    oninput: e => { lab.textContent = `${label} = ${R.fmt(values[Number(e.target.value)])}`; },
    onchange: e => onPick(values[Number(e.target.value)]) }), lab];
}

// ---- small pieces of a settings line (v8.4, human 2026-10-15: one line per axis, few words, help in hover boxes) ----
const show = x => (x === undefined || x === null || !isFinite(x) ? "" : Number(R.fmt(x)));
/** ± (v5.12): symmetric about 0 — one typed value sets both ends; automatic ranges and zooms stay centred. */
function symTog(ctx, symKey, likeKey) {
  return toggle("±", !!ctx.get(symKey), v => { ctx.setWith(symKey, v || null, likeKey); ctx.done(); }, { title: "symmetric about 0: one value sets both ends (40 → −40…40)" });
}
/** Both ends of a symmetric pair from one typed value: [-|x|, |x|], or a variable in both (drawn as -|a| … |a|). */
const symPair = x => (isRef(x) ? [x, x] : [-Math.abs(x), Math.abs(x)]);
const dash = () => el("span", { class: "dash" }, "–");
const resetBtn = (title, fn) => el("button", { class: "tog", title, onclick: fn }, "↺");
/** ✎: edit one of the plot's labels (x / y / colour bar) in place; the hover box says what it is now. */
function labelBtn(ctx, k, what) {
  const cur = (ctx.get("labels") || {})[k];
  return el("button", { class: "tog" + (cur != null ? " on" : ""), title: `${what} label: ${cur ?? "automatic"}\n{name} = a variable's value · $…$ = LaTeX`,
    onclick: e => editText(e.clientX, e.clientY, { what: `${what} label`, value: cur, auto: ctx.lastAuto?.()?.[k] ?? "",
      extra: [k === "cbar" ? fontSize(ctx, "cbar") : fontSize(ctx, "label"), el("span", { class: "dim" }, k === "cbar" ? "" : "(x and y together)")],
      onSet: v => { ctx.set("labels", { ...(ctx.get("labels") || {}), [k]: v }); ctx.done(); } }) }, "✎");
}
/** From / to boxes of a view (2D "view" = x0 x1 y0 y1, 1D "view" = x0 x1) and its ±. Empty boxes show the view drawn
 *  now (grey); typing one end keeps the rest as drawn. allKeys = every key of the view. */
function rangeBoxes(ctx, key, k0, k1, symKey, allKeys) {
  const view = ctx.get(key), drawn = ctx.lastView ? ctx.lastView() : null;
  const set = (k, x) => {
    if (x === null) return;
    const base = { ...(drawn || {}), ...(view || {}) };
    for (const kk of allKeys) if (base[kk] === undefined) return;     // nothing drawn yet
    if (ctx.get(symKey)) [base[k0], base[k1]] = symPair(x); else base[k] = x;
    ctx.set(key, Object.fromEntries(allKeys.map(kk => [kk, base[kk]])));
    ctx.done();
  };
  const box = (k, tip) => numRef(view ? (isRef(view[k]) ? view[k] : show(view[k])) : null, x => set(k, x), { size: 5, placeholder: show(drawn?.[k]), title: tip });
  return [box(k0, "from"), dash(), box(k1, "to"), symTog(ctx, symKey, key)];
}

// ---- tools (both panel types): one summary line each; click it to edit (v8.4) ----------------------------------
const fmtV = v => (isRef(v) ? v.slice(1) : v === null || v === undefined ? "?" : R.fmt(v));
function toolSummary(ctx, t) {
  if (t.type === "now") return "now line";
  if (t.type === "line") return `${t.orient === "h" ? "horizontal" : "vertical"} line ` + (t.mode === "time" ? `at t${t.offset ? ` + ${fmtV(t.offset)}` : ""}` : `at ${fmtV(t.value)}`) + (t.label ? ` “${t.label}”` : "");
  if (t.type === "mean") return `mean${t.along ? ` along ${t.along}` : ""} of ${t.line == null ? "every line" : "one line"}`;
  if (t.type === "fit") return `${{ poly: `degree-${fmtV(t.degree ?? 2)} polynomial`, power: "power-law", exp: "exponential" }[t.model || "poly"]} fit`;
  if (t.type === "contour") return `contours of ${srcOf(ctx.get("run"), t.q)?.label ?? t.q}`;
  return t.type;
}
/** The full controls of one tool (its editor pop-up). upd(key, value) applies a change. */
function toolControls(ctx, t, upd) {
  const p = ctx.panel;
  if (t.type === "now") return [el("div", { class: "dim" }, "at the slider's time")];
  if (t.type === "line") return [el("div", { class: "pop-row" },
      select([["v", "vertical"], ["h", "horizontal"]], t.orient, v => upd("orient", v)),
      select([["fixed", "at"], ["time", "follows time"]], t.mode, v => upd("mode", v), { title: "at a value or variable, or following the slider's time" }),
      t.mode === "fixed" ? numRef(t.value, v => upd("value", v ?? 0), { size: 6, title: "position (a list variable: one line per value)" }) : numRef(t.offset, v => upd("offset", v ?? 0), { size: 5, title: "offset from the slider's time" }),
      t.mode === "fixed" && isRef(t.value) && listOf(t.value).length > 1
        ? toggle("list colours", t.listColors !== false, v => upd("listColors", v ? undefined : false), { title: "each line in its value's colour (sidebar)" }) : null),
    el("div", { class: "pop-row" }, text(t.label ?? "", v => upd("label", v || null), { size: 18, placeholder: "label", title: "drawn beside the line; {v} = its value" }))];
  if (t.type === "mean" || t.type === "fit") {
    const lines = ctx.get("lines") || [], name = l => l.label || (isAn(l) ? `${anDef(l).label} · ${runLabel(l.run)}` : isFn(l) ? `y = ${l.fn}` : `${srcOf(l.run, l.q)?.label ?? l.q} · ${runLabel(l.run)}`);
    const xaxis = ctx.get("xaxis"), dims = new Map();
    for (const l of lines) {
      if (isFn(l) || (t.line != null && l.id !== t.line)) continue;
      const src = srcOf(l.run, l.q), f = src && fitAxis(src, xaxis);
      if (f) for (const d of src.dims) if (d !== f.dim && !dims.has(d)) dims.set(d, d === "time" ? "time" : dimCoord(src, d).label || d);
    }
    const along = t.type === "mean" && t.along ? t.along : null;
    const fromTo = [numRef(t.from ?? null, v => upd("from", v), { size: 4, placeholder: "from", title: "from (empty = start)" }), dash(),
      numRef(t.to ?? null, v => upd("to", v), { size: 4, placeholder: "to", title: "to (empty = end)" })];
    return [
      el("div", { class: "pop-row" }, "of", select([["", "every line"], ...lines.map(l => [String(l.id), name(l)])], t.line == null ? "" : String(t.line), v => upd("line", v === "" ? null : Number(v)))),
      t.type === "mean" ? el("div", { class: "pop-row" }, "along", select([["", `x (${axisInfo(xaxis).label})`], ...[...dims].map(([d, lab]) => [d, lab])], t.along ?? "", v => upd("along", v || null),
        { title: "x: a line at each curve's mean · another axis: each curve averaged over it" })) : null,
      t.type === "fit" ? el("div", { class: "pop-row" }, select([["poly", "polynomial"], ["power", "power law A x^p"], ["exp", "exponential A e^(kx)"]], t.model || "poly", v => upd("model", v)),
        t.model === "poly" || !t.model ? numRef(t.degree ?? 2, v => upd("degree", v ?? 2), { size: 2, title: "degree (0–8)" }) : null,
        // v8.10 (human 2026-10-16: "tau is useful but … for general exponential fit maybe just k, so I guess can choose k or tau")
        t.model === "exp" ? select([["k", "label: e^(kt)"], ["tau", "label: e^(−t/τ)"]], t.expShow || "k", v => upd("expShow", v), { title: "the formula label: the rate k, or the decay time τ = −1/k" }) : null) : null,
      el("div", { class: "pop-row" }, "over", along ? fromTo : [select([["range", "whole curve"], ["shown", "shown part"]], t.over || "range", v => upd("over", v)), t.over === "shown" ? null : fromTo]),
      el("div", { class: "pop-row" }, toggle("curve colours", t.curveColors !== false, v => upd("curveColors", v), { title: "each curve's own colour (off: the colour below)" }),
        t.type === "mean" ? text(t.label ?? "", v => upd("label", v || null), { size: 12, placeholder: "label", title: "{v} = the mean" })
          : toggle("formula", t.show !== false, v => upd("show", v), { title: "show the fitted formula and R²" }),
        t.type === "mean" ? el("button", { title: "a measured variable with these means (one per curve)",
          onclick: () => { closePopover(); newMeasuredVar({ panel: p.id, line: t.line ?? lines.find(l => !isFn(l))?.id, op: "mean", along: t.along, over: t.over, from: t.from, to: t.to }); } }, "→ variable")
        : el("button", { title: "a fit variable: k, τ, A or R² (a coefficient for a polynomial) of this fit, one value per dataset — other plots and analytic functions can use it",
          onclick: () => { closePopover(); newFitVar({ panel: p.id, tool: t.id, line: t.line ?? lines.find(l => !isFn(l))?.id }); } }, "→ variable"))];
  }
  if (t.type === "contour") {
    const srcs = Object.values(store.runs[runOf(ctx.get("run"))]?.sources || {}).filter(s => s.spaceDims.length === 2).map(s => s.name);
    return [el("div", { class: "pop-row" }, "of", select(srcs, t.q, v => upd("q", v))),
      el("div", { class: "pop-row" }, select([["rmax", "at r_max footpoints"], ["values", "at values"]], t.levelMode, v => upd("levelMode", v), { title: "field lines through these r_max, or levels of the quantity" }),
        text(t.levels, v => upd("levels", v), { size: 12, title: "comma-separated; variables allowed (2, 4, rmax)" }))];
  }
  return [];
}
function toolEditor(ctx, e, ev) {
  const t = e.t;
  let box = null;
  const upd = (key, v) => { t[key] = v; ctx.set(e.key, e.list); ctx.done(); setTimeout(fill); };
  const body = () => [el("div", { class: "pop-title" }, toolSummary(ctx, t)), ...toolControls(ctx, t, upd),
    el("div", { class: "pop-row pop-sep" }, select(Object.keys(R.DASHES), t.dash || "solid", v => upd("dash", v), { title: "line style" }),
      numRef(t.width ?? 1, v => { if (isRef(v) || v > 0) upd("width", v); }, { size: 3, title: "line width (px)" })),
    colorPicker(t.color, c => upd("color", c), ctx.usedColors ? ctx.usedColors() : []),
    el("div", { class: "pop-row" }, el("button", { onclick: closePopover }, "done"))];
  const fill = () => { if (box?.isConnected) box.replaceChildren(...body()); };
  box = popover(ev.clientX, ev.clientY, body());
}
function toolsSection(ctx, type) {
  const tools = ctx.get("tools") || [];
  const edit = fn => { fn(tools); ctx.set("tools", tools); ctx.done(); };
  // v5.15: in a linked panel each tool is shared (the group's list, minus those this panel made its own) or its own
  const p = ctx.panel, inG = ctx.inGroup(), sharedList = inG && ctx.linked("tools");
  const hide = new Set(p?.settings.hideShared || []), ownTools = p?.settings.ownTools || [];
  const entries = [...tools.filter(t => !(sharedList && hide.has(t.id))).map(t => ({ t, list: tools, key: "tools", shared: sharedList })),
    ...ownTools.map(t => ({ t, list: ownTools, key: "ownTools", shared: false }))];
  const rows = entries.map(e => {
    const t = e.t, upd = (key, v) => { t[key] = v; ctx.set(e.key, e.list); ctx.done(); };
    return el("div", { class: "row tool" + (inG ? (e.shared ? " linked" : " own") : "") },
      check("", t.visible, v => upd("visible", v), { title: "show" }),
      el("span", { class: "swatch", style: `background:${t.color}` }),
      el("button", { class: "linkish", title: "click to edit", onclick: ev => toolEditor(ctx, e, ev) }, toolSummary(ctx, t)),
      el("button", { class: "tog", title: e.shared ? "remove (from every plot that shares it)" : "remove", onclick: () => { e.list.splice(e.list.indexOf(t), 1); ctx.set(e.key, e.list); ctx.done(); } }, "×"),
      inG ? scopeTag(ctx, e.shared ? ctx.scope("tools") || "all" : "own", e.shared ? "shared with the linked plots" : "this plot's own",
        mode => { if ((mode === "shared") !== e.shared) { setToolShared(p, t, mode === "shared"); ctx.done(); } }, ["tools"]) : null);
  });
  // the now line only where an axis is time (1D: a time x axis; 2D: a time axis on the map)
  const timeAxis = type === "1d" ? ctx.get("xaxis") === "time" : ctx.get("xdim") === "time" || ctx.get("ydim") === "time";
  const add = [["", "+ tool…"], ...(timeAxis ? [["now", "now line"]] : []), ["v", "vertical line"], ["h", "horizontal line"]];
  if (type === "2d") add.push(["contour", "contours / field lines"]);
  else add.push(["mean", "mean of each curve"], ["fit", "fit"]);
  rows.push(el("div", { class: "row" }, select(add, "", v => {
    if (!v) return;
    // in a linked panel a mean or a fit starts as this panel's own (it reads this panel's lines); the others are shared
    if (inG && (v === "mean" || v === "fit")) { ctx.set("ownTools", [...ownTools, newTool(v)]); ctx.done(); return; }
    edit(ts => ts.push(v === "v" || v === "h" ? newTool("line", { orient: v }) : newTool(v)));
  }, { title: inG ? "new tools are shared (a mean or fit starts as this plot's own)" : "add a tool" })));
  return section("Tools", ...rows);
}

/** Aspect (and, 2D, where the colour bar goes): rarely changed, so under More (v8.4). */
function layoutSection(ctx, type) {
  const a = ctx.get("aspect");
  return section("Layout",
    row(ctx, ["aspect", "lockAspect"], "aspect", numRef(isRef(a) ? a : Number((a || (type === "2d" ? 0.8 : 0.6)).toFixed(3)), v => { ctx.set("aspect", v ?? (type === "2d" ? 0.8 : 0.6)); ctx.done(); },
      { size: 4, title: "height / width (or drag the panel's corner)" }),
      toggle("🔒", ctx.get("lockAspect"), v => { ctx.set("lockAspect", v); ctx.done(); }, { title: "lock the shape: resizing scales the plot" })),
    type === "2d" ? row(ctx, ["cbarPos"], "colour bar", select([["auto", "auto"], ["right", "right"], ["top", "top"]], ctx.get("cbarPos") ?? "auto", v => { ctx.set("cbarPos", v); ctx.done(); },
      { title: "auto: on top when plots sit side by side" })) : null,
    // v8.9.6: this plot's text sizes (empty = the desktop's; or click the text itself)
    row(ctx, ["fonts"], "text", fontSize(ctx, "title", undefined, "title"), fontSize(ctx, "label", undefined, "labels"), fontSize(ctx, "tick", undefined, "numbers"),
      ...(type === "2d" ? [fontSize(ctx, "cbar", undefined, "bar"), fontSize(ctx, "cbarTick", undefined, "bar nos")] : [fontSize(ctx, "legend", undefined, "legend")])));
}

// ---- 2D ------------------------------------------------------------------------------------------------------
/** Switch a 2D panel/subpanel to quantity v (new axes if the dims differ; colours re-decided). */
export function changeQuantity2D(ctx, v) {
  const run = ctx.get("run"), old = srcOf(run, ctx.get("q")), nw = srcOf(run, v);
  const shared = k => !!(ctx.linked && ctx.linked(k));
  ctx.set("q", v);
  for (const k of ["cmap", "symmetric"]) if (!shared(k)) ctx.set(k, null);      // shared colours stay shared
  if (nw && (!old || JSON.stringify(old.dims) !== JSON.stringify(nw.dims))) {
    // different dims: this panel needs its own axes; the linked panels keep theirs
    const s = { tools: copy(ctx.get("tools") || []) }; setAxes2D(s, nw);
    for (const k of ["xdim", "ydim", "logx", "logy", "view", "tools", "picks"]) {
      if (shared(k)) ctx.toggleLink(k);
      ctx.set(k, k === "picks" ? {} : s[k]);
    }
  }
}
/** Readable quantity names grouped by section, for 2D maps (any source with ≥ 2 dims incl. time). */
export const quantityGroups2D = run => {
  const groups = new Map();
  for (const s of Object.values(store.runs[runOf(run)]?.sources || {})) {
    if (s.dims.length < 2) continue;
    const sec = s.section || "other";
    if (!groups.has(sec)) groups.set(sec, []);
    groups.get(sec).push([s.name, (s.isExpr ? "ƒ " : "") + s.label]);
  }
  return [...groups].sort((a, b) => sectionRank(a[0]) - sectionRank(b[0]));
};

/** Set the 2D x or y axis to dim d (new view, logs and tools to match). */
function setAxis2D(ctx, src, xd, yd, which, d) {
  const s = { tools: copy(ctx.get("tools") || []) };
  setAxes2D(s, src, which === "x" ? d : xd, which === "y" ? d : yd);
  for (const k of ["xdim", "ydim", "logx", "logy", "view"]) ctx.set(k, s[k]);
  ctx.set("tools", s.tools); ctx.done();
}
/** One line per axis of a map: axis · from – to · ± · log · ✎ label · ↺ (v8.4). */
function axisLine2D(ctx, src, xd, yd, merid, which) {
  const X = which === "x", lk = X ? "logx" : "logy", sk = X ? "xsym" : "ysym";
  return row(ctx, [X ? "xdim" : "ydim", "view", sk, lk, "labels"], el("b", {}, which),
    merid ? el("span", { class: "val axsel", title: "the meridional plane" }, X ? "r sinθ" : "r cosθ")
      : select(src.dims, X ? xd : yd, v => setAxis2D(ctx, src, xd, yd, which, v), { class: "axsel", title: `${which} axis` }),
    ...rangeBoxes(ctx, "view", X ? "x0" : "y0", X ? "x1" : "y1", sk, ["x0", "x1", "y0", "y1"]),
    merid ? null : toggle("log", ctx.get(lk), v => { ctx.set(lk, v); ctx.set("view", null); ctx.done(); }, { title: "log scale" }),
    labelBtn(ctx, X ? "xlabel" : "ylabel", which),
    resetBtn("the whole domain (both axes; a double-click on the plot too)", () => { ctx.set("view", null); ctx.done(); }));
}
/** The colour of a map on two lines: map ⇄ scale ✎ / limits ± |v| (v8.4). */
function colourLines2D(ctx) {
  const norm = ctx.get("norm"), limits = ctx.get("limits"), manual = limits === "manual";
  // v6.3: ± with manual limits — one typed value sets both ends (40 → −40 to 40)
  const setV = (k, v) => { if (v === null) return; if (ctx.get("vsym")) { const [a, b] = symPair(v); ctx.set("vmin", a); ctx.set("vmax", b); } else ctx.set(k, v); ctx.done(); };
  return [
    row(ctx, ["cmap", "reverse", "norm", "linthresh", "decades", "labels"], "map",
      select(R.CMAPS, ctx.get("cmap") ?? "viridis", v => { ctx.set("cmap", v); ctx.done(); }, { title: "colour map" }),
      toggle("⇄", ctx.get("reverse"), v => { ctx.set("reverse", v); ctx.done(); }, { title: "reverse the colour map" }),
      select([["lin", "linear"], ["log", "log"], ["symlog", "symlog"]], norm, v => { ctx.set("norm", v); ctx.done(); }, { title: "colour scale" }),
      norm === "symlog" ? numRef(ctx.get("linthresh"), v => { ctx.set("linthresh", v); ctx.done(); }, { size: 4, placeholder: "auto", title: "linear range around 0" }) : null,
      norm === "log" ? numRef(ctx.get("decades"), v => { ctx.set("decades", v ?? 4); ctx.done(); }, { size: 2, title: "decades shown" }) : null,
      labelBtn(ctx, "cbar", "colour bar")),
    row(ctx, ["limits", "vmin", "vmax", "vsym", "symmetric", "abs"], "limits",
      select([["frame", "auto: frame"], ["view", "auto: visible"], ["all", "auto: all times"], ["manual", "manual"]], limits, v => { ctx.set("limits", v); ctx.done(); },
        { title: "automatic from this frame / the visible area / all times, or typed (linked plots with the same colours share one range)" }),
      manual ? [numRef(ctx.get("vmin"), v => setV("vmin", v), { size: 5, title: "min" }), dash(), numRef(ctx.get("vmax"), v => setV("vmax", v), { size: 5, title: "max" })] : null,
      manual ? toggle("±", !!ctx.get("vsym"), v => { ctx.setWith("vsym", v || null, "vmax"); ctx.done(); }, { title: "symmetric about 0: one value sets both ends" })
        : norm !== "log" ? toggle("±", !!ctx.get("symmetric"), v => { ctx.set("symmetric", v); ctx.done(); }, { title: "symmetric about 0" }) : null,
      toggle("|v|", ctx.get("abs"), v => { ctx.set("abs", v); ctx.done(); }, { title: "absolute value" })),
  ];
}
export function settings2DBox(ctx) {
  const run = ctx.get("run"), q = ctx.get("q"), src = srcOf(run, q);
  const out = [];
  out.push(section("Data", row(ctx, ["run", "q"], "data", runSelect(run, v => { ctx.set("run", v); ctx.done(); }, { title: "dataset (or a dataset variable)" }),
    groupedSelect(quantityGroups2D(run), q, v => { changeQuantity2D(ctx, v); ctx.done(); }, { title: "quantity" }))));
  if (!src) return out;
  const [xd, yd] = axesFor({ xdim: ctx.get("xdim"), ydim: ctx.get("ydim") }, src), sph = isSpherical(src, xd, yd), merid = sph && ctx.get("meridional");
  const axRows = [axisLine2D(ctx, src, xd, yd, merid, "x"), axisLine2D(ctx, src, xd, yd, merid, "y")];
  if (sph) axRows.push(row(ctx, ["meridional", "mirror"], "",
    toggle("meridional", ctx.get("meridional"), v => { ctx.set("meridional", v); ctx.set("view", null); ctx.done(); }, { title: "the r–θ map drawn in the meridional plane (x = r sinθ, z = r cosθ)" }),
    merid ? toggle("mirror", ctx.get("mirror"), v => { ctx.set("mirror", v); ctx.set("view", null); ctx.done(); }, { title: "both sides of the axis" }) : null,
    merid ? select([["", "r < …"], ...[3, 6, 12, 20].map(R0 => [String(R0), `r < ${R0}`])], "", v => { if (!v) return; const R0 = Number(v), m = ctx.get("mirror"); ctx.set("view", { x0: m ? -R0 : 0, x1: R0, y0: -R0, y1: R0 }); ctx.done(); },
      { title: "zoom to a radius (the shape is kept, so one direction is widened to fill the plot)" }) : null));
  for (const d of src.dims) {
    if (d === xd || d === yd) continue;
    if (d === "time") {
      const mode = ctx.get("timeMode"), ft = ctx.get("fixedTime");
      axRows.push(row(ctx, ["timeMode", "fixedTime"], el("b", {}, "t"), select([["follow", "slider"], ["fixed", "fixed"]], mode, v => { ctx.set("timeMode", v); ctx.done(); }, { title: "time: follows the slider, or fixed" }),
        mode === "fixed" ? [isRef(ft) ? el("span", { class: "val" }, `t = ${R.fmt(numOf(ft))}`) : coordSlider(src.times, ft, v => { ctx.set("fixedTime", v); ctx.done(); }, "t"),
          varBind(ft, v => { ctx.set("fixedTime", v ?? src.times[src.indexAt(numOf(ft) ?? src.times.at(-1))]); ctx.done(); })] : null));
    } else {
      // a slice: a slider, or a number variable (read in r_max if the dim has it, else its own coordinate; v5)
      const c = dimCoord(src, d), picks = ctx.get("picks") || {}, p = picks[d];
      axRows.push(row(ctx, ["picks"], el("b", {}, d),
        isRef(p) ? el("span", { class: "val" }, `${c.label} = ${R.fmt(c.values[pickIndex(src, d, p)])}`) : coordSlider(c.values, p, v => { ctx.set("picks", { ...picks, [d]: v }); ctx.done(); }, c.label),
        varBind(p, v => { ctx.set("picks", { ...picks, [d]: v ?? c.values[pickIndex(src, d, p)] }); ctx.done(); })));
    }
  }
  out.push(section("Axes", ...axRows));
  out.push(section("Colour", ...colourLines2D(ctx)));
  out.push(layoutSection(ctx, "2d"));
  out.push(toolsSection(ctx, "2d"));
  return out;
}

// ---- 1D ------------------------------------------------------------------------------------------------------
/** x: axis · from – to · ± · log · ✎ label · ↺ (v8.4) */
function xLine1D(ctx) {
  const xaxis = ctx.get("xaxis"), ykind = ctx.get("ykind");
  return row(ctx, ["xaxis", "view", "xsym", "xdrag", "logx", "labels"], el("b", {}, "x"),
    select(axisCatalog().map(a => [a, axisLabel(a)]), xaxis, v => {
      ctx.set("xaxis", v); ctx.set("view", null); ctx.set("logx", axisInfo(v).scale === "log");
      if (ykind && !kindsFor(v).some(k => k.kind === ykind)) ctx.set("ykind", null);
      const tools = ctx.get("tools") || [];
      if (v === "time" && !tools.some(t => t.type === "now")) ctx.set("tools", [...copy(tools), newTool("now")]);
      const labs = ctx.get("labels"); if (labs?.xlabel) ctx.set("labels", { ...labs, xlabel: null });   // the old axis's name
      ctx.done();
    }, { class: "axsel", title: "x axis" }),
    ...rangeBoxes(ctx, "view", "x0", "x1", "xsym", ["x0", "x1"]),
    dragTog(ctx, "x"),
    toggle("log", ctx.get("logx"), v => { ctx.set("logx", v); ctx.set("view", null); ctx.done(); }, { title: "log scale" }),
    labelBtn(ctx, "xlabel", "x"),
    resetBtn("the whole x range (a double-click on the plot too)", () => { ctx.set("view", null); ctx.done(); }));
}
/** v8.9.5 (human 2026-10-15: dragging inside a plot "should be part of the axis options … same should work for y axis
 *  (lets go default is no drag) but can choose to drag. if both are active as drag it works like the 2d map drag"):
 *  whether a drag inside the plot moves this axis — x on by default (as before), y off; both on = drag like a map. */
function dragTog(ctx, ax) {
  const on = ax === "x" ? ctx.get("xdrag") !== false : ctx.get("ydrag") === true;
  return toggle(ax === "x" ? "⇆" : "⇅", on, v => { ctx.set(`${ax}drag`, ax === "x" ? (v ? null : false) : v || null); ctx.done(); },
    { title: `drag inside the plot moves ${ax}: ${on ? "on" : "off"}${ax === "y" ? " (not with ±)" : ""}` });
}
/** y: kind · from – to (typing makes it manual) · ± · log · |y| · ✎ label · ↺ automatic (v8.4) */
function yLine1D(ctx) {
  const ykind = ctx.get("ykind"), drawn = ctx.lastView ? ctx.lastView() : null, manual = ctx.get("ylim") === "manual";
  const set = (k, x) => {
    if (x === null) return;
    let lo = manual ? ctx.get("ymin") : drawn?.y0, hi = manual ? ctx.get("ymax") : drawn?.y1;
    if (ctx.get("ysym")) [lo, hi] = symPair(x);                          // v5.12: one value sets both ends
    else if (k === "ymin") lo = x; else hi = x;
    ctx.set("ylim", "manual"); ctx.set("ymin", lo); ctx.set("ymax", hi); ctx.set("yview", null); ctx.done();
  };
  const cur = k => { const x = ctx.get(k); return isRef(x) ? x : show(x); };
  return row(ctx, ["ykind", "ylim", "ymin", "ymax", "yview", "ysym", "ydrag", "logy", "abs", "labels"], el("b", {}, "y"),
    select([["", "(any)"], ...kindsFor(ctx.get("xaxis")).map(k => [k.kind, k.kind + (k.units ? ` [${k.units}]` : "")])], ykind || "",
      v => { ctx.set("ykind", v || null); ctx.set("yview", null); ctx.done(); }, { class: "axsel", title: "y axis: the y-axis group of its lines" }),
    numRef(manual ? cur("ymin") : null, x => set("ymin", x), { size: 5, placeholder: show(drawn?.y0), title: "from" }), dash(),
    numRef(manual ? cur("ymax") : null, x => set("ymax", x), { size: 5, placeholder: show(drawn?.y1), title: "to" }), symTog(ctx, "ysym", "ymax"),
    dragTog(ctx, "y"),
    toggle("log", ctx.get("logy"), v => { ctx.set("logy", v); ctx.set("yview", null); ctx.done(); }, { title: "log scale" }),
    toggle("|y|", ctx.get("abs"), v => { ctx.set("abs", v); ctx.done(); }, { title: "absolute value" }),
    labelBtn(ctx, "ylabel", "y"),
    resetBtn("automatic: fit the lines", () => { ctx.set("ylim", "auto"); ctx.set("yview", null); ctx.done(); }));
}

/** Click-to-set (v8): the line(s) of one thing on the plot, the same as in the settings box. what = "cbar" | "x" | "y". */
export function quickBox(ctx, what) {
  // v8.9.6: and the sizes of that axis's text (this plot)
  const sizes = what === "cbar" ? el("div", { class: "row" }, el("span", { class: "dim" }, "text"), fontSize(ctx, "cbarTick", undefined, "numbers"), fontSize(ctx, "cbar", undefined, "label"))
    : el("div", { class: "row" }, el("span", { class: "dim" }, "text"), fontSize(ctx, "tick", undefined, "numbers"), fontSize(ctx, "label", undefined, "label"));
  if (ctx.panel.type === "1d") return [what === "x" ? xLine1D(ctx) : yLine1D(ctx), sizes];
  const src = srcOf(ctx.get("run"), ctx.get("q"));
  if (!src) return [el("div", { class: "dim" }, "no data for this panel")];
  if (what === "cbar") return [...colourLines2D(ctx), sizes];
  const [xd, yd] = axesFor({ xdim: ctx.get("xdim"), ydim: ctx.get("ydim") }, src), merid = isSpherical(src, xd, yd) && ctx.get("meridional");
  return [axisLine2D(ctx, src, xd, yd, merid, what), sizes];
}

export function settings1DBox(ctx) {
  const xaxis = ctx.get("xaxis"), out = [];
  out.push(section("Axes", xLine1D(ctx), yLine1D(ctx)));
  // lines: the legend is the main editor; this list is the overview
  const lines = ctx.get("lines") || [];
  const lrows = [];
  lines.forEach((l, k) => {
    const fnl = isFn(l), src = fnl ? null : srcOf(l.run, l.q), ok = fnl || (src && fitAxis(src, xaxis));
    lrows.push(el("div", { class: "row layer" },
      check("", l.visible !== false, v => { l.visible = v; ctx.set("lines", lines); ctx.done(); }, { title: "show" }),
      el("span", { class: "swatch", style: `background:${l.color || R.SERIES_COLORS[k % 10]}` }),
      el("button", { class: "linkish", title: "edit this line (or click its legend entry)", onclick: e => openEditLine(ctx.panel, l.id, e.clientX, e.clientY, ctx.api, l.color || R.SERIES_COLORS[k % 10], fnl ? `y = ${l.fn}` : `${src?.label ?? l.q} · ${runOf(l.run)}`) },
        l.label || (isAn(l) ? `${anDef(l).label} · ${runLabel(l.run)}` : fnl ? `y = ${l.fn}` : `${src?.label ?? l.q} · ${runLabel(l.run)}`)),
      !ok ? el("span", { class: "warn", title: `this quantity has no ${xaxis} axis` }, "⚠") : null,
      (() => { const n = expansions(l, xaxis).length; return n > 1 ? el("span", { class: "listn", title: "follows a list variable: one curve per value" }, `×${n}`) : null; })(),
      el("button", { class: "tog", title: "remove line", onclick: () => { lines.splice(k, 1); ctx.set("lines", lines); ctx.done(); } }, "×")));
  });
  lrows.push(el("div", { class: "row" }, el("button", { onclick: e => openAddLine(ctx.panel, e.clientX, e.clientY, ctx.api) }, "+ line")));
  // v5.5 scale + v5.13 average: every line of the panel (a line can set its own in its legend editor) — one line (v8.4)
  lrows.push(row(ctx, ["scale", "avg"], "all lines", scaleControls(ctx.get("scale") ?? null, v => { ctx.set("scale", v); ctx.done(); }, lines[0]?.run ?? ctx.get("run"), xaxis),
    el("span", { class: "dim" }, "avg ±"), numRef(ctx.get("avg") ?? null, v => { ctx.set("avg", v); ctx.done(); }, { size: 2, placeholder: "0",
      title: "average over ±N frames (profiles) or a running mean over ±N points (time series); a line can set its own" })));
  // v6.3 legend: what it says + where (drag it on the plot too; double-click it: back to the top right)
  const spot = legendSpot(ctx.get("legendPos") ?? null);
  const spots = [...LEGEND_SPOTS.map(([k, lab]) => [k, lab]), ["outside", "outside"], ...(spot === "custom" ? [["custom", "dragged"]] : [])];
  lrows.push(row(ctx, ["legend", "legendPos"], "legend",
    select([["compact", "compact"], ["full", "full"], ["off", "hidden"]], ctx.get("legend") || "compact", v => { ctx.set("legend", v); ctx.done(); },
      { title: "compact: only what differs (the common part as a heading) · a line's own label: click its legend entry" }),
    select(spots, spot, v => {
      const hit = LEGEND_SPOTS.find(([k]) => k === v);
      if (v !== "custom") { ctx.set("legendPos", v === "outside" ? "outside" : v === "ur" ? null : { fx: hit[2], fy: hit[3] }); ctx.done(); }
    }, { title: "where it sits (or drag it on the plot; it snaps to corners and edges)" }), fontSize(ctx, "legend")));
  out.push(section("Lines", ...lrows));
  out.push(layoutSection(ctx, "1d"));
  out.push(toolsSection(ctx, "1d"));
  return out;
}
