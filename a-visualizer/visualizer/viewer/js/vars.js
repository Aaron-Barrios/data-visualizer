// vars.js — variables (v5, human 2026-10-05): named values in the left sidebar that settings can point at.
// Links share the LOOK of plots (colour map, zoom, axes); variables share DATA CHOICES (which dataset, which
// r_max, which time), across any panels. Kinds (model.js): dataset · number · measured (read off a 1D line every
// frame: max, min, x at max, …). A dataset menu lists the variables; a number field takes a variable's name.
import * as R from "./render.js";
import { styleNow, FITVALS, fitValue } from "./model.js";
import { fitParams } from "./fit.js";
import { S, store, eff, fitAxis, dimCoord, axisInfo, isFn, isAn, anDef, srcOf, isRef, varOf, runOf, runLabel, numOf, listOf, MEASURED, newVarName, validVarName, renameVar, deleteVar, usesOf, bindRun, runNames, parseNumberValue, numberText,
  configValues } from "./model.js";
import { el, select, askName, askConfirm, askForm, colorButton } from "./ui.js";

let API = { varsChanged() {}, toast() {}, highlight() {}, relayout() {} };
export function setVarsApi(api) { API = api; }

export const MEASURE_OPS = [["max", "max"], ["min", "min"], ["xmax", "x at max"], ["xmin", "x at min"], ["at", "value at x ="], ["mean", "mean along …"]];
const fmt1 = v => (typeof v === "number" && isFinite(v) ? R.fmt(v) : "—");
const fmtVal = v => (Array.isArray(v) ? v.map(fmt1).join(", ") : fmt1(v));   // a list: one value per curve (v5.15)

/** Dataset menu: variables first ("A · baseline-19"), then the runs, then "new variable…" (binds this place). */
export function runSelect(value, onchange, props = {}) {
  const runs = runNames(), vars = Object.values(S.vars).filter(v => v.type === "dataset");
  const opt = (v, lab) => el("option", { value: v, selected: v === value }, lab);
  return el("select", { ...props, onchange: e => {
      let v = e.target.value;
      if (v === "__new") {
        const name = newVarName("dataset");
        S.vars[name] = { name, type: "dataset", value: runOf(value) || runs[0] };
        v = "$" + name;
        API.toast(`new variable ${name} = ${S.vars[name].value} (change it in the sidebar)`);
      }
      onchange(v);
      API.varsChanged(false);
    } },
    isRef(value) && !varOf(value) ? opt(value, `${value.slice(1)} (missing)`) : null,
    vars.length ? el("optgroup", { label: "variables" }, vars.map(v => opt("$" + v.name, `${v.name} · ${v.value}`))) : null,
    el("optgroup", { label: "datasets" }, runs.map(r => { const o = opt(r, cardLabel(r)), t = cardTip(r); if (t) o.title = t; return o; })),
    el("optgroup", { label: "─────" }, opt("__new", "＋ new variable for this…")));
}

/** A dataset's card (data manager, v8.1): its tags beside the name in menus, notes + tags as the tooltip. */
const cardOf = r => store.cards?.[r] || null;
export const cardLabel = r => { const t = cardOf(r)?.tags || []; return t.length ? `${r}  · ${t.join(", ")}` : r; };
export const cardTip = r => { const c = cardOf(r); if (!c) return ""; return [c.tags?.length ? `tags: ${c.tags.join(", ")}` : "", c.notes || ""].filter(Boolean).join("\n"); };

/** Parse what was typed into a number field: a number, or the name of a number / measured variable. */
export function parseNumRef(text) {
  const t = String(text ?? "").trim();
  if (t === "") return { value: null };
  const n = t.replace(/^\$/, "");
  if (validVarName(n) && !isFinite(Number(t))) {
    const v = S.vars[n];
    if (!v || v.type === "dataset") return { error: `no number variable "${n}" (make one in the sidebar)` };
    return { value: "$" + n };
  }
  const x = Number(t);
  return isFinite(x) ? { value: x } : { error: `"${t}" is not a number or a variable name` };
}
/** A number field that also takes a variable name ("3" or "rmax"); bound fields are tinted. */
export function numRef(value, onchange, props = {}) {
  const inp = el("input", { type: "text", size: 7, ...props, value: isRef(value) ? value.slice(1) : (value ?? ""),
    class: "numref" + (isRef(value) ? " bound" : ""),
    title: (props.title ? props.title + " · " : "") + "number or variable" + (isRef(value) ? ` (now ${listOf(value).map(fmtVal).join(", ")})` : "") });
  inp.addEventListener("change", () => {
    const r = parseNumRef(inp.value);
    inp.classList.toggle("bad", !!r.error);
    if (r.error) { API.toast(r.error, true); return; }
    onchange(r.value);
  });
  const menu = varPick(inp);
  return menu ? el("span", { class: "numref-wrap" }, inp, menu) : inp;
}
/** v6.4 (human 2026-10-13: "there is option to input number where I can do variable it may be nice to also have a
 *  dropdown for variables"): a small menu beside a number box; picking a variable types its name into the box (as
 *  if typed: the box's own change handler applies it). None when there are no number / measured variables. */
export function varPick(inp) {
  const vars = Object.values(S.vars).filter(v => v.type !== "dataset");
  if (!vars.length) return null;
  return el("select", { class: "varpick", title: "use a variable", onchange: e => {
      const name = e.target.value;
      e.target.value = "";
      if (!name) return;
      inp.value = name; inp.dispatchEvent(new Event("change"));
    } }, el("option", { value: "" }, "▾"),
    vars.map(v => el("option", { value: v.name }, `${v.name} = ${listOf("$" + v.name).map(fmtVal).join(", ")}${v.type === "measured" ? "  (measured)" : v.type === "fit" ? "  (fit, per dataset)" : ""}`)));
}
/** "fixed / = variable" menu for settings that otherwise use a slider (2D picks, fixed time). onchange("$n" | null). */
export function varBind(value, onchange) {
  const vars = Object.values(S.vars).filter(v => v.type !== "dataset");
  if (!vars.length && !isRef(value)) return null;
  return select([["", "fixed"], ...vars.map(v => ["$" + v.name, `= ${v.name}`])], isRef(value) ? value : "", v => onchange(v || null),
    { title: "follow a number variable instead of a fixed value", class: "varbind" });
}

/** Every line of every 1D panel: [{panel, line, label}] (for measured variables). */
export function allLines() {
  const out = [];
  for (const p of S.panels) {
    if (p.type !== "1d") continue;
    const g = p.link ? S.groups[p.link.group] : null, own = !g || p.link.own.includes("lines");
    for (const l of (own ? p.settings.lines : g.settings.lines) || []) out.push({ panel: p, line: l, label: `${p.name || "1D panel"} · ${lineName(l)}` });
  }
  return out;
}
export function lineName(l) {
  if (l.label) return l.label;
  if (isAn(l)) return `${anDef(l).label} · ${runOf(l.run)}`;                           // analytic line (v7)
  if (typeof l.fn === "string") return `y = ${l.fn}`;                                   // function line (v5.13)
  const src = srcOf(l.run, l.q), picks = Object.entries(l.picks || {}).map(([d, v]) => (v && typeof v === "object" ? `mean over ${d}` : `${d} ${isRef(v) ? "= " + v.slice(1) : "= " + R.fmt(v)}`));
  return [src?.label ?? l.q, runOf(l.run), ...picks].join(" · ");
}
/** The axes a measured mean of a line can run along (v5.16): [[dim | "", label]]; "" = its plot's x axis. */
export function meanAxes(panelId, lineId) {
  const p = S.panels.find(q => q.id === panelId);
  if (!p) return [["", "the plot's x axis"]];
  const s = eff(p), l = (s.lines || []).find(x => x.id === lineId), src = l && !isFn(l) ? srcOf(l.run, l.q) : null, f = src && fitAxis(src, s.xaxis);
  const out = [["", `${f?.dim === "time" ? "t" : axisInfo(s.xaxis).label} (the plot's x axis)`]];
  if (f) for (const d of src.dims) if (d !== f.dim) out.push([d, d === "time" ? "t (time)" : dimCoord(src, d).label || d]);
  return out;
}
const xIsTime = v => { const p = S.panels.find(q => q.id === v.panel); return !!p && eff(p).xaxis === "time"; };
export function measureText(v) {
  const hit = allLines().find(x => x.panel.id === v.panel && x.line.id === v.line);
  const op = (MEASURE_OPS.find(o => o[0] === v.op) || [0, v.op])[1];
  const val = x => (isRef(x) ? x.slice(1) : R.fmt(x));
  const axis = v.op === "mean" ? (meanAxes(v.panel, v.line).find(a => a[0] === (v.along ?? "")) || [0, v.along])[1].replace(/ \(the plot's x axis\)$/, "") : "x";
  const range = v.op !== "mean" ? "" : !v.along && v.over === "shown" ? " over the plot's window"
    : v.from != null || v.to != null ? ` ${v.from != null ? val(v.from) : "start"}–${v.to != null ? val(v.to) : "end"}` : "";
  const where = v.op === "mean" && v.along ? (v.at != null ? ` at x = ${val(v.at)}` : xIsTime(v) ? " now" : " (and over x)") : "";
  const opText = v.op === "mean" ? `mean along ${axis}` : op;
  return hit ? `${opText}${v.op === "at" ? " " + (v.at == null ? "now" : val(v.at)) : ""}${range}${where} of ${hit.label}` : "⚠ its line was removed";
}

// ---- creating variables ------------------------------------------------------------------------------------
const formRow = (label, ...ctl) => el("div", { class: "pop-row" }, el("span", { class: "lab" }, label), ...ctl);
function nameInput(type) { return el("input", { type: "text", size: 10, value: newVarName(type) }); }
function checkName(n) {
  if (!validVarName(n)) { API.toast("Variable names: a letter or _, then letters, digits, _ (e.g. A, rmax, peak_t).", true); return false; }
  if (S.vars[n]) { API.toast(`there is already a variable "${n}"`, true); return false; }
  return true;
}
export async function newDatasetVar(run = null) {
  const runs = runNames(), name = nameInput("dataset");
  const lab = el("span", {}), all = el("input", { type: "checkbox", checked: true });
  const sel = select(runs, run || runs[0], v => { lab.textContent = `use it for every plot that now shows ${v}`; });
  lab.textContent = `use it for every plot that now shows ${sel.value}`;
  if (!(await askForm("New dataset variable", [formRow("name", name), formRow("dataset", sel), el("label", { class: "chk" }, all, lab),
    el("div", { class: "dim" }, "Plots that use it all change when you change it in the sidebar.")], "create"))) return;
  const n = name.value.trim();
  if (!checkName(n)) return;
  S.vars[n] = { name: n, type: "dataset", value: sel.value };
  const k = all.checked ? bindRun(sel.value, "$" + n) : 0;
  API.varsChanged(true);
  API.toast(`variable ${n} = ${sel.value}` + (all.checked ? ` · ${k} plot / line setting(s) now follow it` : " · pick it in any dataset menu"));
}
export async function newNumberVar() {
  const name = nameInput("number"), val = el("input", { type: "text", size: 14, value: "3" });
  if (!(await askForm("New number variable", [formRow("name", name), formRow("value", val),
    el("div", { class: "dim" }, "One number, or a list like 3, 5, 8. Use it by typing its name into a number field: a line's r_max (or θ_foot …), a fixed time, a line tool's position, contour levels. A list draws a line once per value (and a tool once per value).")], "create"))) return;
  const n = name.value.trim(), x = parseNumberValue(val.value);
  if (!checkName(n)) return;
  if (x === null) { API.toast("the value must be a number or a list of numbers (3, 5, 8)", true); return; }
  S.vars[n] = { name: n, type: "number", value: x };
  API.varsChanged(false);
  API.toast(`variable ${n} = ${numberText(x)}: type "${n}" into a number field to use it`);
}
// ---- config variables (v7.4, human 2026-10-14: "configs of data as an accessible variable. for instance I want to
// plot an r_max for my datas twist_rmax 1 and 2") ------------------------------------------------------------------
/** The numbers in a dataset's config (as recorded in its manifest): [[name, value]]. */
const numericConf = run => Object.entries(store.runs[runOf(run)]?.conf || {}).filter(([, x]) => typeof x === "number");
/** Dataset choices for a config variable: the datasets, then the dataset variables (it then follows them). */
function datasetChoices(cur = null) {
  const out = [...runNames().map(r => [r, r]), ...Object.values(S.vars).filter(v => v.type === "dataset").map(v => ["$" + v.name, `${v.name} · ${v.value}`])];
  return cur && !out.some(o => o[0] === cur) ? [[cur, `${runLabel(cur)} (missing)`], ...out] : out;
}
export async function newConfigVar() {
  const name = nameInput("config"), dv = Object.values(S.vars).find(v => v.type === "dataset");
  let run = dv ? "$" + dv.name : runNames()[0];
  const keysBox = el("div", { class: "np-list" });
  const fill = () => {
    const conf = numericConf(run), pre = conf.some(([k]) => k === "twist_rmax_1") ? ["twist_rmax_1", "twist_rmax_2"] : conf.slice(0, 1).map(c => c[0]);
    keysBox.replaceChildren(...(conf.length ? conf.map(([k, x]) => el("label", { class: "chk" }, el("input", { type: "checkbox", value: k, checked: pre.includes(k) }), `${k} = ${R.fmt(x)}`))
      : [el("span", { class: "warn" }, `${runLabel(run)} has no config numbers recorded`)]));
  };
  const sel = select(datasetChoices(run), run, v => { run = v; fill(); });
  fill();
  if (!(await askForm("New config variable", [formRow("name", name), formRow("dataset", sel), formRow("numbers", keysBox),
    el("div", { class: "dim" }, "Numbers from the dataset's config. One ticked: a number; several: a list (e.g. both edges of the twist band): a line tool at it draws one line per value. With a dataset variable (A …) it follows that variable.")], "create"))) return;
  const n = name.value.trim(), keys = [...keysBox.querySelectorAll("input:checked")].map(i => i.value);
  if (!checkName(n)) return;
  if (!keys.length) { API.toast("tick at least one config number", true); return; }
  S.vars[n] = { name: n, type: "config", run, keys };
  API.varsChanged(false);
  API.toast(`variable ${n} = ${configValues(S.vars[n]).map(fmtVal).join(", ")} (${keys.join(", ")} of ${runLabel(run)}): type "${n}" into a number field, or pick it from var ▾`);
}
export async function newMeasuredVar(preset = {}) {
  const lines = allLines();
  if (!lines.length) { API.toast("measured variables read a line of a 1D panel: add a 1D panel with a line first", true); return; }
  const name = nameInput("measured");
  const which = select(lines.map(x => [`${x.panel.id}:${x.line.id}`, x.label]), preset.panel ? `${preset.panel}:${preset.line}` : "", () => {});
  const op = select(MEASURE_OPS, preset.op || "max", () => {});
  const along = el("select", { title: "average along which axis: the plot's x axis, or another axis of the line (e.g. s/s_max)" });
  const fillAlong = () => { const [pid, lid] = which.value.split(":").map(Number); along.replaceChildren(...meanAxes(pid, lid).map(([d, lab]) => el("option", { value: d, selected: d === (preset.along ?? "") }, lab))); };
  const alongRow = formRow("along", along), showAlong = () => { alongRow.style.display = op.value === "mean" ? "" : "none"; };
  which.addEventListener("change", fillAlong); op.addEventListener("change", showAlong); fillAlong(); showAlong();
  if (!(await askForm("New measured variable", [formRow("name", name), formRow("line", which), formRow("measure", op), alongRow,
    el("div", { class: "dim" }, "Read off the line at every frame. Use it by typing its name into a number field, e.g. the position of a line tool (a horizontal line at the max), or a pick.")], "create"))) return;
  const n = name.value.trim();
  if (!checkName(n)) return;
  const [pid, lid] = which.value.split(":").map(Number);
  S.vars[n] = { name: n, type: "measured", panel: pid, line: lid, op: op.value, at: null, along: (op.value === "mean" && along.value) || null,
    over: preset.over ?? "range", from: preset.from ?? null, to: preset.to ?? null };
  API.varsChanged(true);
  API.toast(`variable ${n}: ${measureText(S.vars[n])}`);
}

// ---- fit variables (v8.10, human 2026-10-16: "take a measurement of say this k so other things can use it … it saves it
// per dataset so that its easy to plot them with right dataset in other plots") -----------------------------------------
const FIT_MODEL = { poly: "polynomial", power: "power-law", exp: "exponential" };
const fitTools = () => S.panels.filter(p => p.type === "1d").flatMap(p => (eff(p).tools || []).filter(t => t.type === "fit").map(t => ({ p, t })));
/** The fit tool a fit variable reads, while it exists. */
function fitToolOf(v) { const p = S.panels.find(q => q.id === v.panel); return p ? (eff(p).tools || []).find(t => t.id === v.tool && t.type === "fit") || null : null; }
const refText = x => (isRef(x) ? x.slice(1) : R.fmt(x));
/** "τ = −1/k of the exponential fit of twist energy · r_max = 3 (60–200)". */
export function fitText(v) {
  const t = fitToolOf(v), fit = t || v.recipe?.fit, model = fit?.model || "poly";
  const p = S.panels.find(q => q.id === v.panel), l = (p && (eff(p).lines || []).find(x => x.id === v.line)) || v.recipe?.line;
  const par = (fitParams(model, fit?.degree).find(x => x[0] === v.param) || [0, v.param])[1];
  const what = l ? lineName({ ...l, label: null }).replace(` · ${runOf(l.run)}`, "") : "?";
  const range = fit?.over === "shown" ? " (the plot's window)" : fit && (fit.from != null || fit.to != null) ? ` (${fit.from != null ? refText(fit.from) : "start"}–${fit.to != null ? refText(fit.to) : "end"})` : "";
  return `${par} of the ${FIT_MODEL[model]} fit of ${what}${range}` + (t ? "" : " · ⚠ its fit was removed: kept as it was");
}
function fitValSpans(v) {
  const vals = [...(FITVALS.get(v.name) || [])];
  return vals.length ? vals.map(([r, x]) => el("span", { class: "fval", title: `${v.name} for ${r}` }, `${r} `, el("b", {}, fmtVal(x))))
    : [el("span", { class: "dim" }, "no dataset with this line's quantity yet (or still computing)")];
}
export async function newFitVar(preset = {}) {
  const tools = fitTools();
  if (!tools.length) { API.toast("a fit variable reads a fit: add one to a 1D plot first (⚙ → Tools → + tool → fit)", true); return; }
  const key = x => `${x.p.id}:${x.t.id}`, first = tools.find(x => x.p.id === preset.panel && x.t.id === preset.tool) || tools[0];
  const fitSel = select(tools.map(x => [key(x), `${x.p.name || "1D panel"} · ${FIT_MODEL[x.t.model || "poly"]} fit`]), key(first), () => fill());
  const lineSel = el("select"), parSel = el("select"), dsBox = el("span"), name = el("input", { type: "text", size: 10 });
  const lineRow = formRow("line", lineSel);
  let ds = null, named = false;
  name.addEventListener("input", () => { named = true; });
  const uniq = b => { let n = b, i = 2; while (S.vars[n]) n = b + i++; return n; };
  const fill = () => {
    const { p, t } = tools.find(x => key(x) === fitSel.value), lines = (eff(p).lines || []).filter(l => !isFn(l) && (t.line == null || l.id === t.line));
    lineSel.replaceChildren(...lines.map(l => el("option", { value: l.id, selected: l.id === preset.line }, lineName(l))));
    lineRow.style.display = lines.length > 1 ? "" : "none";
    const pars = fitParams(t.model || "poly", t.degree), want = preset.param || (t.model === "exp" ? (t.expShow === "tau" ? "tau" : "k") : pars[0][0]);
    parSel.replaceChildren(...pars.map(([k, lab]) => el("option", { value: k, selected: k === want }, lab)));
    const l = lines.find(x => String(x.id) === lineSel.value) || lines[0];
    ds = l?.run ?? runNames()[0];
    dsBox.replaceChildren(select(datasetChoices(ds), ds, x => { ds = x; }, { title: "used where no plot says which dataset (e.g. the sidebar)" }));
    if (!named) name.value = uniq(parSel.value);
  };
  parSel.addEventListener("change", () => { if (!named) name.value = uniq(parSel.value); });
  fill();
  if (!(await askForm("New fit variable", [formRow("name", name), formRow("fit", fitSel), lineRow, formRow("number", parSel), formRow("default", dsBox),
    el("div", { class: "dim" }, "One value per dataset: the same fit (this line's quantity and picks, the fit's model and x range) on every dataset that has the quantity. In a plot, its name in a number box or {name} in a text is the value for that plot's dataset; in an analytic function you pick the dataset per parameter. It follows later changes of the fit.")], "create"))) return;
  const n = name.value.trim();
  if (!checkName(n)) return;
  const { p, t } = tools.find(x => key(x) === fitSel.value);
  S.vars[n] = { name: n, type: "fit", panel: p.id, tool: t.id, line: Number(lineSel.value), param: parSel.value, run: ds };
  API.varsChanged(true);
  API.toast(`variable ${n}: ${fitText(S.vars[n])} — values per dataset in the sidebar`);
}

// ---- the sidebar --------------------------------------------------------------------------------------------
const usesText = u => (u.panels.length ? `${u.panels.length} plot${u.panels.length > 1 ? "s" : ""}` + (u.lines ? ` · ${u.lines} line${u.lines > 1 ? "s" : ""}` : "") : "unused");
function varRow(v) {
  const u = usesOf(v.name), changed = (rebuild = true) => API.varsChanged(rebuild);
  const name = el("button", { class: `vname ${v.type}`, title: "rename", onclick: async () => {
    const n = await askName(`Rename variable ${v.name} (everything that uses it follows):`, v.name);
    if (!n || n === v.name || !checkName(n)) return;
    renameVar(v.name, n); changed();
  } }, v.name);
  const del = el("button", { class: "vdel", title: "delete (what used it keeps its current value)", onclick: async () => {
    if (!(await askConfirm(`Delete variable ${v.name}? The ${usesText(u)} that use it keep its current value.`, "delete"))) return;
    deleteVar(v.name); changed();
  } }, "×");
  const uses = el("span", { class: "vuses", title: "hover to outline the plots that use it" }, usesText(u));
  const rows = [];
  if (v.type === "dataset") {
    rows.push(el("div", { class: "vline" }, name, select(runNames(), v.value, x => { v.value = x; changed(); }, { class: "vval" }), uses, del));
  } else if (v.type === "number") {
    const list = Array.isArray(v.value);
    const inp = el("input", { type: "text", size: list ? 12 : 6, class: "vval" + (list ? " list" : ""), value: numberText(v.value),
      title: "one number, or a list like 3, 5, 8 (a line then draws once per value)",
      onchange: e => { const x = parseNumberValue(e.target.value); if (x !== null) { v.value = x; changed(); } else API.toast("a number or a list of numbers (3, 5, 8), please", true); } });
    const step = d => el("button", { class: "vstep", title: d > 0 ? "+1" : "−1", onclick: () => { v.value = Number(v.value) + d; changed(); } }, d > 0 ? "+" : "−");
    rows.push(el("div", { class: "vline" }, name, inp, list ? el("span", { class: "listn", title: "list: one curve per value" }, `×${v.value.length}`) : [step(-1), step(1)], uses, del));
    // v5.4: one colour per value, used by every line that follows this list (click a swatch to change it)
    if (list) rows.push(el("div", { class: "vsub vcolors" }, v.value.map((x, k) => el("span", { class: "vcol" },
      colorButton(v.colors?.[k] || R.SERIES_COLORS[k % 10], c => { v.colors = [...(v.colors || [])]; v.colors[k] = c; changed(); }), R.fmt(Number(x))))));
  } else if (v.type === "config") {                      // v7.4: numbers from a dataset's config
    const conf = numericConf(v.run), vals = configValues(v), keys = v.keys || [];
    rows.push(el("div", { class: "vline" }, name, el("span", { class: "cval", title: keys.join(", ") }, "= " + vals.map(fmtVal).join(", ")),
      vals.length > 1 ? el("span", { class: "listn", title: "list: one curve / rule per value" }, `×${vals.length}`) : null, uses, del));
    rows.push(el("div", { class: "vsub" }, "of", select(datasetChoices(v.run), v.run, x => { v.run = x; changed(); }, { class: "vline-sel", title: "the dataset (or dataset variable) whose config it reads" })));
    rows.push(el("div", { class: "vsub vkeys" }, keys.map(k => el("span", { class: "vkey" }, k,
        el("button", { class: "vdel", title: `remove ${k}`, onclick: () => { v.keys = keys.filter(x => x !== k); changed(); } }, "×"))),
      select([["", "+ number…"], ...conf.filter(([k]) => !keys.includes(k)).map(([k, x]) => [k, `${k} = ${R.fmt(x)}`])], "", x => { if (x) { v.keys = [...keys, x]; changed(); } },
        { class: "vline-sel", title: "add another config number (the variable becomes a list)" })));
    if (vals.length > 1) rows.push(el("div", { class: "vsub vcolors" }, vals.map((x, k) => el("span", { class: "vcol" },
      colorButton(v.colors?.[k] || R.SERIES_COLORS[k % 10], c => { v.colors = [...(v.colors || [])]; v.colors[k] = c; changed(); }), R.fmt(x)))));
  } else if (v.type === "fit") {                         // v8.10: a number of a fit, one value per dataset
    const t = fitToolOf(v), model = (t || v.recipe?.fit)?.model || "poly", degree = (t || v.recipe?.fit)?.degree;
    rows.push(el("div", { class: "vline" }, name, el("span", { class: "fval0", "data-var": v.name, title: `for ${runLabel(v.run)}: where no plot says which dataset` }, "= " + fmtVal(fitValue(v, v.run))), uses, del));
    rows.push(el("div", { class: "vsub vdesc" }, fitText(v)));
    rows.push(el("div", { class: "vsub" }, select(fitParams(model, degree), v.param, x => { v.param = x; changed(); }, { title: "which number of the fit" }),
      "default", select(datasetChoices(v.run), v.run, x => { v.run = x; changed(); }, { class: "vline-sel", title: "the dataset used where no plot says which (the sidebar, a plot with several datasets uses its own)" })));
    rows.push(el("div", { class: "vsub fvals", "data-var": v.name }, fitValSpans(v)));
  } else {
    rows.push(el("div", { class: "vline" }, name, el("span", { class: "mval", "data-var": v.name, title: "value at the current frame" }, "= " + fmtVal(MEASURED.get(v.name))), uses, del));
    const lines = allLines(), key = `${v.panel}:${v.line}`;
    rows.push(el("div", { class: "vsub" }, "of",
      select([...(lines.some(x => `${x.panel.id}:${x.line.id}` === key) ? [] : [[key, "⚠ line removed"]]), ...lines.map(x => [`${x.panel.id}:${x.line.id}`, x.label])], key,
        x => { const [p, l] = x.split(":").map(Number); v.panel = p; v.line = l; changed(); }, { class: "vline-sel" })));
    rows.push(el("div", { class: "vsub" }, select(MEASURE_OPS, v.op, x => { v.op = x; changed(); }),
      v.op === "at" ? numRef(v.at, x => { v.at = x; changed(); }, { size: 6, placeholder: "now", title: "x position (empty = the slider's time)" }) : null));
    if (v.op === "mean") {                              // v5.16: along which axis, its range, where to read it (own lines: narrow sidebar)
      rows.push(el("div", { class: "vsub" }, "along", select(meanAxes(v.panel, v.line), v.along ?? "", x => { v.along = x || null; v.from = v.to = null; changed(); },
        { title: "the plot's x axis (a time average on a time axis), or another axis of the line, e.g. s/s_max (then read at the slider's time)" })));
      rows.push(el("div", { class: "vsub" },
        v.along ? null : select([["range", "whole curve"], ["shown", "plot's window"]], v.over || "range", x => { v.over = x; changed(); },
          { title: "whole curve = inside the ⏱ time range on a time axis, from / to narrow it; plot's window = its zoom (if set)" }),
        !v.along && v.over === "shown" ? null : [numRef(v.from ?? null, x => { v.from = x; changed(); }, { size: 4, placeholder: "from", title: "from (in that axis' coordinate; empty = all)" }), "–",
          numRef(v.to ?? null, x => { v.to = x; changed(); }, { size: 4, placeholder: "to", title: "to (empty = all)" })],
        v.along ? ["at x", numRef(v.at ?? null, x => { v.at = x; changed(); }, { size: 4, placeholder: xIsTime(v) ? "now" : "mean",
          title: xIsTime(v) ? "read at this x (empty = the slider's time)" : "read at this x (empty = its mean over x)" })] : null));
    }
  }
  return el("div", { class: "vrow", onmouseenter: () => API.highlight(u.panels), onmouseleave: () => API.highlight(null) }, rows);
}
// v8 (human 2026-10-14: the expressions / analytic functions boxes "take too much space it would make more sense to be
// part of the side bar"): tabs Variables · Functions · Expressions. The two text boxes live in index.html (#sbstore)
// and are moved in and out, so their text and wiring stay; the sidebar is wider on those tabs.
const SB_TABS = [["vars", "Variables", "datasets, numbers, configs, measured values"], ["fns", "Functions", "analytic functions: formulas with {parameters}, shared by every desktop"],
  ["expr", "Expressions", "new quantities computed from stored ones (this desktop)"]];
const SB_PANES = { fns: "anxpane", expr: "exprpane" };
export function renderSidebar() {
  const box = document.getElementById("sidebar"), park = document.getElementById("sbstore");
  if (!box) return;
  for (const id of Object.values(SB_PANES)) { const p = document.getElementById(id); if (p && park && p.parentElement !== park) park.append(p); }
  const open = localStorage.getItem("aptvis.sidebar") !== "closed";
  let tab = localStorage.getItem("aptvis.sbtab") || "vars";
  if (!SB_TABS.some(([k]) => k === tab)) tab = "vars";
  const wide = false;                                   // v8.4: the width is dragged (#sbgrip), the same for every tab
  if (document.body.classList.contains("sb-open") !== open || document.body.classList.contains("sb-wide") !== wide) {
    document.body.classList.toggle("sb-open", open); document.body.classList.toggle("sb-wide", wide); API.relayout?.();
  }
  const setOpen = o => { localStorage.setItem("aptvis.sidebar", o ? "open" : "closed"); renderSidebar(); };
  if (!open) { box.replaceChildren(el("button", { class: "sbtab", title: "show the sidebar (variables, functions, expressions)", onclick: () => setOpen(true) }, "variables · functions ›")); return; }
  const head = el("div", { class: "sbhead" },
    el("div", { class: "sbtabs" }, SB_TABS.map(([k, lab, tip]) => el("button", { class: k === tab ? "on" : "", title: tip,
      onclick: () => { localStorage.setItem("aptvis.sbtab", k); renderSidebar(); } }, lab))),
    el("span", { class: "sp" }), el("button", { title: "hide the sidebar", onclick: () => setOpen(false) }, "‹"));
  if (tab !== "vars") { box.replaceChildren(head, document.getElementById(SB_PANES[tab])); return; }
  const vars = Object.values(S.vars || {}), of = t => vars.filter(v => v.type === t).map(varRow);
  box.replaceChildren(
    head,
    el("div", { class: "sbsec", title: "pick one in any dataset menu (panel header, line editor, + line)" }, "datasets"), ...of("dataset"),
    el("button", { class: "sbadd", onclick: () => newDatasetVar() }, "+ dataset variable"),
    el("div", { class: "sbsec", title: "type the name into a number field" }, "numbers"), ...of("number"),
    el("button", { class: "sbadd", onclick: () => newNumberVar() }, "+ number variable"),
    el("div", { class: "sbsec", title: "numbers from a dataset's config (twist band edges, Bp …); type the name into a number field" }, "configs"), ...of("config"),
    el("button", { class: "sbadd", onclick: () => newConfigVar() }, "+ config variable"),
    el("div", { class: "sbsec", title: "read off a 1D line at every frame; type the name into a number field" }, "measured"), ...of("measured"),
    el("button", { class: "sbadd", onclick: () => newMeasuredVar() }, "+ measured variable"),
    el("div", { class: "sbsec", title: "a number of a fit (k, τ, A, R²), one value per dataset; in a plot its name is that plot's dataset's value" }, "fits"), ...of("fit"),
    el("button", { class: "sbadd", title: "or → variable in a fit tool", onclick: () => newFitVar() }, "+ fit variable"));
}
/** Update the shown values of measured variables (after each frame). */
export function refreshVarValues() {
  for (const s of document.querySelectorAll("#sidebar .mval")) s.textContent = "= " + fmtVal(MEASURED.get(s.dataset.var));
  for (const s of document.querySelectorAll("#sidebar .fval0")) { const v = S.vars[s.dataset.var]; if (v) s.textContent = "= " + fmtVal(fitValue(v, v.run)); }
  for (const s of document.querySelectorAll("#sidebar .fvals")) { const v = S.vars[s.dataset.var]; if (v) s.replaceChildren(...fitValSpans(v)); }
}


/** v8.9.6 (human 2026-10-15: "clicking on a label or whatnot I should be able to affect fontsize"): this plot's size of
 *  one kind of text — "Aa" + a number box (px; a number or a variable); empty = the desktop's size (🎨 style). */
const FONT_WHAT = { title: "title", label: "axis labels (x and y)", tick: "axis numbers", legend: "legend", cbar: "colour-bar label", cbarTick: "colour-bar numbers" };
export function fontSize(ctx, key, after = () => ctx.done(), label = "Aa") {
  const cur = (ctx.get("fonts") || {})[key] ?? null, desk = styleNow()[key];
  return el("span", { class: "fontsz", title: `${FONT_WHAT[key]}: text size in this plot (px) · empty = the desktop's ${desk} (🎨 style)` },
    el("span", { class: "fontsz-a" }, label),
    numRef(cur, v => {
      const f = { ...(ctx.get("fonts") || {}) };
      if (v === null) delete f[key]; else f[key] = v;
      ctx.set("fonts", Object.keys(f).length ? f : null); after();
    }, { size: 3, placeholder: String(desk) }));
}
