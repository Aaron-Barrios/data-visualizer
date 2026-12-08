// measure.js — measured variables (v5, human 2026-10-05): a number read off a 1D panel's line at every frame
// (max, min, x at max, x at min, value at x), which tools and picks can follow by name. Values live in
// MEASURED (model.js); they are recomputed before each render, memoised per frame.
import { S, eff, numOf, indexer, MEASURED, MEASURED_REF, resolved, FITVALS, runNames } from "./model.js";
import { lineCurve, overRange, expansions, applyScales } from "./panel1d.js";
import { meanOf, fitCurve } from "./fit.js";

const memo = new Map();
export function clearMeasured() { memo.clear(); }

function lineOf(v) {
  const p = S.panels.find(q => q.id === v.panel);
  if (!p) return {};
  const s = resolved(eff(p));                             // windows that follow variables, as numbers
  return { s, line: (s.lines || []).find(l => l.id === v.line) };
}
/** One number per curve of the line (v5.15: a line following a list gives a list of values, one per curve). */
async function measureOne(v, s, line) {
  if (!line) return NaN;
  // v5.16 (human 2026-10-06: "choose any axis … mean j∥/B over s/smax and set that as a measured variable"): a mean
  // along another axis D than x averages the line over D (from / to in D's shown coordinate), like the mean tool's
  // curves, then reads that curve at x = at (empty: the slider's time on a time axis, otherwise its mean over x)
  const D = v.op === "mean" && v.along ? v.along : null;
  const l2 = !D ? line : D === "time" ? { ...line, timeMode: "mean", timeFrom: v.from ?? null, timeTo: v.to ?? null, avg: 0 }
    : { ...line, picks: { ...(line.picks || {}), [D]: { mean: true, from: v.from ?? null, to: v.to ?? null } } };
  let subs = expansions(line, s.xaxis);
  if (D && subs[0]?.dim === D) subs = [null];             // averaging over the list's own axis: one value
  MEASURED_REF.set(v.name, subs[0]?.ref ?? null);
  const out = [];
  for (const sub of subs) {
    const r = await lineCurve(s, l2, false, sub);
    out.push(r.curve ? valueOf(v, s, r.curve, D) : NaN);
  }
  return out.length > 1 ? out : out[0];
}
function valueOf(v, s, curve, D = null) {
  const { xs, ys } = curve;
  if (D) {
    const x = v.at !== null && v.at !== undefined ? numOf(v.at) : s.xaxis === "time" ? S.t : null;
    if (x === null) return meanOf(xs, ys);
    const j = isFinite(x) ? indexer(xs)(x) : -1;
    return j >= 0 ? ys[j] : NaN;
  }
  if (v.op === "mean") {                                  // v5.13; v5.15: the mean tool's range options
    const [a, b] = v.over === "shown" && s.view ? [s.view.x0, s.view.x1] : overRange(s, { from: v.from, to: v.to });
    return meanOf(xs, ys, Math.min(a, b), Math.max(a, b));
  }
  if (v.op === "at") {
    const x = v.at === null || v.at === undefined ? S.t : numOf(v.at), j = isFinite(x) ? indexer(xs)(x) : -1;
    return j >= 0 ? ys[j] : NaN;
  }
  const lowest = v.op === "min" || v.op === "xmin";
  let best = -1;
  for (let j = 0; j < ys.length; j++) {
    const y = ys[j];
    if (!isFinite(y)) continue;
    if (best < 0 || (lowest ? y < ys[best] : y > ys[best])) best = j;
  }
  if (best < 0) return NaN;
  return v.op === "xmax" || v.op === "xmin" ? xs[best] : ys[best];
}
// ---- fit variables (v8.10) ----------------------------------------------------------------------------------
/** A fit variable's recipe: read from its fit tool and line while they exist (it follows their changes), else the one
 *  last seen (kept in the variable, so it still works when the plot is gone). */
export function fitRecipe(v) {
  const p = S.panels.find(q => q.id === v.panel);
  if (p) {
    const s = resolved(eff(p)), t = (s.tools || []).find(x => x.id === v.tool && x.type === "fit"), line = (s.lines || []).find(l => l.id === v.line);
    if (t && line) v.recipe = { s: { xaxis: s.xaxis, abs: !!s.abs, avg: s.avg ?? null, scale: s.scale ?? null, view: s.view ?? null, logx: !!s.logx },
      line: JSON.parse(JSON.stringify(line)), fit: { model: t.model || "poly", degree: t.degree ?? 2, over: t.over || "range", from: t.from ?? null, to: t.to ?? null } };
  }
  return v.recipe || null;
}
/** The fit on one dataset: the recipe's line with that dataset (its picks, averaging, |value| and scale), fitted over
 *  the recipe's x range; a line that follows a list gives one value per curve. */
async function fitOne(v, rec, run) {
  const s = rec.s, line = { ...rec.line, run }, out = [];
  for (const sub of expansions(line, s.xaxis)) {
    const r = await lineCurve(s, line, false, sub);
    if (!r.curve) { out.push(NaN); continue; }
    await applyScales(s, [r.curve]);
    const [a, b] = rec.fit.over === "shown" && s.view ? [s.view.x0, s.view.x1] : overRange(s, rec.fit);
    const fr = fitCurve(r.curve.xs, r.curve.ys, rec.fit.model, rec.fit.degree, Math.min(a, b), Math.max(a, b));
    out.push(fr.error ? NaN : fr.params?.[v.param] ?? NaN);
  }
  return out.length > 1 ? out : out[0];
}
const finite = x => (Array.isArray(x) ? x.some(Number.isFinite) : Number.isFinite(x));
async function updateFits(fits, others) {
  let changed = false;
  await Promise.all(fits.map(async v => {
    const rec = fitRecipe(v), runs = runNames();
    const got = rec ? await Promise.all(runs.map(run => {
      const key = JSON.stringify(["fit", v.param, rec, run, rec.s.xaxis === "time" ? null : S.t, others, S.trange]);
      if (!memo.has(key)) {
        memo.set(key, fitOne(v, rec, run).catch(e => { console.warn("fit variable", v.name, run, e); return NaN; }));
        if (memo.size > 4000) memo.delete(memo.keys().next().value);
      }
      return memo.get(key);
    })) : [];
    const vals = new Map(runs.map((r, i) => [r, got[i]]).filter(([, x]) => finite(x)));    // datasets without it: left out
    if (JSON.stringify([...(FITVALS.get(v.name) || [])]) !== JSON.stringify([...vals])) { FITVALS.set(v.name, vals); changed = true; }
  }));
  return changed;
}
/** Recompute every measured variable for the current frame (and the fit variables). Resolves true if any value changed. */
export async function updateMeasured() {
  const vars = Object.values(S.vars || {}).filter(v => v.type === "measured"), fits = Object.values(S.vars || {}).filter(v => v.type === "fit");
  if (!vars.length && !fits.length) return false;
  const others = JSON.stringify(Object.values(S.vars).filter(v => v.type !== "measured"));
  let changed = false;
  await Promise.all(vars.map(async v => {
    const { s, line } = lineOf(v);
    const key = JSON.stringify([v, s?.xaxis, s?.abs, s?.avg, line, S.t, others, S.trange]);
    if (!memo.has(key)) {
      memo.set(key, measureOne(v, s, line).catch(e => { console.warn("measure", v.name, e); return NaN; }));
      if (memo.size > 4000) memo.delete(memo.keys().next().value);
    }
    const val = await memo.get(key), old = MEASURED.get(v.name);
    if (JSON.stringify(old) !== JSON.stringify(val) || old === undefined) { MEASURED.set(v.name, val); changed = true; }
  }));
  if (fits.length && (await updateFits(fits, others))) changed = true;
  return changed;
}
