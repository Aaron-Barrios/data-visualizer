// panel2d.js — 2D colour-map panels: one colour layer (+ tools). Linked panels are rendered together, and
// those with the same colour settings share one colour range ("together", human 2026-10-01).
// Zoom/pan/click-to-edit. Canvas height = width × aspect (lock = keep that ratio while resizing).
import * as R from "./render.js";
import { S, eff, srcOf, isSpherical, dimCoord, indexer, pickIndex, parseListRefs, extent, axisLabel, ctxPanel, runOf, numOf, listOf, toolRules, resolved, num1, subVars, outsideNote } from "./model.js";
import { editText, wheelFactor, dmLink } from "./ui.js";
import { fontSize } from "./vars.js";
import { panelRun, setRunContext } from "./model.js";
import { F16_TABLE } from "./data.js";

const COLOR_KEYS = ["q", "cmap", "reverse", "norm", "limits", "vmin", "vmax", "vsym", "symmetric", "decades", "abs", "linthresh"];

export function axesFor(s, src) {
  if (src.dims.includes(s.xdim) && src.dims.includes(s.ydim) && s.xdim !== s.ydim) return [s.xdim, s.ydim];
  const g = src.run.m.geometry?.spherical, d = src.spaceDims;
  if (g && d.includes(g.r) && d.includes(g.theta)) return [g.r, g.theta];
  const im = src.run.m.geometry?.image;              // 2026-11-05 (GR images, FORMAT.md): the image plane by default
  if (im && d.includes(im.x) && d.includes(im.y)) return [im.x, im.y];
  const all = src.hasTime ? ["time", ...d] : d;
  return [all[0], all[1] ?? all[0]];
}

function timesNeeded(s, src, xd, yd) {
  if (!src.hasTime) return { list: [0], fixed: 0, axis: false };
  if (xd === "time" || yd === "time") return { list: [...Array(src.nFrames).keys()], fixed: 0, axis: true };
  const ft = numOf(s.fixedTime);
  const i = s.timeMode === "fixed" ? src.indexAt(isFinite(ft) && ft !== null ? ft : src.times.at(-1)) : src.indexAt(S.t);
  return { list: [i], fixed: i, axis: false };
}
/** The per-step sources a 2D panel draws at the current time, with the columns its zoom needs (v5.1;
 *  from its last render, L.cols): [{src, cols}] for the prefetcher. */
export function followSource2D(panel, L = null) {
  const s = eff(panel), src = srcOf(s.run, s.q);
  if (!src || !src.hasTime) return [];
  const [xd, yd] = axesFor(s, src);
  if (xd === "time" || yd === "time" || s.timeMode === "fixed") return [];
  const cols = L?.cols ?? lastCols.get(panel.id) ?? null, out = [{ src, cols }];
  for (const t of s.tools || []) if (t.type === "contour" && t.visible) { const c = srcOf(s.run, t.q); if (c && c.hasTime) out.push({ src: c, cols: contourCols(cols, src, c) }); }
  return out;
}
/** Columns of the last (contiguous) dim — r for θ × r maps — that view `v` needs: [c0, c1), or null = all.
 *  Meridional: the r range of the view box (nearest point … farthest corner). One cell of margin. */
function colsFor(s, src, xd, yd, merid, v) {
  const cd = src.spaceDims.at(-1), vals = dimCoord(src, cd).values, n = vals.length;
  const lo0 = Math.min(vals[0], vals[n - 1]), hi0 = Math.max(vals[0], vals[n - 1]);
  const span = (a, b) => {
    if (!(isFinite(a) && isFinite(b))) return null;
    const f = indexer(vals), clamp = x => Math.min(hi0, Math.max(lo0, x));
    const i = f(clamp(Math.min(a, b))), j = f(clamp(Math.max(a, b)));
    if (i < 0 || j < 0) return null;
    return [Math.max(0, Math.min(i, j) - 1), Math.min(n, Math.max(i, j) + 2)];
  };
  if (merid) {
    if (cd !== src.run.m.geometry.spherical.r) return null;
    const x0 = s.mirror ? v.x0 : Math.max(0, v.x0), x1 = v.x1;
    const dx = x0 > 0 ? x0 : x1 < 0 ? -x1 : 0, dy = v.y0 > 0 ? v.y0 : v.y1 < 0 ? -v.y1 : 0;
    return span(Math.hypot(dx, dy), Math.max(...[x0, x1].flatMap(x => [v.y0, v.y1].map(y => Math.hypot(x, y)))));
  }
  if (xd === cd) return span(v.x0, v.x1);
  if (yd === cd) return span(v.y0, v.y1);
  const i = pickIndex(src, cd, s.picks?.[cd]);
  return [i, i + 1];
}
/** The contour tool reads each field line's level at r index 0 (the surface): from column 0 on. */
const contourCols = (cols, src, csrc) => (cols && csrc.spaceDims.at(-1) === src.spaceDims.at(-1) ? [0, cols[1]] : null);

function pickOffset(s, src, xd, yd) {
  let off = 0;
  src.spaceDims.forEach((d, k) => { if (d !== xd && d !== yd) off += pickIndex(src, d, s.picks?.[d]) * src.strides[k]; });
  return off;
}

function defaultView(s, src, xd, yd, merid) {
  if (merid) {
    const g = src.run.m.geometry.spherical, rc = src.run.m.coords[g.r].values, Rm = rc[rc.length - 1];
    return { x0: s.mirror ? -Rm : 0, x1: Rm, y0: -Rm, y1: Rm };
  }
  const ext = d => { const v = dimCoord(src, d).values; return extent((d === xd ? s.logx : s.logy) ? v.filter(x => x > 0) : v); };
  const [x0, x1] = ext(xd), [y0, y1] = ext(yd);
  return { x0, x1, y0, y1 };
}
function equalAspect(v, plot) {
  const sx = (v.x1 - v.x0) / plot.w, sy = (v.y1 - v.y0) / plot.h, k = Math.max(sx, sy);
  const cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2;
  return { x0: cx - k * plot.w / 2, x1: cx + k * plot.w / 2, y0: cy - k * plot.h / 2, y1: cy + k * plot.h / 2 };
}

/** For each plot pixel: which frame (time index, -1 = the fixed one) and flat offset to read. Cached. */
function address(sp, s, src, xd, yd, merid, plot, ax, ay) {
  const picked = src.spaceDims.filter(d => d !== xd && d !== yd).map(d => pickIndex(src, d, s.picks?.[d]));    // resolved (picks may follow variables)
  const key = JSON.stringify([merid, s.mirror, plot.w, plot.h, ax.v0, ax.v1, ay.v0, ay.v1, ax.log, ay.log, xd, yd, picked, src.run.name, src.name, src.nFrames]);
  if (sp.addrKey === key) return sp.addr;
  const W = plot.w, H = plot.h, flat = new Int32Array(W * H), tsel = new Int32Array(W * H).fill(-1);
  const base = pickOffset(s, src, xd, yd), sd = src.spaceDims;
  if (merid) {
    const g = src.run.m.geometry.spherical, kr = sd.indexOf(g.r), kt = sd.indexOf(g.theta);
    const rc = src.run.m.coords[g.r].values, tc = src.run.m.coords[g.theta].values;
    for (let j = 0; j < H; j++) {
      const Y = ay.from(plot.y + j + 0.5);
      for (let i = 0; i < W; i++) {
        let X = ax.from(plot.x + i + 0.5);
        if (X < 0) { if (!s.mirror) { flat[j * W + i] = -1; continue; } X = -X; }
        const ir = R.nearestIndex(rc, Math.hypot(X, Y)), it = R.nearestIndex(tc, Math.atan2(X, Y));
        flat[j * W + i] = ir < 0 || it < 0 ? -1 : base + ir * src.strides[kr] + it * src.strides[kt];
      }
    }
  } else {
    const idx = (d, a, n, p0) => { const f = indexer(dimCoord(src, d).values), out = new Int32Array(n); for (let i = 0; i < n; i++) out[i] = f(a.from(p0 + i + 0.5)); return out; };
    const xi = idx(xd, ax, W, plot.x), yi = idx(yd, ay, H, plot.y);
    const sx = xd === "time" ? 0 : src.strides[sd.indexOf(xd)], sy = yd === "time" ? 0 : src.strides[sd.indexOf(yd)];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const a = xi[i], b = yi[j], k = j * W + i;
      if (a < 0 || b < 0) { flat[k] = -1; continue; }
      flat[k] = base + (xd === "time" ? 0 : a * sx) + (yd === "time" ? 0 : b * sy);
      if (xd === "time") tsel[k] = a; else if (yd === "time") tsel[k] = b;
    }
  }
  sp.addrKey = key; sp.addr = { flat, tsel };
  return sp.addr;
}

function scan(arrs, abs, out = { lo: Infinity, hi: -Infinity, mp: Infinity }) {
  for (const a of arrs) for (let i = 0; i < a.length; i++) {
    let v = a[i]; if (v !== v) continue; if (abs) v = Math.abs(v);
    if (v < out.lo) out.lo = v; if (v > out.hi) out.hi = v;
    const m = Math.abs(v); if (m > 0 && m < out.mp) out.mp = m;
  }
  return out;
}

function finishLimits(s, st) {
  let { lo, hi, mp } = st;
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  let vmin = lo, vmax = hi;
  if (s.limits === "manual") {
    vmin = s.vmin ?? lo; vmax = s.vmax ?? hi;
    if (s.vsym && s.norm !== "log") { const m = Math.max(Math.abs(vmin), Math.abs(vmax)); vmin = -m; vmax = m; }   // ± (v6.3)
  }
  else if (s.symmetric && s.norm !== "log") { const m = Math.max(Math.abs(lo), Math.abs(hi)); vmin = -m; vmax = m; }
  if (s.norm === "log") {
    if (s.limits !== "manual") { vmax = Math.max(Math.abs(lo), Math.abs(hi)); vmin = Math.max(isFinite(mp) ? mp : vmax * 1e-6, vmax * 10 ** -(s.decades || 4)); }
    if (!(vmin > 0)) vmin = vmax * 1e-4;
  }
  if (!(vmax > vmin)) { const d = Math.abs(vmax) * 1e-3 || 1; vmin -= d; vmax += d; }
  return { vmin, vmax };
}

// ---- contours (tool) ---------------------------------------------------------------------------------------
const CONTOURS = new Map();
function contours(csrc, i, frame, tool, cols) {
  let levels = parseListRefs(tool.levels);                                  // may name variables (v5)
  const key = `${csrc.run.name}/${csrc.name}/${i}/${tool.levelMode}/${levels.join(",")}/${cols ? cols[1] : "all"}`;
  if (CONTOURS.has(key)) return CONTOURS.get(key);
  const [d0, d1] = csrc.spaceDims, c0 = csrc.run.m.coords[d0].values, c1 = csrc.run.m.coords[d1].values;
  const ny = c0.length, nx = c1.length, g = csrc.run.m.geometry?.spherical;
  if (tool.levelMode === "rmax" && g && d0 === g.theta && d1 === g.r) {     // value at each line's north footpoint (r = R_*)
    levels = levels.filter(rm => rm >= 1).map(rm => { const it = R.nearestIndex(c0, Math.asin(Math.sqrt(1 / rm))); return it < 0 ? NaN : frame[it * nx]; });
  }
  const segs = levels.filter(isFinite).map(lv => R.contourSegments(frame, ny, nx, lv));
  CONTOURS.set(key, segs);
  if (CONTOURS.size > 600) CONTOURS.delete(CONTOURS.keys().next().value);
  return segs;
}

async function drawTools(ctx, it, plot, ax, ay, dpr) {
  const { s, src, xd, yd, merid, need } = it;
  for (const t of s.tools || []) {
    if (!t.visible) continue;
    if (t.type === "now") {
      if (xd === "time") R.drawRule(ctx, plot, ax, S.t, true, t.color, num1(t.width, 1), t.dash, dpr);
      if (yd === "time") R.drawRule(ctx, plot, ay, S.t, false, t.color, num1(t.width, 1), t.dash, dpr);
    } else if (t.type === "line") {
      for (const [v, col] of toolRules(t)) {
        R.drawRule(ctx, plot, t.orient === "v" ? ax : ay, v, t.orient === "v", col, num1(t.width, 1.2), t.dash, dpr);
        R.drawRuleLabel(ctx, plot, t.orient === "v" ? ax : ay, v, t.orient === "v", col, subVars(t.label), dpr);
      }
    } else if (t.type === "contour") {
      const e = it.tools.get(t.id);                    // fetched together with the maps (render2D, v5.2)
      if (!e || !e.frame) continue;
      const { csrc, ci, cc, frame } = e;
      const [d0, d1] = csrc.spaceDims, c0 = csrc.run.m.coords[d0].values, c1 = csrc.run.m.coords[d1].values;
      ctx.save(); ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.w, plot.h); ctx.clip();
      ctx.strokeStyle = t.color; ctx.lineWidth = num1(t.width, 1.2) * R.STYLE.lineScale * dpr;
      for (const segs of contours(csrc, ci, frame, t, cc)) {
        ctx.beginPath();
        for (const [j0, i0, j1, i1] of segs) {
          const a0 = R.coordAt(c0, j0), b0 = R.coordAt(c1, i0), a1 = R.coordAt(c0, j1), b1 = R.coordAt(c1, i1);
          const v0 = { [d0]: a0, [d1]: b0 }, v1 = { [d0]: a1, [d1]: b1 };
          if (merid) {
            const g = csrc.run.m.geometry.spherical;
            for (const sg of s.mirror ? [1, -1] : [1]) {
              ctx.moveTo(ax.to(sg * v0[g.r] * Math.sin(v0[g.theta])), ay.to(v0[g.r] * Math.cos(v0[g.theta])));
              ctx.lineTo(ax.to(sg * v1[g.r] * Math.sin(v1[g.theta])), ay.to(v1[g.r] * Math.cos(v1[g.theta])));
            }
          } else { ctx.moveTo(ax.to(v0[xd]), ay.to(v0[yd])); ctx.lineTo(ax.to(v1[xd]), ay.to(v1[yd])); }
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

// ---- render 2D panels (one, or all panels of a link group together) ------------------------------------------
/** Margins (CSS px) of a 2D plot: shared axes hide labels, a top colour bar trades width for height. */
export function margins2D(fig, cbarTop) {
  const m = R.axisMargins();                            // from the desktop style (v5.8)
  return { l: fig?.hideY ? 8 : m.l, r: cbarTop ? 16 : R.cbarRight(), t: cbarTop ? R.topMargins().t : m.t, b: fig?.hideX ? 8 : m.b };
}
export const cbarIsTop = (s, fig) => (s.cbarPos === "top" || ((s.cbarPos ?? "auto") === "auto" && !!fig?.sideBySide));

/** Columns each panel last rendered with, kept across rebuilds for the read-ahead (v5.2). */
export const lastCols = new Map();
/** One frame of float16 codes can be painted through a palette (stored per-step maps, expression results). */
const usesCodes = (src, need) => !need.axis && (src.isExpr ? src.size > 4096 : src.q?.dtype === "float16");
/** Min / max / smallest positive of float16 codes (optionally only the cells in `flat`), like scan(). */
function scanCodes(c, abs, out, flat = null) {
  const sc = c.scale, F = F16_TABLE, n = flat ? flat.length : c.length;
  for (let k = 0; k < n; k++) {
    let idx = k;
    if (flat) { idx = flat[k]; if (idx < 0) continue; }
    let v = F[c[idx]] * sc; if (v !== v) continue; if (abs) v = Math.abs(v);
    if (v < out.lo) out.lo = v; if (v > out.hi) out.hi = v;
    const m = Math.abs(v); if (m > 0 && m < out.mp) out.mp = m;
  }
  return out;
}

export async function render2D(members) {
  // v8.7: each plot's own pixel density (a plot drawn scaled in focus mode draws its canvas at that scale)
  const dpr0 = (window.devicePixelRatio || 1) * (window.aptvisZoom || 1), dprOf = sp => dpr0 * (sp?.renderScale || 1);
  let dpr = dpr0;
  const items = [], waits = [];
  for (const { panel, L: sp } of members) {
    dpr = dprOf(sp);
    setRunContext(panelRun(eff(panel), "2d"));                           // v8.10: fit variables are this plot's dataset's
    const s = resolved(eff(panel)), src = srcOf(s.run, s.q);              // numbers that follow variables, resolved
    if (!src) {
      sp.status.textContent = runOf(s.run) ? `⚠ ${s.q} is not cached for ${runOf(s.run)}: compute it in the data manager, then ⟳ refresh data · ` : `⚠ variable ${String(s.run).slice(1)} is missing`;
      if (runOf(s.run)) sp.status.append(dmLink(s.q, runOf(s.run)));
      items.push(null); continue;
    }
    const [xd, yd] = axesFor(s, src), merid = isSpherical(src, xd, yd) && s.meridional;
    const need = timesNeeded(s, src, xd, yd);
    // geometry first: the view decides which columns (r band) to download (v5.1)
    R.useStyle(s.fonts);                                  // v8.9.6: this plot's own text sizes (its margins)
    const fig = sp.fig, top = cbarIsTop(s, fig), m = margins2D(fig, top);
    const M = { l: m.l * dpr, r: m.r * dpr, t: m.t * dpr, b: m.b * dpr };
    sp.renderedW = sp.wrap.clientWidth;
    const cssW = Math.max(120, sp.wrap.clientWidth - (fig ? 0 : 2)), cw = Math.round(cssW * dpr);
    let v = s.view || defaultView(s, src, xd, yd, merid);
    const half = (a, b) => Math.max(Math.abs(a), Math.abs(b));                       // ± (v5.12): centred on 0
    if (s.xsym && !s.logx) { const h = half(v.x0, v.x1); v = { ...v, x0: -h, x1: h }; }
    if (s.ysym && !s.logy) { const h = half(v.y0, v.y1); v = { ...v, y0: -h, y1: h }; }
    const pw = cw - M.l - M.r;
    // in a figure every plot area gets the same size (from the figure's cell width), so rows and columns line up
    const refW = (fig ? fig.refW : cssW) * dpr;
    const ph = Math.max(80 * dpr, Math.min(refW * (s.aspect || 0.8) - (26 + 46) * dpr, 3 * pw));
    const ch = Math.round(ph + M.t + M.b);
    const plot = { x: Math.round(M.l), y: Math.round(M.t), w: Math.round(pw), h: Math.round(ph) };
    if (merid) v = equalAspect(v, plot);
    const cols = colsFor(s, src, xd, yd, merid, v);
    sp.cols = cols; lastCols.set(panel.id, cols);
    const it = { panel, sp, s, src, xd, yd, merid, need, frames: new Map(), codes: null, fig, top, cw, ch, plot, v, cols, tools: new Map() };
    it.missing = need.list.some(i => !src.isCached(i, cols));
    if (need.list.length > 20 && it.missing) sp.status.textContent = `loading ${need.list.length} frames…`;
    // v5.2: start every download of the figure (all members + their field-line frames) before waiting for any
    const codesP = usesCodes(src, need) ? src.compactFrame(need.fixed, false, cols) : Promise.resolve(null);
    waits.push(codesP.then(async c => {
      if (c instanceof Uint16Array) { it.codes = c; return; }
      await Promise.all(need.list.map(async i => it.frames.set(i, await src.frame(i, false, cols))));
    }));
    for (const t of s.tools || []) {
      if (t.type !== "contour" || !t.visible) continue;
      const csrc = srcOf(s.run, t.q);
      if (!csrc || csrc.spaceDims.length !== 2 || !csrc.spaceDims.includes(xd) || !csrc.spaceDims.includes(yd)) continue;
      const time = src.hasTime && !need.axis ? src.times[need.fixed] : S.t;
      const e = { csrc, ci: csrc.indexAt(time), cc: contourCols(cols, src, csrc), frame: null };
      if (!csrc.isCached(e.ci, e.cc)) it.missing = true;
      waits.push(csrc.frame(e.ci, false, e.cc).then(f => { e.frame = f; }));
      it.tools.set(t.id, e);
    }
    items.push(it);
  }
  // loading indicator (v5.2): dim the panels still waiting for data, after 250 ms (cached steps don't flicker)
  const slow = setTimeout(() => {
    for (const it of items) if (it?.missing) {
      it.sp.wrap.classList.add("loading");
      it.sp.status.textContent = `loading t = ${R.fmt(it.src.hasTime && !it.need.axis ? it.src.times[it.need.fixed] : S.t)} …`;
    }
  }, 250);
  R.useStyle(); setRunContext(null);
  try { await Promise.all(waits); } finally { clearTimeout(slow); for (const it of items) it?.sp.wrap.classList.remove("loading"); }
  // pixel -> cell address map per panel (and per-pixel values only on the old path)
  for (const it of items) {
    if (!it) continue;
    const { sp, s, src, xd, yd, merid, need, frames, codes, cw, ch, plot, v } = it;
    dpr = dprOf(sp);
    if (sp.canvas.width !== cw || sp.canvas.height !== ch) { sp.canvas.width = cw; sp.canvas.height = ch; }
    sp.canvas.style.height = ch / dpr + "px"; sp.canvas.style.width = cw / dpr + "px";   // v8.9.8: shown at the size drawn (no stretch while a resize waits for this draw)
    const ax = R.axis(v.x0, v.x1, plot.x, plot.x + plot.w, !merid && s.logx), ay = R.axis(v.y1, v.y0, plot.y, plot.y + plot.h, !merid && s.logy);
    const A = address(sp, s, src, xd, yd, merid, plot, ax, ay);
    Object.assign(it, { ax, ay, A });
    if (codes) continue;
    const fixed = frames.get(need.fixed), W = plot.w, H = plot.h, values = new Float32Array(W * H);
    for (let k = 0; k < W * H; k++) {
      const f = A.flat[k];
      if (f < 0) { values[k] = NaN; continue; }
      const arr = A.tsel[k] >= 0 ? frames.get(A.tsel[k]) : fixed, x = arr ? arr[f] : NaN;
      values[k] = s.abs ? Math.abs(x) : x;
    }
    it.values = values;
  }
  // colour limits: together for subpanels with the same colour settings
  const groups = new Map();
  for (const it of items) if (it) { const g = JSON.stringify(COLOR_KEYS.map(k => it.s[k])); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(it); }
  const addStats = (st, a, abs) => {
    const lo = abs ? (a.min < 0 && a.max > 0 ? 0 : Math.min(Math.abs(a.min), Math.abs(a.max))) : a.min;
    const hi = abs ? Math.max(Math.abs(a.min), Math.abs(a.max)) : a.max;
    st.lo = Math.min(st.lo, lo); st.hi = Math.max(st.hi, hi); if (a.minpos) st.mp = Math.min(st.mp, a.minpos);
  };
  const okStats = a => !!a && a.min !== null && a.min !== undefined && a.max !== null && a.max !== undefined;
  const scanAll = (it, st, abs) => (it.codes ? scanCodes(it.codes, abs, st) : scan(it.need.axis ? [...it.frames.values()] : [it.frames.get(it.need.fixed)], abs, st));
  for (const members of groups.values()) {
    const s = members[0].s;
    let st = { lo: Infinity, hi: -Infinity, mp: Infinity };
    if (s.limits === "all") {
      for (const it of members) { const a = it.src.allStats(); if (okStats(a)) addStats(st, a, s.abs); else scanAll(it, st, s.abs); }
    } else if (s.limits === "view") for (const it of members) { if (it.codes) scanCodes(it.codes, s.abs, st, it.A.flat); else scan([it.values], false, st); }
    else for (const it of members) {
      // "this frame": the recorded stats of the whole frame (v5.1: frames may be loaded only in the zoomed band)
      const a = it.need.axis ? it.src.allStats() : it.src.stats(it.need.fixed);
      if (okStats(a)) addStats(st, a, s.abs); else scanAll(it, st, s.abs);
    }
    if (s.cmap === null && st.hi > st.lo) {                 // first real data decides signed vs positive defaults
      // signed = both signs matter (noise-level negatives, e.g. in a density, don't count)
      const signed = st.lo < 0 && st.hi > 0 && !s.abs && Math.min(-st.lo, st.hi) > 0.01 * Math.max(-st.lo, st.hi);
      for (const it of members) {
        const c = ctxPanel(it.panel);
        c.set("cmap", signed ? "hot_and_cold" : "viridis");
        if (c.get("symmetric") === null) c.set("symmetric", signed);
      }
      s.cmap = signed ? "hot_and_cold" : "viridis"; if (s.symmetric === null) s.symmetric = signed;
    }
    const lim = finishLimits(s, st);
    for (const it of members) it.lim = lim;
  }
  // paint
  for (const it of items) {
    if (!it) continue;
    const { panel, sp, s, src, xd, yd, merid, need, plot, ax, ay, lim, top, fig, codes, A } = it;
    dpr = dprOf(sp);
    R.useStyle(s.fonts); setRunContext(panelRun(s, "2d"));
    const ctx = sp.canvas.getContext("2d");
    ctx.fillStyle = R.THEME.bg; ctx.fillRect(0, 0, sp.canvas.width, sp.canvas.height);
    const lt = s.linthresh ?? Math.max(Math.abs(lim.vmin), Math.abs(lim.vmax)) * 1e-3;
    const norm = R.makeNorm(s.norm, lim.vmin, lim.vmax, lt), L = R.lut(s.cmap ?? "viridis", s.reverse);
    if (codes) {
      const pal = R.palette(F16_TABLE, codes.scale, norm, `${s.norm}|${lim.vmin}|${lim.vmax}|${lt}`, L, `${s.cmap ?? "viridis"}|${!!s.reverse}`, s.abs);
      R.paintCodes(ctx, plot, plot.w, plot.h, A.flat, codes, pal, sp);
    } else R.paintImage(ctx, plot, plot.w, plot.h, it.values, L, norm);
    await drawTools(ctx, it, plot, ax, ay, dpr);
    R.useStyle(s.fonts); setRunContext(panelRun(s, "2d"));   // (other plots may have drawn during the await)
    const lab = s.labels || {};
    const auto = {
      title: `${src.label} · ${runOf(s.run)}` + (src.hasTime && !need.axis ? ` · t = ${R.fmt(src.times[need.fixed])}` : ""),
      xlabel: merid ? "x = r sinθ [R_*]" : axisLabel(xd), ylabel: merid ? "z = r cosθ [R_*]" : axisLabel(yd),
      cbar: src.label + (src.units ? ` [${src.units}]` : ""),
    };
    const hits = R.drawAxes(ctx, plot, ax, ay, {
      dpr, xlabel: subVars(lab.xlabel) ?? auto.xlabel, ylabel: subVars(lab.ylabel) ?? auto.ylabel, title: subVars(panel.title) ?? auto.title,
      edited: { xlabel: lab.xlabel != null, ylabel: lab.ylabel != null, title: panel.title != null },
      hideX: !!fig?.hideX, hideY: !!fig?.hideY, titleGap: top ? R.topMargins().titleGap : 6,
    });
    hits.cbar = top
      ? R.drawColorbarTop(ctx, { x: plot.x, y: plot.y - R.cbarTopOffset() * dpr, w: plot.w, h: 9 * dpr }, L, norm, s.norm, lim.vmin, lim.vmax, subVars(lab.cbar) ?? auto.cbar, dpr)
      : R.drawColorbar(ctx, { x: plot.x + plot.w + 12 * dpr, y: plot.y + 6 * dpr, w: 14 * dpr, h: plot.h - 6 * dpr }, L, norm, s.norm, lim.vmin, lim.vmax, subVars(lab.cbar) ?? auto.cbar, dpr);
    hits.cbarScale = hits.cbar.scale; delete hits.cbar.scale;
    if (src.hasTime && !need.axis && s.timeMode !== "fixed") R.drawNote(ctx, plot, [outsideNote(src, S.t)].filter(Boolean), dpr);   // v5.12
    // hover value: read on demand (no per-render value array on the codes path)
    const vals = it.values, valueAt = codes
      ? (k => { const f = A.flat[k]; if (f < 0) return NaN; const x = F16_TABLE[codes[f]] * codes.scale; return s.abs ? Math.abs(x) : x; })
      : (k => vals[k]);
    sp.last = { kind: "map", plot, ax, ay, valueAt, merid, W: plot.w, hits, auto, s, plotHcss: plot.h / dpr, refWcss: fig ? fig.refW : sp.wrap.clientWidth - 2 };
    sp.range = `colour [${R.fmt(lim.vmin)}, ${R.fmt(lim.vmax)}]`;
    sp.status.textContent = sp.range;
  }
  R.useStyle(); setRunContext(null);
}

// ---- interaction -----------------------------------------------------------------------------------------------
function devPos(c, e) { const b = c.getBoundingClientRect(), d = c.width / b.width; return [(e.clientX - b.left) * d, (e.clientY - b.top) * d]; }
const inside = (r, x, y) => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
function zoomRange(a0, a1, c, f, log) {
  const T = log ? Math.log10 : x => x, Ti = log ? x => 10 ** x : x => x;
  return [Ti(T(c) + (T(a0) - T(c)) * f), Ti(T(c) + (T(a1) - T(c)) * f)];
}
const viewOf = l => ({ x0: l.ax.v0, x1: l.ax.v1, y0: Math.min(l.ay.v0, l.ay.v1), y1: Math.max(l.ay.v0, l.ay.v1) });

export function attach2D(panel, sp, api) {
  const c = sp.canvas, I = () => ctxPanel(panel);
  c.addEventListener("wheel", e => {
    const l = sp.last; if (!l) return;
    if (e.ctrlKey) return;                               // v8: Ctrl + wheel / pinch = panel size (app.js)
    const [x, y] = devPos(c, e); if (!inside(l.plot, x, y)) return;
    const f = wheelFactor(e), v = viewOf(l);
    if (f === 1) return;
    e.preventDefault();
    const [a, b] = zoomRange(v.x0, v.x1, l.ax.from(x), f, l.ax.log), [cc, d] = zoomRange(v.y0, v.y1, l.ay.from(y), f, l.ay.log);
    I().set("view", { x0: a, x1: b, y0: cc, y1: d }); api.changed(panel, false);
  }, { passive: false });
  let drag = null;
  c.addEventListener("mousedown", e => { if (sp.last) drag = { start: devPos(c, e), pos: devPos(c, e), view: viewOf(sp.last), moved: false }; });
  window.addEventListener("mouseup", e => {      // (removed with the panel: sp.ac, v5.2)
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moved || !sp.last) return;
    const [x, y] = d.start, h = sp.last.hits;                                   // a click, not a drag
    if (inside(h.title, x, y)) editText(e.clientX, e.clientY, { what: "title (this panel)", value: panel.title, auto: sp.last.auto.title, onSet: v => { panel.title = v; api.changed(panel, false); },
      extra: fontSize(ctxPanel(panel), "title", () => api.changed(panel, false)) });
    // v8 (human 2026-10-14: "colorbar click I can set limits, clicking the axis I can also set limits"): the colour bar,
    // an axis's numbers or its label open that thing's settings (range / limits, log, label …)
    else if (inside(h.cbarScale, x, y) || inside(h.cbar, x, y)) api.quick(panel, "cbar", e.clientX, e.clientY);
    else if (inside(h.xaxis, x, y) || inside(h.xlabel, x, y)) api.quick(panel, "x", e.clientX, e.clientY);
    else if (inside(h.yaxis, x, y) || inside(h.ylabel, x, y)) api.quick(panel, "y", e.clientX, e.clientY);
  }, { signal: sp.ac?.signal });
  c.addEventListener("mousemove", e => {
    const l = sp.last; if (!l) return;
    const [x, y] = devPos(c, e);
    if (drag) {
      if (Math.hypot(x - drag.start[0], y - drag.start[1]) > 3) drag.moved = true;
      if (!drag.moved) return;
      const sh = (a, p0, p1, v0, v1) => (a.log ? [v0 * a.from(p0) / a.from(p1), v1 * a.from(p0) / a.from(p1)] : [v0 + a.from(p0) - a.from(p1), v1 + a.from(p0) - a.from(p1)]);
      const [x0, x1] = sh(l.ax, drag.pos[0], x, drag.view.x0, drag.view.x1), [y0, y1] = sh(l.ay, drag.pos[1], y, drag.view.y0, drag.view.y1);
      drag.pos = [x, y]; drag.view = { x0, x1, y0, y1 };
      I().set("view", drag.view); api.changed(panel, false);
      return;
    }
    const h = l.hits, over = inside(h.title, x, y) ? "title" : inside(h.cbarScale, x, y) || inside(h.cbar, x, y) ? "cbar"
      : inside(h.xaxis, x, y) || inside(h.xlabel, x, y) ? "x" : inside(h.yaxis, x, y) || inside(h.ylabel, x, y) ? "y" : null;
    c.style.cursor = over === "title" ? "text" : over ? "pointer" : "crosshair";
    if (!inside(l.plot, x, y)) {
      sp.status.textContent = { title: "click to edit the title", cbar: "click: colour limits, map, norm, label", x: "click: x range, log, label", y: "click: y range, log, label" }[over] ?? (sp.range || "");
      return;
    }
    const val = l.valueAt((Math.floor(y) - l.plot.y) * l.W + (Math.floor(x) - l.plot.x)), X = l.ax.from(x), Y = l.ay.from(y);
    const where = l.merid ? `r = ${R.fmt(Math.hypot(X, Y))}, θ = ${R.fmt(Math.atan2(Math.abs(X), Y) * 180 / Math.PI)}°` : `x = ${R.fmt(X)}, y = ${R.fmt(Y)}`;
    sp.status.textContent = `${where}   value = ${val === val ? val.toPrecision(4) : "—"}   ·   ${sp.range}`;
  });
  c.addEventListener("dblclick", () => { I().set("view", null); api.changed(panel, false); });
}
