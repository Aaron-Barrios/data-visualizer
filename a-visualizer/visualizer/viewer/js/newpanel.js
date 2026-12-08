// newpanel.js — the "new panel" form. v6.3 (human 2026-10-13: "when I first make a new panel I'd like the axes to be
// the first thing popped up … basically a panel is DEFINED by its axes"; chose a small first-time pop-up over the
// settings box): "+ 1D panel" / "+ 2D panel" ask only what defines the panel. 1D: x axis, y axis, and the first lines
// (datatypes × datasets). 2D: dataset, datatype, x / y axes. "create" makes it; "more settings…" also opens the full
// settings box; cancel makes nothing. Everything can be changed later in the settings box as before.
import { store, srcOf, fitAxis, firstRun, runNames, runLabel, settings1D, settings2D, setAxes2D, newLine, axisCatalog, axisLabel,
  kindsFor, datatypes, isSpherical } from "./model.js";
import { axesFor } from "./panel2d.js";
import { quantityGroups2D } from "./settings.js";
import { groupedSelect } from "./lines.js";
import { runSelect } from "./vars.js";
import { el, select, check, popover, closePopover } from "./ui.js";

/** Open the form at (clientX, clientY). create(type, settings, more) makes the panel (more = open its settings). */
export function openNewPanel(type, clientX, clientY, create) {
  const box = popover(clientX, clientY, []);
  box.style.maxHeight = "calc(100vh - 16px)"; box.style.overflowY = "auto";      // the buttons stay reachable
  (type === "1d" ? form1D : form2D)(box, create);
}

function keepOnScreen(box) {
  const r = box.getBoundingClientRect();
  if (r.bottom > innerHeight - 8) box.style.top = Math.max(8, innerHeight - r.height - 8) + "px";
  if (r.right > innerWidth - 8) box.style.left = Math.max(8, innerWidth - r.width - 8) + "px";
}
const buttons = (ok, make, label = "create") => el("div", { class: "pop-row" },
  el("button", { class: "on", disabled: !ok, onclick: () => make(false) }, label),
  el("button", { disabled: !ok, title: "create it and open its full settings box", onclick: () => make(true) }, "more settings…"),
  el("button", { onclick: closePopover }, "cancel"));

// ---- 1D: x axis, y axis, first lines ---------------------------------------------------------------------------
function form1D(box, create) {
  // v6.4 fix (human 2026-10-13: "picked dataset and datatype it actually didn't add the line"): no dataset starts
  // ticked — one did, so clicking it to pick it unticked it and the panel came out empty. The lines to be made are
  // listed, and the button says how many.
  const d = { xaxis: "time", ykind: null, qs: [], runs: [] };
  const draw = () => {
    // datatypes that have this x axis (and y kind) in any dataset, grouped by section, readable names
    const groups = new Map();
    for (const run of runNames()) for (const [sec, items] of datatypes(run, d.xaxis, d.ykind)) {
      if (!groups.has(sec)) groups.set(sec, new Map());
      for (const [n, lab] of items) groups.get(sec).set(n, lab);
    }
    const known = new Set([...groups.values()].flatMap(m => [...m.keys()]));
    d.qs = d.qs.filter(q => known.has(q));
    const has = (run, q) => !!fitAxis(srcOf(run, q), d.xaxis);
    const lines = d.qs.flatMap(q => d.runs.filter(r => has(r, q)).map(r => [r, q]));
    const missing = d.qs.flatMap(q => d.runs.filter(r => !has(r, q)).map(r => [r, q]));
    const labelOf = q => [...groups.values()].map(m => m.get(q)).find(Boolean) ?? q;
    const tickQ = (q, on) => {
      d.qs = on ? [...d.qs, q] : d.qs.filter(x => x !== q);
      if (on && !d.ykind) d.ykind = Object.values(store.runs).map(r => r.sources[q]).find(Boolean)?.kind ?? null;  // the first pick sets y
      draw();
    };
    const tickRun = (r, on) => { d.runs = on ? [...d.runs, r] : d.runs.filter(x => x !== r); draw(); };
    box.replaceChildren(
      el("div", { class: "pop-title" }, "new 1D panel"),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "x axis"),
        select(axisCatalog().map(a => [a, axisLabel(a)]), d.xaxis, v => { d.xaxis = v; d.ykind = null; draw(); })),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "y axis"),
        select([["", "(any: the first quantity ticked sets it)"], ...kindsFor(d.xaxis).map(k => [k.kind, k.kind + (k.units ? ` [${k.units}]` : "")])], d.ykind || "",
          v => { d.ykind = v || null; draw(); })),
      el("div", { class: "pop-row top" }, el("span", { class: "lab" }, "quantities"),
        known.size ? el("div", { class: "np-list" }, [...groups].map(([sec, m]) => [el("div", { class: "np-sec" }, sec),
          [...m].map(([n, lab]) => check(lab, d.qs.includes(n), on => tickQ(n, on), { title: n }))]))
          : el("span", { class: "warn" }, `nothing cached with x = ${d.xaxis}${d.ykind ? ` and y = ${d.ykind}` : ""}`)),
      el("div", { class: "pop-row top" }, el("span", { class: "lab" }, "datasets"),
        el("div", { class: "np-list" }, runNames().map(r => check(runLabel(r), d.runs.includes(r), on => tickRun(r, on),
          { title: d.qs.length && !d.qs.some(q => has(r, q)) ? "has none of the ticked quantities" : r })))),
      el("div", { class: "pop-row top" }, el("span", { class: "lab" }, "lines"), el("div", { class: "np-list" },
        lines.length ? lines.map(([r, q]) => el("span", {}, `${labelOf(q)} · ${runLabel(r)}`)) : null,
        missing.map(([r, q]) => el("span", { class: "dim" }, `(${runLabel(r)} has no ${labelOf(q)})`)),
        !lines.length ? el("span", { class: d.qs.length || d.runs.length ? "warn" : "dim" },
          !d.qs.length && !d.runs.length ? "tick quantities and datasets: one line for each pair" : !d.runs.length ? "tick a dataset too" : !d.qs.length ? "tick a quantity too" : "none of the ticked datasets has these quantities") : null)),
      el("div", { class: "pop-hint" }, "Other axes (e.g. r_max) start at their middle value; click a legend entry to change it. Without lines the panel starts empty (add them with “+ line”)."),
      buttons(true, more => {
        const s = settings1D(d.xaxis, d.runs[0] || firstRun(), d.ykind);
        for (const [r, q] of lines) s.lines.push(newLine(r, q));
        closePopover(); create("1d", s, more);
      }, lines.length ? `create with ${lines.length} line${lines.length > 1 ? "s" : ""}` : "create empty"));
    keepOnScreen(box);
  };
  draw();
}

// ---- 2D: dataset, datatype, x / y axes -------------------------------------------------------------------------
function form2D(box, create) {
  const run0 = firstRun(), def = run => (srcOf(run, "Bphi_over_B") ? "Bphi_over_B" : quantityGroups2D(run)[0]?.[1][0]?.[0] ?? null);
  const d = { run: run0, q: def(run0), xdim: null, ydim: null, meridional: true };
  const draw = () => {
    if (!srcOf(d.run, d.q)) { d.q = def(d.run); d.xdim = d.ydim = null; }
    const src = srcOf(d.run, d.q), [xd, yd] = src ? axesFor({ xdim: d.xdim, ydim: d.ydim }, src) : [null, null];
    const sph = src && isSpherical(src, xd, yd);
    const setAxis = (which, v) => { if (which === "x") { d.xdim = v; d.ydim = yd === v ? xd : yd; } else { d.ydim = v; d.xdim = xd === v ? yd : xd; } draw(); };
    box.replaceChildren(
      el("div", { class: "pop-title" }, "new 2D panel"),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "dataset"), runSelect(d.run, v => { d.run = v; draw(); })),
      el("div", { class: "pop-row" }, el("span", { class: "lab" }, "quantity"),
        src || quantityGroups2D(d.run).length ? groupedSelect(quantityGroups2D(d.run), d.q, v => { d.q = v; d.xdim = d.ydim = null; draw(); })
          : el("span", { class: "warn" }, `${runLabel(d.run)} has no 2D quantities cached`)),
      src ? el("div", { class: "pop-row" }, el("span", { class: "lab" }, "axes"),
        "x", select(src.dims, xd, v => setAxis("x", v)), "y", select(src.dims, yd, v => setAxis("y", v))) : null,
      sph ? el("div", { class: "pop-row" }, el("span", { class: "lab" }, ""), check("meridional plane (r, θ drawn as the real shape)", d.meridional, v => { d.meridional = v; draw(); })) : null,
      src && src.dims.length > 2 ? el("div", { class: "pop-hint" }, `The other axes (${src.dims.filter(x => x !== xd && x !== yd).join(", ")}) follow the time slider or start at their middle value.`) : null,
      buttons(!!src, more => {
        const s = settings2D(d.run, d.q);
        setAxes2D(s, src, xd, yd);
        if (sph) s.meridional = d.meridional;
        closePopover(); create("2d", s, more);
      }));
    keepOnScreen(box);
  };
  draw();
}
