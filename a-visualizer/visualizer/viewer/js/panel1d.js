// panel1d.js — 1D line panels (human 2026-10-01): an x axis (coordinate) and a y axis (kind), set by clicking
// the axis labels; lines are added with "+ line" and edited from the legend. Linked panels with the same y
// settings share one y range.
import * as R from "./render.js";
import { S, store, eff, srcOf, fitAxis, indexer, pickIndex, pickCoord, extent, axisLabel, axisCatalog, axisInfo, kindsFor, ctxPanel, newTool, runOf, numOf, listOf, isRef, varOf, listColor, toolRules, resolved, num1, subVars, timeWindow, timeInfo, outsideNote, isFn, isMeanPick,
  isAn, anDef, anBindings, coordChoices } from "./model.js";
import { compileFunction } from "./data.js";
import { meanOf, fitCurve } from "./fit.js";
import { el, popover, closePopover, wheelFactor, dmLink } from "./ui.js";
import { openEditLine } from "./lines.js";
import { panelRun, setRunContext } from "./model.js";
import { fontSize } from "./vars.js";

let onAutoChange = null;                                  // render changed a saved setting (a line style): save it
export function setAutoChange(fn) { onAutoChange = fn; }
/** Does this line take its colours from the list it follows (default yes; legend editor can switch it off)? */
export const followsListColors = (l, sub) => !!sub && l.listColors !== false;
/** A line that follows a LIST variable is drawn once per value (human 2026-10-05): a pick list (v5.3, e.g. r_max)
 *  gives [{dim, value, k, n, ref}], else a fixed-time list (v5.5, snapshots at several times) gives
 *  [{time, k, n, ref}]; [null] for an ordinary line. One list expands per line. Pass the panel's x axis so a
 *  time list is ignored when time is the x axis. */
export function expansions(line, xaxis = null) {
  if (isAn(line)) {                                      // v7: one curve per value of the lists its parameters use
    const lists = [];
    for (const b of Object.values(anBindings(line, xaxis))) {
      if (b.mode !== "value" || !isRef(b.value) || lists.some(l => l.ref === b.value)) continue;
      const vals = listOf(b.value);
      if (vals.length > 1) lists.push({ ref: b.value, vals });
    }
    if (!lists.length) return [null];
    // several lists: every combination (at most AN_MAX curves); colours follow the first list
    let combos = [{}];
    for (const l of lists) combos = combos.flatMap(c => l.vals.map((v, k) => ({ ...c, [l.ref]: { v, k } })));
    combos = combos.slice(0, AN_MAX);
    const one = lists.length === 1, first = lists[0].ref;
    return combos.map((c, k) => ({ an: Object.fromEntries(Object.entries(c).map(([r, o]) => [r, o.v])), value: c[first].v,
      k: one ? c[first].k : k, n: one ? lists[0].vals.length : combos.length, ref: first,
      label: lists.map(l => `${l.ref.slice(1)} = ${R.fmt(c[l.ref].v)}`).join(" · ") }));
  }
  if (isFn(line)) {                                      // v5.13: a function line, once per value of a list it uses
    for (const name of new Set(String(line.fn).match(/[A-Za-z_]\w*/g) || [])) {
      const v = S.vars?.[name], vals = ["number", "config"].includes(v?.type) ? listOf("$" + name) : [];   // v7.4: config lists too
      if (vals.length > 1) return vals.map((value, k) => ({ fnvar: name, value: Number(value), k, n: vals.length, ref: "$" + name }));
    }
    return [null];
  }
  for (const [d, p] of Object.entries(line.picks || {})) {
    const vals = isRef(p) ? listOf(p) : [];
    if (vals.length > 1) return vals.map((value, k) => ({ dim: d, value, k, n: vals.length, ref: p }));
  }
  if (line.timeMode === "fixed" && isRef(line.fixedTime) && xaxis !== "time") {
    const vals = listOf(line.fixedTime);
    if (vals.length > 1) return vals.map((time, k) => ({ time, k, n: vals.length, ref: line.fixedTime }));
  }
  return [null];
}
/** Indices of the coordinate values in [a, b] (either order). */
function rangeIdx(vals, a, b) {
  const lo = Math.min(a, b), hi = Math.max(a, b), out = [];
  for (let i = 0; i < vals.length; i++) if (vals[i] >= lo && vals[i] <= hi) out.push(i);
  return out;
}
/** Trapezoid weights of the coordinate values at idx (consecutive): the weighted mean is the integral / length, right
 *  for uneven spacing (r_max); a single value gets weight 1. */
function trapzWeights(vals, idx) {
  const n = idx.length;
  if (n === 1) return [1];
  return idx.map((_, q) => Math.abs(vals[idx[Math.min(n - 1, q + 1)]] - vals[idx[Math.max(0, q - 1)]]) / 2);
}
/** Every combination of the averaged dims as {off, w} (offset into a frame, product of weights); null when none. */
function avgOffsets(dims) {
  if (!dims.length) return null;
  let out = [{ off: 0, w: 1 }];
  for (const d of dims) out = out.flatMap(o => d.idx.map((i, q) => ({ off: o.off + i * d.stride, w: o.w * d.w[q] })));
  return out;
}
/** Centred running mean over ±N points (shorter at the ends; NaN points skipped). */
function runningMean(ys, N) {
  const out = new Float64Array(ys.length);
  for (let j = 0; j < ys.length; j++) {
    let sum = 0, cnt = 0;
    for (let i = Math.max(0, j - N); i <= Math.min(ys.length - 1, j + N); i++) if (Number.isFinite(ys[i])) { sum += ys[i]; cnt++; }
    out[j] = cnt ? sum / cnt : NaN;
  }
  return out;
}
/** The extent of x axis `id` in the recorded data (the desktop's times for "time"): where a panel with only function
 *  lines draws them. */
function axisExtent(id, logx = false) {
  if (id === "time") { const T = timeInfo().times; if (T.length) return [T[0], T.at(-1)]; }
  for (const run of Object.values(store.runs)) for (const src of Object.values(run.sources)) {
    const f = fitAxis(src, id);
    if (f && f.values.length) return extent(logx ? [...f.values].filter(v => v > 0) : [...f.values]);
  }
  return [0, 1];
}
/** The x window a panel shows: its own window, else the extent of its data curves (or of the axis' data), clipped to
 *  the desktop's time range on a time axis (v5.12) and centred by ± (v5.12). */
function xRangeOf(s, curves) {
  let [x0, x1] = s.view ? [s.view.x0, s.view.x1]
    : curves.length ? extent(curves.flatMap(c => (s.logx ? [...c.xs].filter(v => v > 0) : [...c.xs]))) : axisExtent(s.xaxis, s.logx);
  const tw = !s.view && s.xaxis === "time" ? timeWindow() : null;
  if (tw && Math.max(x0, tw[0]) < Math.min(x1, tw[1])) { x0 = Math.max(x0, tw[0]); x1 = Math.min(x1, tw[1]); }
  if (s.xsym && !s.logx && isFinite(x0)) { const h = Math.max(Math.abs(x0), Math.abs(x1)); x0 = -h; x1 = h; }
  return [x0, x1];
}
/** The x interval a mean, a mean scale or a fit uses (v5.13): spec.over "shown" = the plot's window; otherwise the
 *  whole curve — inside the desktop's time range on a time axis — narrowed by spec.from / spec.to (numbers or
 *  variables). */
export function overRange(s, spec, shown = null) {
  if (spec?.over === "shown" && shown) return shown;
  let a = -Infinity, b = Infinity;
  if (s.xaxis === "time") { const w = timeInfo(); if (w.limited && !w.empty) { a = w.a; b = w.b; } }
  return [num1(spec?.from, a), num1(spec?.to, b)];
}
/** A function line y = f(x) (v5.13, human 2026-10-06: "plotting analytic functions … a quadratic to see how it fits
 *  data"): sampled across the x window. Names: x, t (the slider's time), number / measured variables (a list gives
 *  one curve per value: `sub`), and the numbers of the line's dataset config (if it has a dataset). */
export function fnCurve(s, line, sub, range) {
  const run = runOf(line.run), conf = (run && store.runs[run]?.conf) || {};
  let f;
  try { f = compileFunction(line.fn, conf, n => ["number", "measured", "config", "fit"].includes(S.vars?.[n]?.type)).f; }
  catch (e) { return { error: `y = ${line.fn}: ${e.message}` }; }
  const V = n => (sub && sub.fnvar === n ? sub.value : Number(numOf("$" + n)));
  let [x0, x1] = range;
  if (!isFinite(x0) || !isFinite(x1)) [x0, x1] = [0, 1];
  if (x0 === x1) [x0, x1] = [x0 - 1, x1 + 1];
  const lg = s.logx && x0 > 0 && x1 > 0, n = 400, xs = new Float64Array(n), ys = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const x = lg ? x0 * Math.pow(x1 / x0, j / (n - 1)) : x0 + ((x1 - x0) * j) / (n - 1);
    let y;
    try { y = f(x, S.t, V); } catch { y = NaN; }
    xs[j] = x; ys[j] = s.abs ? Math.abs(y) : y;
  }
  const name = `y = ${line.fn}`, subLabel = sub ? `${sub.fnvar} = ${R.fmt(sub.value)}` : null;
  return { curve: { line, src: null, isFn: true, xs, ys, label: [name, subLabel].filter(Boolean).join(" · "), sub, subLabel,
    keyed: [["q", name], ...(sub ? [["fn:" + sub.fnvar, subLabel]] : [])], listKey: sub ? "fn:" + sub.fnvar : null } };
}
// ---- analytic lines (v7) -----------------------------------------------------------------------------------------
const AN_MAX = 60;                                       // curves one analytic line may draw (combinations of lists)
/** y at x of a curve given at xs (linear; NaN outside; xs ascending or descending). */
function interpAt(xs, ys, x) {
  const n = xs.length;
  if (!n) return NaN;
  const asc = xs[n - 1] >= xs[0], lo = asc ? xs[0] : xs[n - 1], hi = asc ? xs[n - 1] : xs[0];
  if (!(x >= lo && x <= hi)) return NaN;
  let a = 0, b = n - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if ((xs[m] <= x) === asc) a = m; else b = m; }
  const d = xs[b] - xs[a];
  return d === 0 ? ys[a] : ys[a] + (ys[b] - ys[a]) * (x - xs[a]) / d;
}
/** An analytic line's curve (v7). Each {parameter} is filled per its binding (anBindings): the x axis; a number or
 *  variable (a list: `sub` holds this curve's values); a config number; the slider's time; or a datatype of the line's
 *  dataset, read along the x axis (at the slider's time, or at {t} / {time} when that is a value) and at the values of
 *  the parameters named like its other dims ({r_max} …; the middle value when there is none). A datatype without the
 *  x axis gives one number. The curve's x values are those of its first datatype, else 400 points across the window. */
export async function analyticCurve(s, line, sub, range, multiRun = false) {
  const def = anDef(line);
  if (def.error) return { error: `${line.an}: ${def.error}` };
  const run = runOf(line.run), b = anBindings(line, s.xaxis), scal = {}, data = [];
  // v8.8: a quantity / config parameter may come from its own dataset (binding.run), else the line's
  const runOfB = x => (x.run !== undefined && x.run !== null ? x.run : line.run), used = new Set();
  let follows = null, usesRun = false;
  const err = m => ({ error: `${def.label}: ${m}` });
  for (const p of def.params) {                          // numbers first: datatypes are read where they say
    const x = b[p];
    if (x.mode === "value") {
      // v8.10: a fit variable gives its value for the parameter's dataset (its menu, else the line's)
      const prev = setRunContext(runOfB(x));
      const v = isRef(x.value) && sub?.an && x.value in sub.an ? sub.an[x.value] : Number(numOf(x.value));
      setRunContext(prev);
      if (varOf(x.value)?.type === "fit") { usesRun = true; used.add(runOf(runOfB(x))); }
      if (x.value === null || x.value === undefined || x.value === "" || !isFinite(v)) return err(`give {${p}} a value (click the line in the legend)`);
      scal[p] = v;
    } else if (x.mode === "conf") {
      const r = runOf(runOfB(x)), v = r && store.runs[r]?.conf?.[x.key ?? p];
      if (typeof v !== "number") return err(`${r ?? "no dataset"} has no config number ${x.key ?? p}`);
      scal[p] = v; usesRun = true; used.add(r);
    } else if (x.mode === "time") scal[p] = S.t;
  }
  const tParam = ["t", "time"].find(p => b[p]?.mode === "value"), tAt = tParam ? scal[tParam] : null;
  for (const p of def.params) {
    if (b[p].mode !== "data") continue;
    usesRun = true;
    const brun = runOfB(b[p]), src = srcOf(brun, b[p].q);
    used.add(runOf(brun));
    if (!src) return err(`${b[p].q} is not cached for ${runOf(brun) ?? "the dataset"}`);
    const fit = fitAxis(src, s.xaxis), picks = {};
    for (const d of src.spaceDims) {                     // its other dims: from the parameter named like them
      if (fit && d === fit.dim) continue;
      const ch = coordChoices(src, d), q = def.params.find(pp => pp in scal && ch.some(c => c[0] === pp));
      if (!q) continue;
      const c = ch.find(x => x[0] === q), i = indexer(c[2])(scal[q]);
      if (i < 0) return err(`${q} = ${R.fmt(scal[q])} is outside ${src.label}`);
      picks[d] = ch[0][2][i];
      scal[q] = c[2][i];          // the formula uses the value the data was read at (the nearest stored field line)
    }
    if (fit) {
      const r = await lineCurve(s, { run: brun, q: b[p].q, picks, pickAs: {}, timeMode: tAt !== null ? "fixed" : "follow", fixedTime: tAt, avg: line.avg }, false, null);
      if (r.error) return err(r.error);
      data.push({ p, xs: r.curve.xs, ys: r.curve.ys });
      follows = follows || r.follows;
    } else {                                             // no x axis in it: one number (at the time and the picks)
      const fr = await src.frame(src.hasTime ? src.indexAt(tAt ?? S.t) : 0);
      let off = 0;
      src.spaceDims.forEach((d, k) => { off += pickIndex(src, d, picks[d]) * src.strides[k]; });
      scal[p] = fr[off];
    }
  }
  let xs;
  if (data.length) xs = data[0].xs;
  else {
    let [x0, x1] = range;
    if (!isFinite(x0) || !isFinite(x1)) [x0, x1] = [0, 1];
    if (x0 === x1) [x0, x1] = [x0 - 1, x1 + 1];
    const lg = s.logx && x0 > 0 && x1 > 0, n = 400;
    xs = new Float64Array(n);
    for (let j = 0; j < n; j++) xs[j] = lg ? x0 * Math.pow(x1 / x0, j / (n - 1)) : x0 + ((x1 - x0) * j) / (n - 1);
  }
  const cols = def.params.map(p => data.find(d => d.p === p) || null), P = new Array(def.params.length), ys = new Float64Array(xs.length);
  for (let j = 0; j < xs.length; j++) {
    def.params.forEach((p, k) => {
      const d = cols[k];
      P[k] = b[p].mode === "x" ? xs[j] : d ? (d.xs === xs ? d.ys[j] : interpAt(d.xs, d.ys, xs[j])) : scal[p];
    });
    let y;
    try { y = def.f(P); } catch { y = NaN; }
    ys[j] = s.abs ? Math.abs(y) : y;
  }
  const subLabel = sub ? sub.label : null, runs = [...used].filter(Boolean).join(" / ") || run;
  // v8.8: the values typed for its parameters are keyed too, so two lines of one function that differ only there are
  // told apart in the legend ("parab · a = 2"); values that every curve shares stay out (compact legend)
  const vals = def.params.filter(p => b[p].mode === "value" && !(sub?.an && isRef(b[p].value) && b[p].value in sub.an)).map(p => [`p:${p}`, `${p} = ${R.fmt(scal[p])}`]);
  const keyed = [["q", def.label], ...(multiRun && usesRun ? [["run", runs]] : []), ...vals, ...(sub ? [["an", subLabel]] : [])];
  return { curve: { line, src: null, isFn: true, isAn: true, xs, ys, label: [def.label, multiRun && usesRun ? runs : null, subLabel].filter(Boolean).join(" · "),
    sub, subLabel, keyed, listKey: sub ? "an" : null }, follows };
}

/** One line -> one curve {xs, ys, label}. Its dataset and picks may follow variables (v5). `sub` = one value of a
 *  list variable for dim sub.dim, read in that dim's shown coordinate (r_max …). */
export async function lineCurve(s, line, multiRun, sub = null) {
  if (isAn(line)) return analyticCurve(s, line, sub, s.view ? [s.view.x0, s.view.x1] : axisExtent(s.xaxis, s.logx), multiRun);
  if (isFn(line)) return fnCurve(s, line, sub, s.view ? [s.view.x0, s.view.x1] : axisExtent(s.xaxis, s.logx));
  const run = runOf(line.run), src = srcOf(line.run, line.q);
  if (!src) return { error: run ? `${line.q} is not cached for ${run}: compute it in the data manager (🗂 data), then ⟳ refresh data` : `variable ${line.run.slice(1)} is missing` };
  const fit = fitAxis(src, s.xaxis);
  if (!fit) return { error: `${src.label} (${run}) has no ${s.xaxis} axis` };
  const sd = src.spaceDims, xs = fit.values;
  let tFixed = 0;
  const ft = sub && sub.time !== undefined ? sub.time : numOf(line.fixedTime);
  if (src.hasTime && fit.dim !== "time") tFixed = line.timeMode === "fixed" ? src.indexAt(isFinite(ft) && ft !== null ? ft : src.times.at(-1)) : src.indexAt(S.t);
  // v5.14: "mean over" a time interval (profiles): every frame in it, trapezoid weights in t; empty from / to = the
  // desktop's time range (or all times)
  const timeMean = src.hasTime && fit.dim !== "time" && line.timeMode === "mean";
  // v5.13 (human 2026-10-06: "average over +-2 frames"): a profile is the mean of the frames tFixed - N … tFixed + N;
  // a time series gets a running mean over ±N points. The line's own N, else the panel's.
  const N = src.hasTime && !timeMean ? Math.max(0, Math.round(num1(line.avg ?? s.avg, 0))) : 0;
  let need = fit.dim === "time" ? [...Array(src.nFrames).keys()] : [], fw = null;
  const frames = new Map();
  if (timeMean) {
    const w = timeInfo(), lim = w.limited && !w.empty;
    need = rangeIdx(src.times, num1(line.timeFrom, lim ? w.a : -Infinity), num1(line.timeTo, lim ? w.b : Infinity));
    if (!need.length) return { error: `${src.label} (${run}): no times in the mean's interval` };
    fw = trapzWeights(src.times, need);
  } else if (fit.dim !== "time") for (let i = Math.max(0, tFixed - N); i <= Math.min(src.nFrames - 1, tFixed + N); i++) need.push(i);
  await Promise.all(need.map(async i => frames.set(i, await src.frame(i))));
  let base = 0, subLabel = null;
  const parts = [], keyed = [["q", src.label], ["run", run]];       // label parts by kind (compact legend, v5.9)
  const avgDims = [];                                     // v5.14: dims averaged instead of picked
  for (let k = 0; k < sd.length; k++) {
    const d = sd[k];
    if (d === fit.dim) continue;
    const as = pickCoord(src, d, line.pickAs?.[d]), p = line.picks?.[d];
    if (isMeanPick(p) && !(sub && sub.dim === d)) {
      const name = as[1].replace(/ \[.*\]$/, ""), idx = rangeIdx(as[2], num1(p.from, -Infinity), num1(p.to, Infinity));
      if (!idx.length) return { error: `${src.label} (${run}): no ${name} values in the mean's range` };
      avgDims.push({ stride: src.strides[k], idx, w: trapzWeights(as[2], idx) });
      const part = `mean over ${name}` + (p.from != null || p.to != null ? ` ${R.fmt(as[2][idx[0]])}–${R.fmt(as[2][idx.at(-1)])}` : "");
      parts.push(part); keyed.push(["d:" + d, part]);
      continue;
    }
    let i;
    if (sub && sub.dim !== undefined && d === sub.dim) {
      i = indexer(as[2])(sub.value);
      if (i < 0) return { error: `${as[1].replace(/ \[.*\]$/, "")} = ${R.fmt(sub.value)} is outside ${src.label}` };
    } else i = pickIndex(src, d, line.picks?.[d], line.pickAs?.[d]);
    base += i * src.strides[k];
    const part = `${as[1].replace(/ \[.*\]$/, "")} = ${R.fmt(as[2][i])}`;
    parts.push(part); keyed.push(["d:" + d, part]);
    if (sub && sub.dim !== undefined && d === sub.dim) subLabel = part;
  }
  const sx = fit.dim === "time" ? 0 : src.strides[sd.indexOf(fit.dim)], combos = avgOffsets(avgDims);
  const at = (arr, off) => {                              // a value, or the weighted mean over the averaged dims
    if (!arr) return NaN;
    if (!combos) return arr[off];
    let sum = 0, W = 0;
    for (const c of combos) { const v = arr[off + c.off]; if (Number.isFinite(v)) { sum += c.w * v; W += c.w; } }
    return W ? sum / W : NaN;
  };
  let ys = new Float64Array(xs.length);
  for (let j = 0; j < xs.length; j++) {
    if (fit.dim === "time") { ys[j] = at(frames.get(j), base); continue; }
    let sum = 0, W = 0;
    need.forEach((i, q) => { const v = at(frames.get(i), base + j * sx), w = fw ? fw[q] : 1; if (Number.isFinite(v)) { sum += w * v; W += w; } });
    ys[j] = W ? sum / W : NaN;
  }
  if (fit.dim === "time" && N > 0) ys = runningMean(ys, N);
  if (s.abs) ys = ys.map(Math.abs);
  if (N > 0) { parts.push(`±${N}-frame mean`); keyed.push(["avg", parts.at(-1)]); }
  if (timeMean) { parts.push(`mean over t ${R.fmt(src.times[need[0]])}–${R.fmt(src.times[need.at(-1)])}`); keyed.push(["t", parts.at(-1)]); }
  if (src.hasTime && fit.dim !== "time" && line.timeMode === "fixed") {
    parts.push(`t = ${R.fmt(src.times[tFixed])}`); keyed.push(["t", parts.at(-1)]);
    if (sub && sub.time !== undefined) subLabel = parts.at(-1);
  }
  const label = [src.label, multiRun ? run : null, ...parts].filter(Boolean).join(" · ");
  return { curve: { line, src, xs, ys, label, sub, subLabel, keyed, listKey: sub ? (sub.dim !== undefined ? "d:" + sub.dim : "t") : null }, follows: src.hasTime && fit.dim !== "time" && line.timeMode !== "fixed" && !timeMean ? { src, tFixed } : null };
}

// ---- scaling (v5.5, human 2026-10-05: "twist_angle / max drive_angle so I can compare shapes of different field
// lines"). spec = {mode: "none" | "max" | "ref" | "at" | "num", q, at, value}; a line's own spec, else the panel's.
export const scaleOf = (s, line) => (line.scale !== undefined ? line.scale : s.scale) || null;
// v5.13: also "mean" = ÷ its own mean (over the whole curve, inside the time range on a time axis; spec.from / to)
const maxAbs = ys => { let m = 0; for (const y of ys) if (isFinite(y) && Math.abs(y) > m) m = Math.abs(y); return m; };
/** Divide each curve by its scale; a "ref" scale uses the same line (dataset, field line / time value) with another
 *  datatype, e.g. the drive twist of that very field line. Returns error texts. */
export async function applyScales(s, curves) {
  const errors = [], zero = [];
  await Promise.all(curves.map(async c => {
    const spec = scaleOf(s, c.line);
    if (!spec || spec.mode === "none") return;
    let div = NaN, note = "";
    if (spec.mode === "max") { div = maxAbs(c.ys); note = "÷ max"; }
    else if (spec.mode === "mean") { const [a, b] = overRange(s, spec); div = meanOf(c.xs, c.ys, a, b); note = "÷ mean"; }   // v5.13
    else if (spec.mode === "ref" && c.isFn) { errors.push("scale ÷ max of another quantity: only for recorded lines"); return; }
    else if (spec.mode === "ref") {
      const r = await lineCurve(s, { ...c.line, q: spec.q, label: null }, false, c.sub);
      if (r.curve) { div = maxAbs(r.curve.ys); note = `÷ max ${r.curve.src.label}`; } else { errors.push(`scale: ${r.error}`); return; }
    } else if (spec.mode === "at") {
      const x = numOf(spec.at), j = isFinite(x) ? indexer(c.xs)(x) : -1;
      div = j >= 0 ? c.ys[j] : NaN; note = `÷ value at ${R.fmt(x)}`;
    } else if (spec.mode === "num") { div = Number(numOf(spec.value)); note = `÷ ${R.fmt(div)}`; }
    if (!(isFinite(div) && div !== 0)) { c.scaleNote = "(not scaled: ÷0)"; c.label += " (not scaled: ÷0)"; zero.push(c); return; }
    c.ys = c.ys.map(y => y / div);
    c.scaleNote = note; c.label += ` ${note}`;
  }));
  // e.g. a field line outside the driven band has no drive to divide by: one short message, curves left as they are
  if (zero.length) errors.push(`${zero.length} curve${zero.length > 1 ? "s" : ""} not scaled (the scale is 0 there, e.g. no drive on that field line)`);
  return errors;
}

// ---- compact legend (v5.9, human 2026-10-05: "how do I make the legend labels not auto clunky?") -------------------
/** A line's own label as typed, with {name} variables filled in and {v} = this curve's list value (v5.10: nothing is
 *  appended automatically; without a curve, {v} and the separator before it are dropped). null = no own label. */
function ownLabel(l, c) {
  if (l.label === null || l.label === undefined) return null;
  const v = c?.sub ? R.fmt(c.sub.value ?? c.sub.time) : null;
  const t = v !== null ? String(l.label).replace(/\{v\}/g, v) : String(l.label).replace(/\s*[·:=,-]?\s*\{v\}/g, "");
  return subVars(t);                                     // no scale note: that is the y axis label's job
}
/** Leading words shared by all strings ("twist angle (measured)", "twist angle (drive)" -> "twist angle "). */
function commonWords(strs) {
  const w = strs.map(s => s.split(" "));
  let n = 0;
  while (w.every(x => x.length > n + 1 && x[n] === w[0][n])) n++;
  return n ? w[0].slice(0, n).join(" ") + " " : "";
}
/** Give each curve .compact = only the label parts that differ between the curves; return the common parts. */
function compactLabels(curves) {
  const vals = new Map();
  for (const c of curves) for (const [k, v] of c.keyed) { if (!vals.has(k)) vals.set(k, new Set()); vals.get(k).add(v); }
  const varies = k => vals.get(k).size > 1 || curves.some(c => !c.isFn && !c.keyed.some(([kk]) => kk === k));
  let short = v => v;
  if (vals.has("q") && varies("q")) {
    const pre = commonWords([...vals.get("q")]);
    if (pre) short = v => v.slice(pre.length).replace(/^\(|\)$/g, "") || v;
  }
  // scale notes: only a curve left unscaled, or scales that differ between lines, need saying in the legend
  const real = new Set(curves.map(c => c.scaleNote).filter(n => n && !n.startsWith("(not scaled")));
  for (const c of curves) {
    c.varying = c.keyed.filter(([k]) => varies(k)).map(([k, v]) => [k, k === "q" ? short(v) : v]);
    const say = c.scaleNote && (c.scaleNote.startsWith("(not scaled") || real.size > 1);
    c.compact = (c.varying.map(x => x[1]).join(" · ") || c.keyed[0][1]) + (say ? ` ${c.scaleNote}` : "");
  }
  // a scale shared by every curve belongs to the y axis label, not the legend (human 2026-10-05: "the axis label
  // already contains that information, the label is only to differentiate different lines")
  return [...vals.keys()].filter(k => !varies(k)).map(k => [...vals.get(k)][0]);
}

/** Per-step sources a 1D panel follows (for the prefetcher). */
export function followSources1D(panel) {
  const s = eff(panel), out = [];
  for (const l of s.lines || []) {
    if (l.visible === false) continue;
    if (isAn(l)) {                                       // v7: the datatypes an analytic line reads at the slider's time
      for (const b of Object.values(anBindings(l, s.xaxis))) {
        const src = b.mode === "data" ? srcOf(b.run ?? l.run, b.q) : null, fit = fitAxis(src, s.xaxis);
        if (src && fit && src.hasTime && fit.dim !== "time") out.push(src);
      }
      continue;
    }
    const src = srcOf(l.run, l.q), fit = fitAxis(src, s.xaxis);
    if (src && fit && src.hasTime && fit.dim !== "time" && l.timeMode !== "fixed" && l.timeMode !== "mean") out.push(src);
  }
  return out;
}

export const margins1D = fig => { const m = R.axisMargins(); return { l: fig?.hideY ? 8 : m.l, r: 16, t: m.t, b: fig?.hideX ? 8 : m.b }; };

export async function render1D(members) {
  // v8.7: a plot drawn scaled (focus mode) draws its canvas at that scale too (sharp): its own pixel density
  const dpr0 = (window.devicePixelRatio || 1) * (window.aptvisZoom || 1), dprOf = sp => dpr0 * (sp?.renderScale || 1);
  let dpr = dpr0;
  const items = [];
  for (const { panel, L: sp } of members) {
    dpr = dprOf(sp);
    setRunContext(panelRun(eff(panel), "1d"));                     // v8.10: fit variables are this plot's dataset's
    const s = resolved(eff(panel)), lines = s.lines || [];          // numbers that follow variables, resolved
    const multiRun = new Set(lines.filter(l => !isFn(l) || isAn(l)).map(l => runOf(l.run))).size > 1;
    // slots: one per curve to draw (a list line gives several), hidden lines included for the legend
    const slots = [];
    for (const l of lines) for (const sub of expansions(l, s.xaxis)) slots.push({ l, sub, key: sub ? `${l.id}:${sub.k}` : String(l.id) });
    const jobs = slots.filter(x => x.l.visible !== false);
    // data lines first; function lines (v5.13) are then sampled across the x window those give (or the axis' data)
    const res = await Promise.all(jobs.map(x => (isFn(x.l) ? null : lineCurve(s, x.l, multiRun, x.sub))));
    const range = xRangeOf(s, res.filter(r => r?.curve).map(r => r.curve));
    await Promise.all(jobs.map(async (x, j) => {
      if (isAn(x.l)) res[j] = await analyticCurve(s, x.l, x.sub, range, multiRun);                  // v7
      else if (isFn(x.l)) { setRunContext(panelRun(s, "1d")); res[j] = fnCurve(s, x.l, x.sub, range); }
    }));
    res.forEach((r, j) => { if (r.curve) r.curve.key = jobs[j].key; });
    const curves = res.map(r => r.curve).filter(Boolean);
    const errors = [...new Set([...res.filter(r => r.error).map(r => r.error), ...(await applyScales(s, curves))])];
    // v5.14 (human 2026-10-06: "mean along the given axis … mean along s/smax"): a mean tool along another axis than x
    // draws, for each curve, the same line averaged over that axis (dashed, in the curve's colour)
    const toolCurves = [];
    for (const t of s.tools || []) {
      if (!t.visible || t.type !== "mean" || !t.along) continue;
      const done = new Set();
      for (const c of curves) {
        if (c.isFn || (t.line != null && c.line.id !== t.line) || !c.src.dims.includes(t.along) || fitAxis(c.src, s.xaxis)?.dim === t.along) continue;
        const sub = c.sub && c.sub.dim === t.along ? null : c.sub, key = `${c.line.id}:${sub ? sub.k : ""}`;
        if (done.has(key)) continue;
        done.add(key);
        const l2 = t.along === "time" ? { ...c.line, timeMode: "mean", timeFrom: t.from ?? null, timeTo: t.to ?? null, avg: 0 }
          : { ...c.line, picks: { ...(c.line.picks || {}), [t.along]: { mean: true, from: t.from ?? null, to: t.to ?? null } } };
        const r = await lineCurve(s, l2, multiRun, sub);
        if (r.error) { if (!errors.includes(`mean: ${r.error}`)) errors.push(`mean: ${r.error}`); continue; }
        await applyScales(s, [r.curve]);
        toolCurves.push({ tid: t.id, parent: c, curve: r.curve });
      }
    }
    items.push({ panel, sp, s, lines, slots, curves, errors, toolCurves, follows: res.find(r => r.follows)?.follows, followSrcs: [...new Set(res.filter(r => r.follows).map(r => r.follows.src))] });
  }
  // shared y range (linked panels with identical y settings)
  const groups = new Map();
  for (const it of items) {
    const s = it.s, [x0, x1] = xRangeOf(s, it.curves.filter(c => !c.isFn));
    it.x0 = x0; it.x1 = x1;
    let y0 = Infinity, y1 = -Infinity;
    // function lines are overlays: the automatic y range follows the data, and grows to show a function only up to
    // one data height beyond it (a steep formula can't squash the data); a panel of functions only fits them
    const fitY = it.curves.some(c => !c.isFn) ? it.curves.filter(c => !c.isFn) : it.curves;
    const take = (c, lo = -Infinity, hi = Infinity) => {
      for (let j = 0; j < c.xs.length; j++) {
        const x = c.xs[j], y = c.ys[j];
        if (x < Math.min(x0, x1) || x > Math.max(x0, x1) || !isFinite(y) || y < lo || y > hi || (s.logy && y <= 0)) continue;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    };
    for (const c of fitY) take(c);
    for (const o of it.toolCurves) take(o.curve);
    if (fitY.length < it.curves.length && isFinite(y0)) {
      const span = y1 - y0 || Math.abs(y1) || 1, lo = y0 - span, hi = y1 + span;
      for (const c of it.curves) if (c.isFn) take(c, lo, hi);
    }
    it.y0 = y0; it.y1 = y1;
    const g = JSON.stringify([s.xaxis, s.ykind, s.logy, s.abs, s.ylim, s.ymin, s.ymax, s.yview, s.scale ?? null, !!s.ysym]);
    if (!groups.has(g)) groups.set(g, []); groups.get(g).push(it);
  }
  for (const mem of groups.values()) {
    let y0 = Math.min(...mem.map(m => m.y0)), y1 = Math.max(...mem.map(m => m.y1));
    const s = mem[0].s;
    if (!isFinite(y0)) { y0 = s.logy ? 1e-3 : 0; y1 = 1; }
    if (s.logy) { y0 /= 1.3; y1 *= 1.3; } else { const pad = (y1 - y0) * 0.05 || Math.abs(y1) * 0.05 || 1; y0 -= pad; y1 += pad; }
    if (s.yview) { y0 = s.yview.y0; y1 = s.yview.y1; }
    if (s.ylim === "manual") { y0 = s.ymin ?? y0; y1 = s.ymax ?? y1; }
    if (s.ysym && !s.logy) { const h = Math.max(Math.abs(y0), Math.abs(y1)); y0 = -h; y1 = h; }   // ± (v5.12)
    for (const m of mem) { m.Y0 = y0; m.Y1 = y1; }
  }
  let redo = false;                                     // an outside legend changed width: draw once more
  for (const it of items) {
    const { panel, sp, s, lines, slots, curves } = it;
    dpr = dprOf(sp);
    R.useStyle(s.fonts);                                  // v8.9.6: this plot's own text sizes
    setRunContext(panelRun(s, "1d"));                     // v8.10: {name} of a fit variable = this plot's dataset's
    const fig = sp.fig, m = margins1D(fig), M = { l: m.l * dpr, r: m.r * dpr, t: m.t * dpr, b: m.b * dpr };
    const thumb = !!sp.root?.closest?.(".thumb");          // v8.6: thumbnails (focus mode) are drawn without a legend
    const outside = !thumb && s.legendPos === "outside" && (s.legend || "compact") !== "off" && lines.length > 0;
    if (outside) M.r += ((sp.legendW ?? 120) + 8) * dpr;     // v6.3: the legend's width, measured at the last draw
    sp.renderedW = sp.wrap.clientWidth;
    const cssW = Math.max(120, sp.wrap.clientWidth - (fig ? 0 : 2)), cw = Math.round(cssW * dpr);
    // in a figure all plot areas get the same size (from the figure's cell width), so rows and columns line up
    const refW = (fig ? fig.refW : cssW) * dpr;
    const ch = Math.round(Math.max(60 * dpr, refW * (s.aspect || 0.6) - (26 + 46) * dpr) + M.t + M.b);
    if (sp.canvas.width !== cw || sp.canvas.height !== ch) { sp.canvas.width = cw; sp.canvas.height = ch; }
    sp.canvas.style.height = ch / dpr + "px"; sp.canvas.style.width = cw / dpr + "px";   // v8.9.8: shown at the size drawn (no stretch while a resize waits for this draw)
    const ctx = sp.canvas.getContext("2d");
    ctx.fillStyle = R.THEME.bg; ctx.fillRect(0, 0, cw, ch);
    const plot = { x: Math.round(M.l), y: Math.round(M.t), w: Math.round(cw - M.l - M.r), h: Math.round(ch - M.t - M.b) };
    let x0 = it.x0, x1 = it.x1;
    if (!isFinite(x0)) { x0 = 0; x1 = 1; }
    const ax = R.axis(x0, x1, plot.x, plot.x + plot.w, s.logx), ay = R.axis(it.Y1, it.Y0, plot.y, plot.y + plot.h, s.logy);
    ctx.save(); ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.w, plot.h); ctx.clip();
    if (it.Y0 < 0 && it.Y1 > 0 && !s.logy) { ctx.strokeStyle = R.THEME.zero; ctx.lineWidth = dpr; ctx.beginPath(); ctx.moveTo(plot.x, ay.to(0)); ctx.lineTo(plot.x + plot.w, ay.to(0)); ctx.stroke(); }
    // colours (v5.4, human 2026-10-05: "lists correlated with given colours"): a list line takes the colour of
    // each VALUE from its list variable, the same in every line and panel, and lines differ by line style;
    // otherwise a set colour (shaded per value if the line opted out), else the next free series colour
    const listOfLine = l => varOf((expansions(l, s.xaxis)[0] || {}).ref);
    let maxList = 0;
    for (const x of slots) if (followsListColors(x.l, x.sub)) maxList = Math.max(maxList, x.sub.n);
    const autoColor = new Map();
    let nextAuto = maxList;
    for (const x of slots) if (!followsListColors(x.l, x.sub) && !x.l.color) autoColor.set(x.key, R.SERIES_COLORS[nextAuto++ % 10]);
    const colorOfSlot = (l, sub, key) => (followsListColors(l, sub) ? listColor(listOfLine(l), sub.k)
      : l.color ? (sub ? R.shade(l.color, sub.k, sub.n) : l.color) : autoColor.get(key));
    const colorOf = l => { const x = slots.find(y => y.l === l); return x ? colorOfSlot(l, x.sub, x.key) : (l.color || R.SERIES_COLORS[0]); };
    // two lines following the same list with the same line style would look identical: the later one gets the
    // next free style, saved (so the legend editor shows what is drawn)
    const styles = new Map();
    let restyled = false;
    for (const l of lines) {
      const sub = expansions(l, s.xaxis)[0];
      if (!followsListColors(l, sub)) continue;
      const name = String(sub.ref), used = styles.get(name) || new Set(), d = l.dash || "solid";
      if (used.has(d)) { const free = Object.keys(R.DASHES).find(x => !used.has(x)); if (free) { l.dash = free; restyled = true; } }
      used.add(l.dash || "solid"); styles.set(name, used);
    }
    if (restyled) onAutoChange?.();
    const byKey = new Map(curves.map(c => [c.key, c]));
    for (const c of curves) {
      c.display = ownLabel(c.line, c) ?? c.label;
      R.drawPolyline(ctx, c.xs, c.ys, ax, ay, colorOfSlot(c.line, c.sub, c.key), num1(c.line.width, 1.6) * dpr, c.line.dash || "solid", dpr);
    }
    ctx.restore();
    compactLabels(curves);                                // short curve names for the fit formulas
    const info = [], win = [Math.min(x0, x1), Math.max(x0, x1)];
    for (const t of s.tools || []) {
      if (!t.visible) continue;
      if (t.type === "mean" && t.along) {                 // v5.14: averaged along another axis
        ctx.save(); ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.w, plot.h); ctx.clip();
        for (const o of it.toolCurves.filter(o => o.tid === t.id))
          R.drawPolyline(ctx, o.curve.xs, o.curve.ys, ax, ay, t.curveColors !== false ? colorOfSlot(o.parent.line, o.parent.sub, o.parent.key) : t.color, num1(t.width, 1.2) * dpr, t.dash || "dashed", dpr);
        ctx.restore();
        continue;
      }
      if (t.type === "mean" || t.type === "fit") {        // v5.13: one per curve of the chosen line(s), on the curves as drawn
        const mine = curves.filter(c => t.line == null || c.line.id === t.line).filter(c => t.type === "mean" || !c.isFn);
        const [a, b] = overRange(s, t, win), oneLine = new Set(mine.map(c => c.line.id)).size === 1;
        const tag = c => (mine.length < 2 ? "" : `${(oneLine && c.subLabel) || (ownLabel(c.line, c) ?? c.compact)}: `);   // what tells the fits apart
        for (const c of mine) {
          const col = t.curveColors !== false ? colorOfSlot(c.line, c.sub, c.key) : t.color;
          if (t.type === "mean") {
            const m = meanOf(c.xs, c.ys, a, b);
            R.drawRule(ctx, plot, ay, m, false, col, num1(t.width, 1.2), t.dash || "dashed", dpr);
            if (t.label) R.drawRuleLabel(ctx, plot, ay, m, false, col, subVars(t.label), dpr);
            continue;
          }
          const fr = fitCurve(c.xs, c.ys, t.model || "poly", num1(t.degree, 2), a, b, s.xaxis === "time" ? "t" : "x", { tau: t.expShow === "tau" });
          if (fr.error) { if (!it.errors.includes(`fit: ${fr.error}`)) it.errors.push(`fit: ${fr.error}`); continue; }
          const lo = Math.max(fr.x0, win[0]), hi = Math.min(fr.x1, win[1]), n = 200, lg = s.logx && lo > 0;
          const FX = new Float64Array(n), FY = new Float64Array(n);
          for (let j = 0; j < n; j++) { const x = lg ? lo * Math.pow(hi / lo, j / (n - 1)) : lo + ((hi - lo) * j) / (n - 1); FX[j] = x; FY[j] = fr.f(x); }
          ctx.save(); ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.w, plot.h); ctx.clip();
          R.drawPolyline(ctx, FX, FY, ax, ay, col, num1(t.width, 1.4) * dpr, t.dash || "dashed", dpr);
          ctx.restore();
          if (t.show !== false) info.push({ color: col, text: `${tag(c)}${fr.text}   R² = ${fr.r2.toFixed(3)}` });
        }
        continue;
      }
      if (t.type === "now" && s.xaxis === "time") R.drawRule(ctx, plot, ax, S.t, true, t.color, num1(t.width, 1), t.dash, dpr);
      if (t.type === "line") for (const [v, col] of toolRules(t)) {
        R.drawRule(ctx, plot, t.orient === "v" ? ax : ay, v, t.orient === "v", col, num1(t.width, 1.2), t.dash, dpr);
        R.drawRuleLabel(ctx, plot, t.orient === "v" ? ax : ay, v, t.orient === "v", col, subVars(t.label), dpr);
      }
    }
    R.drawNote(ctx, plot, [...new Set(it.followSrcs.map(src => outsideNote(src, S.t)).filter(Boolean))], dpr);   // v5.12: runs that ended
    R.drawInfo(ctx, plot, info, dpr);                     // v5.13: fit formulas
    const lab = s.labels || {}, units = curves.find(c => c.src)?.src.units;
    const auto = {
      title: panel.name || (s.ykind ? `${s.ykind} vs ${axisInfo(s.xaxis).label}` : "1D panel"),
      xlabel: axisLabel(s.xaxis),
      // the scale goes here: "|twist angle| ÷ max twist angle (drive)" when all curves share it, else "(scaled)"
      ylabel: (s.abs ? "|" : "") + (s.ykind || "value") + (s.abs ? "|" : "") + (() => {
        const real = new Set(curves.map(c => c.scaleNote).filter(n => n && !n.startsWith("(not scaled")));
        if (real.size === 1) return ` ${[...real][0]}`;
        return real.size ? " (scaled)" : units ? ` [${units}]` : "";
      })(),
    };
    if (it.follows) auto.title += ` · t = ${R.fmt(it.follows.src.times[it.follows.tFixed])}`;
    const hits = R.drawAxes(ctx, plot, ax, ay, {
      dpr, xlabel: subVars(lab.xlabel) ?? auto.xlabel, ylabel: subVars(lab.ylabel) ?? auto.ylabel, title: subVars(panel.title) ?? auto.title,
      edited: { xlabel: lab.xlabel != null, ylabel: lab.ylabel != null, title: panel.title != null },
      hideX: !!fig?.hideX, hideY: !!fig?.hideY,
    });
    // legend: every line (hidden ones greyed), always shown so lines can be edited from it
    // legend (v5.9): "compact" = only what differs between curves (common parts as a grey heading); lines that
    // follow one list with list colours get a two-part legend: one entry per VALUE (colour) + one per LINE (style)
    const mode = thumb ? "off" : s.legend || "compact", common = compactLabels(curves);
    const auto0 = (l, c) => c?.label ?? (isAn(l) ? anDef(l).label : isFn(l) ? `y = ${l.fn}` : `${l.q} · ${runOf(l.run)}`);
    const own = l => ownLabel(l, null);
    let entries, header = null;
    const listLines = lines.filter(l => followsListColors(l, expansions(l, s.xaxis)[0]));
    const refs = new Set(listLines.map(l => String(expansions(l, s.xaxis)[0].ref)));
    if (mode === "compact" && listLines.length && refs.size === 1 && slots.length > listLines.length + expansions(listLines[0], s.xaxis).length) {
      const l0 = listLines[0], firstCurve = l => curves.find(c => c.line === l);
      const values = expansions(l0, s.xaxis).map(sub => {
        const c = byKey.get(`${l0.id}:${sub.k}`);
        return { label: c?.subLabel ?? R.fmt(sub.value ?? sub.time), auto: auto0(l0, c), color: listColor(listOfLine(l0), sub.k), dash: "solid", width: 2, line: l0 };
      });
      const lineEntries = lines.map(l => {
        const c = firstCurve(l), lk = c?.listKey;
        const lab = own(l) ?? (c ? c.varying.filter(([k]) => k !== lk).map(x => x[1]).join(" · ") || c.keyed[0][1] : auto0(l, c));
        const inList = listLines.includes(l);
        return { label: lab, auto: auto0(l, c), color: l.visible === false || !c ? "#bbbbbb" : inList ? "#555555" : colorOf(l),
                 dash: l.dash || "solid", width: num1(l.width, 1.6), edited: l.label != null, line: l, sep: l === lines[0] };
      });
      entries = [...values, ...lineEntries];
    } else {
      // one line following a list: the values are the entries, the line's own label (if any) is the heading
      const single = mode === "compact" && lines.length === 1 && slots.length > 1;
      entries = slots.map(({ l, sub, key }) => {
        const c = byKey.get(key), o = ownLabel(l, c), hasV = /\{v\}/.test(l.label || "");
        let lab;
        if (o != null && (hasV || !sub)) lab = o;                                  // as typed ({v} filled in)
        else if (o != null) lab = single ? c?.subLabel : `${o} · ${c?.subLabel}`;   // must still tell the curves apart
        else lab = mode === "full" ? c?.label : single ? c?.subLabel : c?.compact;
        return { label: lab ?? auto0(l, c), auto: auto0(l, c), color: l.visible === false || !c ? "#bbbbbb" : colorOfSlot(l, sub, key),
                 dash: l.dash || "solid", width: num1(l.width, 1.6), edited: l.label != null, line: l };
      });
      if (single && own(lines[0]) != null && !/\{v\}/.test(lines[0].label || "")) header = [own(lines[0]), ...common.filter(x => !curves.some(c => c.subLabel === x))].join(" · ");
    }
    if (mode === "compact" && entries.length > 1 && common.length && header === null) header = common.join(" · ");
    for (const t of s.tools || []) if (t.visible && t.type === "mean" && t.along && it.toolCurves.some(o => o.tid === t.id))
      entries.push({ label: t.label ? subVars(t.label) : `mean over ${t.along === "time" ? "t" : axisInfo(t.along).label}`, color: "#555555",
        dash: t.dash || "dashed", width: num1(t.width, 1.2), sep: true, tool: t });
    for (const c of curves) if (c.line.label == null && mode === "compact") c.display = c.compact;
    hits.legend = mode === "off" ? [] : R.drawLegend(ctx, plot, entries, dpr, header, s.legendPos ?? null);
    if (outside && hits.legend.box && Math.abs(hits.legend.box.w / dpr - (sp.legendW ?? 120)) > 1) { sp.legendW = hits.legend.box.w / dpr; redo = true; }
    sp.last = { kind: "line", plot, ax, ay, curves, entries, hits, auto, s, colorOf, info, toolCurves: it.toolCurves, plotHcss: plot.h / dpr, refWcss: fig ? fig.refW : sp.wrap.clientWidth - 2 };
    sp.status.textContent = it.errors.length ? `⚠ ${it.errors.join("; ")}` : (lines.length ? "click the legend to edit a line (drag it to move it), the axes or their labels to set them" : "no lines yet — press “+ line” in the header");
    const nc = it.errors.map(m => /^(\S+) is not cached for ([^:\s]+)/.exec(m)).find(Boolean);
    if (nc) sp.status.append(" · ", dmLink(nc[1], nc[2]));
  }
  R.useStyle(); setRunContext(null);
  return redo;
}

// ---- interaction ---------------------------------------------------------------------------------------------
function devPos(c, e) { const b = c.getBoundingClientRect(), d = c.width / b.width; return [(e.clientX - b.left) * d, (e.clientY - b.top) * d]; }

const inside = (r, x, y) => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
function zoomRange(a0, a1, c, f, log) {
  const T = log ? Math.log10 : x => x, Ti = log ? x => 10 ** x : x => x;
  return [Ti(T(c) + (T(a0) - T(c)) * f), Ti(T(c) + (T(a1) - T(c)) * f)];
}

export function attach1D(panel, sp, api) {
  const c = sp.canvas, I = () => ctxPanel(panel);
  c.addEventListener("wheel", e => {
    const l = sp.last; if (!l) return;
    if (e.ctrlKey) return;                               // v8: Ctrl + wheel / pinch = panel size (app.js)
    const [x, y] = devPos(c, e); if (!inside(l.plot, x, y)) return;
    const f = wheelFactor(e, e.shiftKey);
    if (f === 1) return;
    e.preventDefault();
    if (e.shiftKey) {                                  // v8.1: the y range itself (as typing it), not a second "y zoom"
      const lo = Math.min(l.ay.v0, l.ay.v1), hi = Math.max(l.ay.v0, l.ay.v1);
      let [a, b] = zoomRange(lo, hi, l.ay.from(y), f, l.ay.log);
      if (I().get("ysym")) { const m = Math.max(Math.abs(a), Math.abs(b)); [a, b] = [-m, m]; }
      const c = I(); c.set("ylim", "manual"); c.set("ymin", a); c.set("ymax", b); c.set("yview", null);
    }
    else { const [a, b] = zoomRange(l.ax.v0, l.ax.v1, l.ax.from(x), f, l.ax.log); I().set("view", { x0: a, x1: b }); }
    api.changed(panel, false);
  }, { passive: false });
  let drag = null;
  c.addEventListener("mousedown", e => {
    if (!sp.last) return;
    const p = devPos(c, e), box = sp.last.hits.legend?.box;
    drag = { start: p, pos: p, x0: sp.last.ax.v0, x1: sp.last.ax.v1, y0: sp.last.ay.v0, y1: sp.last.ay.v1, moved: false,
      legend: box && inside(box, ...p) ? { dx: p[0] - box.x, dy: p[1] - box.y, w: box.w, h: box.h } : null };
  });
  window.addEventListener("mouseup", e => {      // (removed with the panel: sp.ac, v5.2)
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moved || !sp.last) return;
    const [x, y] = d.start, l = sp.last;
    const legend = (l.hits.legend || []).find(h => inside(h, x, y));
    if (legend) { const en = legend.entry; if (en.line) openEditLine(panel, en.line.id, e.clientX, e.clientY, api, l.colorOf(en.line), en.auto); return; }
    // v8: an axis's label or its numbers open that axis's settings (axis, range, log, label)
    if (inside(l.hits.xlabel, x, y) || inside(l.hits.xaxis, x, y)) return api.quick(panel, "x", e.clientX, e.clientY);
    if (inside(l.hits.ylabel, x, y) || inside(l.hits.yaxis, x, y)) return api.quick(panel, "y", e.clientX, e.clientY);
    if (inside(l.hits.title, x, y)) {
      const inp = el("input", { type: "text", size: 30, value: panel.title ?? l.auto.title });
      inp.addEventListener("input", () => { panel.title = inp.value === l.auto.title || inp.value === "" ? null : inp.value; api.changed(panel, false); });
      inp.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === "Escape") closePopover(); });
      popover(e.clientX, e.clientY, [el("div", { class: "pop-title" }, "title"), inp,
        el("div", { class: "pop-row" }, fontSize(I(), "title", () => api.changed(panel, false))),
        el("div", { class: "pop-row" }, el("button", { onclick: () => { panel.title = null; inp.value = l.auto.title; api.changed(panel, false); } }, "↺ automatic"), el("button", { onclick: closePopover }, "done"))]);
    }
  }, { signal: sp.ac?.signal });
  c.addEventListener("mousemove", e => {
    const l = sp.last; if (!l) return;
    const [x, y] = devPos(c, e);
    if (drag) {
      if (Math.hypot(x - drag.start[0], y - drag.start[1]) > 3) drag.moved = true;
      if (!drag.moved) return;
      if (drag.legend) { I().set("legendPos", legendDrop(l.plot, drag.legend, x, y, c.width / c.getBoundingClientRect().width)); api.changed(panel, false); return; }
      // v8.9.5: a drag moves the axes whose drag is on (x by default; y when chosen; both = like a map)
      const ic = I(), dx = ic.get("xdrag") !== false, dy = ic.get("ydrag") === true && !ic.get("ysym");
      if (!dx && !dy) return;
      const shift = (a, from, to, v0, v1) => { const k = a.log ? a.from(from) / a.from(to) : a.from(from) - a.from(to); return a.log ? [v0 * k, v1 * k] : [v0 + k, v1 + k]; };
      if (dx) { [drag.x0, drag.x1] = shift(l.ax, drag.pos[0], x, drag.x0, drag.x1); ic.set("view", { x0: drag.x0, x1: drag.x1 }); }
      if (dy) {
        [drag.y0, drag.y1] = shift(l.ay, drag.pos[1], y, drag.y0, drag.y1);
        ic.set("ylim", "manual"); ic.set("ymin", Math.min(drag.y0, drag.y1)); ic.set("ymax", Math.max(drag.y0, drag.y1)); ic.set("yview", null);
      }
      drag.pos = [x, y];
      api.changed(panel, false);
      return;
    }
    const overText = [l.hits.title, l.hits.xlabel, l.hits.ylabel, l.hits.xaxis, l.hits.yaxis, ...(l.hits.legend || [])].some(r => inside(r, x, y));
    const overLegend = inside(l.hits.legend?.box, x, y);
    c.style.cursor = overLegend ? "move" : overText ? "pointer" : "crosshair";
    if (overLegend) { sp.status.textContent = "click an entry to edit its line · drag to move the legend (it snaps to corners and edges; right of the plot = outside) · double-click: back to the top right"; return; }
    if (!inside(l.plot, x, y)) {
      sp.status.textContent = inside(l.hits.xaxis, x, y) || inside(l.hits.xlabel, x, y) ? "click: x axis, range, log, label"
        : inside(l.hits.yaxis, x, y) || inside(l.hits.ylabel, x, y) ? "click: y axis, range, log, label" : overText ? "click to edit" : "";
      return;
    }
    const X = l.ax.from(x);
    sp.status.textContent = `x = ${R.fmt(X)}   ` + l.curves.map(cv => {
      const j = indexer(cv.xs)(X);
      return `${cv.display ?? cv.label}: ${j >= 0 && isFinite(cv.ys[j]) ? cv.ys[j].toPrecision(4) : "—"}`;
    }).join("   ");
  });
  c.addEventListener("dblclick", e => {
    if (inside(sp.last?.hits.legend?.box, ...devPos(c, e))) { I().set("legendPos", null); api.changed(panel, false); return; }
    const ic = I(); ic.set("view", null); ic.set("yview", null); ic.set("ylim", "auto"); api.changed(panel, false);   // (v8.9.3: was `c`, which hid the canvas: every double-click threw)
  });
}

/** Where a dragged legend lands (v6.3): its box follows the mouse inside the plot, as fractions of the free space
 *  ({fx, fy}), snapping to the corners, edge middles and centre within 10 px; with the mouse right of the plot it
 *  goes outside. leg = {dx, dy, w, h}: where the box was grabbed and its size (device px); d = device px per CSS px. */
export function legendDrop(plot, leg, x, y, d) {
  if (x > plot.x + plot.w + 4 * d) return "outside";
  const pad = R.LEGEND_PAD * d, fw = Math.max(1, plot.w - leg.w - 2 * pad), fh = Math.max(1, plot.h - leg.h - 2 * pad);
  const snap = (f, free) => { for (const t of [0, 0.5, 1]) if (Math.abs(f - t) * free < 10 * d) return t; return Math.round(f * 1000) / 1000; };
  const clamp = v => Math.min(1, Math.max(0, v));
  return { fx: snap(clamp((x - leg.dx - plot.x - pad) / fw), fw), fy: snap(clamp((y - leg.dy - plot.y - pad) / fh), fh) };
}
/** The named legend positions of the settings menu (v6.3) and which one a stored position is. */
export const LEGEND_SPOTS = [["ur", "upper right", 1, 0], ["ul", "upper left", 0, 0], ["lr", "lower right", 1, 1], ["ll", "lower left", 0, 1],
  ["uc", "top centre", 0.5, 0], ["lc", "bottom centre", 0.5, 1], ["cl", "middle left", 0, 0.5], ["cr", "middle right", 1, 0.5], ["cc", "centre", 0.5, 0.5]];
export function legendSpot(pos) {
  if (pos === "outside") return "outside";
  const fx = pos?.fx ?? 1, fy = pos?.fy ?? 0, hit = LEGEND_SPOTS.find(([, , x, y]) => x === fx && y === fy);
  return hit ? hit[0] : "custom";
}
