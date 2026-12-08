// fluid.js — the fluid split page (fluid.html), 2026-11-05 (Aaron: "tweaking stuff about split_rho_beta_d8 ...
// circular or rectangular bounds (and the limits for each), scale levels, what variable you plot next to each
// other"). Redraws the ray-tracing project's split movies (pipeline/evolution_movie.py, render_split) from the fields
// that gr/export_fluid.py wrote to data/fluid_d<d>/ (float32 [theta, r] per field and dump, the movie's own
// derived_fields): the (x, z) plane with x = ±R, the left field at x < 0 (mirrored), the right one at x > 0, each
// cell drawn flat as pcolormesh does. N Θ_e/R(β_p) is computed here (relabel.theta_e's formula and the movie's
// σ cut), so R_low, R_high and the cut change live.
import * as R from "./render.js";
import * as K from "./pagekit.js";
// the split movie's text: its colour-bar numbers are 10 pt on a 7.2 in disk, ~1.9% of the disk; ticks 11/10 of that
const MOVIE_TICK_FRAC = 0.021;
let FS = 1;                                         // the font scale of the last drawing

const $ = id => document.getElementById(id);
const DS_TRY = [8, 4, 2, 1];
let MAN = null, BASE = "", AVAIL = [];                 // the manifest of the shown d, its folder, the d's exported
let playing = false, drawSeq = 0, hasMovieApi = false, GEO = null, MAP = null;

const S = {                                            // page state (kept in the URL hash)
  ds: 8, i: 0, fps: 10, loop: true,
  // off/offx (2026-11-05, Aaron): add offx × max(field) to every value, so cells at 0 show at the bottom of a log scale
  sides: [{ f: "rho", scale: "log", lo: null, hi: null, cmap: null, off: false, offx: 1e-5, offbase: "median" },
          { f: "beta", scale: "log", lo: null, hi: null, cmap: null, off: false, offx: 1e-5, offbase: "median" }],
  shape: "circle", rmax: null, x0: null, x1: null, z0: null, z1: null, polar: true, seam: true,
  lines: "none", nlines: 20, lw: 0.6, lalpha: 0.7,
  smooth: false,
  textMode: "movie", textMult: 1,   // text size: "movie" (proportional to the plot, as the movie frames) or "fixed" px
  // size and dpi (2026-11-05, Aaron: "one for the size of the plot, and another for the dpi"), as matplotlib's figsize
  // and dpi: the figure is widthIn inches wide (0: fit the page; 1 in = 96 CSS px on screen) and drawn at dpi pixels
  // per inch (0: the screen's own), so a PNG / MP4 frame is widthIn × dpi pixels wide
  widthIn: 0, dpi: 0,
  width: 0,                   // the figure's width in CSS px (0: fit the page)              // interpolate between cell centers instead of flat cells (2026-11-05, Aaron)
  view: null,                 // the zoomed / panned window {x0, x1, z0, z1} inside the bounds (null: the bounds)
  rlow: null, rhigh: null, scut: undefined,
  // 2026-11-05 (Aaron: the general visualizer's options, all asked for): text overrides (click a text to edit), contours
  // of any field, reference lines, a 1D cut, field lines through footpoints, the cache size
  text: {},                   // {titleL, titleR, xlabel, ylabel}: edited texts ($...$ LaTeX allowed)
  contours: [],               // [{f, levels: "1, 10", side: "both"|"left"|"right", color, lw}]
  refs: { circles: "", rays: "", xs: "", zs: "", color: "#ffffff", dash: "dashed" },   // r_g, θ in degrees, x, z
  cut: { mode: "off", at: 90 },   // "r": along r at θ = at (deg); "theta": along θ at r = at (r_g)
  lineMode: "even", foot: "4, 8, 16, 32",   // field lines: "even" levels, or through the "equator" at r = foot,
                                            // or through the "horizon" at θ = foot (deg)
  cacheMB: 600,
};

// ---- data ------------------------------------------------------------------------------------------------------
const CACHE = new Map();
const cacheMax = () => Math.max(20, Math.floor((S.cacheMB || 600) / (MAN ? MAN.nth * MAN.nr * 4 / 1e6 : 0.26)));   // entries
function load(field, step, prio = "high") {
  const key = `d${S.ds}/${field}/${step}`;
  if (CACHE.has(key)) { const v = CACHE.get(key); CACHE.delete(key); CACHE.set(key, v); return v; }
  const p = fetch(`${BASE}${field}/${String(step).padStart(5, "0")}.f32`, { priority: prio })
    .then(r => { if (!r.ok) throw new Error(`${field} dump ${step}: HTTP ${r.status}`); return r.arrayBuffer(); })
    .then(b => new Float32Array(b));
  p.catch(() => CACHE.delete(key));
  CACHE.set(key, p);
  while (CACHE.size > cacheMax()) CACHE.delete(CACHE.keys().next().value);
  return p;
}
const stored = f => MAN.fields[f].stored;
const needs = f => (stored(f) ? [f] : ["Theta_e", "beta", "sigma"]);
async function fieldValues(f, step) {
  if (stored(f)) return load(f, step);
  // N Θ_e / R(β_p): relabel.theta_e (Θ_e ≤ 0 or non-finite → no emission, blank) and the σ cut of the movie
  const [te, be, sg] = await Promise.all(needs(f).map(k => load(k, step)));
  const N = MAN.N_mp_me, rl = S.rlow ?? MAN.r_low, rh = S.rhigh ?? MAN.r_high;
  const cut = S.scut === undefined ? MAN.sigma_cut : S.scut;
  const out = new Float32Array(te.length);
  for (let k = 0; k < te.length; k++) {
    const t = te[k], b = be[k], b2 = b * b;
    let v = NaN;
    if (t > 0 && isFinite(t)) {
      const Rb = b === Infinity ? rh : (rl + rh * b2) / (1 + b2);
      v = N * t / Rb;
      if (!(v > 0 && isFinite(v))) v = NaN;
    }
    if (cut != null && sg[k] > cut) v = NaN;
    out[k] = v;
  }
  return out;
}
// every stored field a frame needs: both sides, the contours' fields, ψ for field lines
const neededFields = () => new Set([...S.sides.flatMap(s => needs(s.f)), ...(S.contours || []).flatMap(c => MAN.fields[c.f] ? needs(c.f) : []),
                                    ...(S.lines !== "none" ? ["psi"] : [])]);
function prefetch() {
  for (let k = 1; k <= 8; k++) {
    const j = S.i + k; if (j >= MAN.steps.length) break;
    for (const f of neededFields()) load(f, MAN.steps[j], "low").catch(() => {});
  }
}

// ---- defaults ------------------------------------------------------------------------------------------------------
const rEdge = () => MAN.r[MAN.r.length - 1] * Math.sqrt(MAN.r[MAN.r.length - 1] / MAN.r[MAN.r.length - 2]);
function fixState() {
  for (const s of S.sides) if (!MAN.fields[s.f]) s.f = "rho";
  if (!(S.rmax > 0)) S.rmax = +rEdge().toFixed(1);
  const e = +rEdge().toFixed(1);
  if (S.x0 == null) S.x0 = -e; if (S.x1 == null) S.x1 = e; if (S.z0 == null) S.z0 = -e; if (S.z1 == null) S.z1 = e;
}
const lims = s => { const d = MAN.fields[s.f].lims; return [s.lo ?? d[0], s.hi ?? d[1]]; };
const cmapOf = s => s.cmap || (R.CMAPS.includes(MAN.fields[s.f].cmap) ? MAN.fields[s.f].cmap : "viridis");

// ---- the pixel -> cell map (rebuilt when the bounds or the canvas size change) ----------------------------------------
function edges(c, log) {                       // cell edges between the centers (geometric for the log-r axis)
  const n = c.length, e = new Float64Array(n + 1);
  for (let k = 1; k < n; k++) e[k] = log ? Math.sqrt(c[k - 1] * c[k]) : 0.5 * (c[k - 1] + c[k]);
  e[0] = log ? c[0] * c[0] / e[1] : c[0] - (e[1] - c[0]);
  e[n] = log ? c[n - 1] * c[n - 1] / e[n - 1] : c[n - 1] + (c[n - 1] - e[n - 1]);
  return e;
}
function bin(e, v) {                           // index k with e[k] <= v < e[k+1], or -1
  if (!(v >= e[0] && v < e[e.length - 1])) return -1;
  let lo = 0, hi = e.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (e[m] <= v) lo = m; else hi = m; }
  return lo;
}
function buildMap(plot, ax, ay) {
  const key = JSON.stringify([plot, S.shape, S.rmax, S.x0, S.x1, S.z0, S.z1, S.ds, S.view, S.smooth]);
  if (MAP && MAP.key === key) return MAP;
  const re = edges(MAN.r, true), te = edges(MAN.th, false), nr = MAN.nr;
  const n = plot.w * plot.h, idx = new Int32Array(n).fill(-1), side = new Uint8Array(n);
  // smooth: the lower-left of the 4 surrounding cell centers and the fractions toward the next ones, linear in θ
  // and in log r (the grid's own spacing); clamped at the grid's edges
  const sm = S.smooth, base = sm ? new Int32Array(n) : null, ft = sm ? new Float32Array(n) : null, fr = sm ? new Float32Array(n) : null;
  const lr = MAN.r.map(Math.log), th = MAN.th, nth = MAN.nth;
  const frac = (c, v) => { const m = c.length; if (v <= c[0]) return [0, 0]; if (v >= c[m - 1]) return [m - 2, 1];
    let lo = 0, hi = m - 1; while (hi - lo > 1) { const q = (lo + hi) >> 1; if (c[q] <= v) lo = q; else hi = q; } return [lo, (v - c[lo]) / (c[lo + 1] - c[lo])]; };
  for (let py = 0; py < plot.h; py++) {
    const z = ay.from(plot.y + py + 0.5);
    for (let px = 0; px < plot.w; px++) {
      const x = ax.from(plot.x + px + 0.5), r = Math.hypot(x, z);
      if (S.shape === "circle" && r > S.rmax) continue;
      const ir = bin(re, r); if (ir < 0) continue;
      const it = bin(te, Math.atan2(Math.abs(x), z)); if (it < 0) continue;
      const k = py * plot.w + px;
      idx[k] = it * nr + ir; side[k] = x < 0 ? 0 : 1;
      if (sm) {
        const [jt, at] = frac(th, Math.atan2(Math.abs(x), z)), [jr, ar] = frac(lr, Math.log(r));
        base[k] = jt * nr + jr; ft[k] = at; fr[k] = ar;
      }
    }
  }
  return (MAP = { key, idx, side, base, ft, fr, nth });
}

// ---- drawing -------------------------------------------------------------------------------------------------------
// canvas pixels per CSS pixel: dpi / 96 when a dpi is chosen, else the screen's ratio (times S.rscale of older views;
// 2-3 sharper; PNG/MP4 exports are the canvas, so they get it too), capped so a canvas stays under ~40 Mpx
const dpr = () => (S.dpi > 0 ? S.dpi / 96 : (window.devicePixelRatio || 1) * (S.rscale || 1));   // canvas px per CSS px
const figPx = () => (S.widthIn > 0 ? S.widthIn * 96 : S.width > 0 ? S.width : 0);   // CSS px (S.width: older views)
const isDark = () => K.plotDark();
// the offset: offx × a maximum of the field, added to every cell of the grid; shown next to the side's checkbox.
// offbase picks the maximum (2026-11-05, Aaron: the right half flickered with the frame's own maximum, which jumps
// by 3x between frames for beta_p): "median" (default) the median over the run of each dump's maximum (one number:
// no flicker), "frame" this dump's maximum, "run" the run's largest value (an outlier: e.g. rho 4e8 at dump 2640).
// N Θ_e/R(β_p) has no stored maxima: Θ_e's, times N/min(R_low, R_high) (its upper bound).
const OFFSET = [0, 0];
function maxOf(s, v) {
  const base = s.offbase || "median";
  const frameMax = () => { let m = -Infinity; for (const x of v) if (x > m && isFinite(x)) m = x; return m > -Infinity ? m : 0; };
  if (base === "frame") return frameMax();
  const nr = s.f === "Theta_e_NR", fm = MAN.fields[nr ? "Theta_e" : s.f].frame_max;
  if (!fm) return frameMax();                                 // a manifest without them (export_fluid.py --max-only)
  const a = fm.filter(x => x != null && isFinite(x)).sort((p, q) => p - q);
  let m = base === "run" ? a[a.length - 1] : a[(a.length - 1) >> 1];
  if (nr) m *= MAN.N_mp_me / Math.max(1e-30, Math.min(S.rlow ?? MAN.r_low, S.rhigh ?? MAN.r_high));
  return m ?? 0;
}
function withOffset(v, s) {
  const k = S.sides.indexOf(s);
  if (!s.off) { OFFSET[k] = 0; s.syncOff?.(); return v; }
  const o = (s.offx ?? 1e-5) * maxOf(s, v);
  OFFSET[k] = o; s.syncOff?.();
  const out = new Float32Array(v.length);
  // the whole grid gets it (Aaron 2026-11-05: "with it, I should see no white"): a blank cell (NaN: invalid fluid,
  // or no electrons) counts as 0, and a value that stays <= 0 after the offset (negative round-off) is put at
  // the offset too, so on a log scale it sits at the bottom of the color bar instead of blank
  for (let j = 0; j < v.length; j++) { const x = v[j] === v[j] ? v[j] + o : o; out[j] = x > 0 ? x : o; }
  return out;
}
async function draw() {
  const seq = ++drawSeq, step = MAN.steps[S.i];
  let vals, psi = null, cvals = [];
  try {
    vals = await Promise.all(S.sides.map(s => fieldValues(s.f, step)));
    if (S.lines !== "none") psi = await load("psi", step);
    cvals = await Promise.all((S.contours || []).map(c => (MAN.fields[c.f] ? fieldValues(c.f, step) : null)));
  } catch (e) { $("note").textContent = String(e.message || e); return; }
  if (seq !== drawSeq) return;
  vals = vals.map((v, k) => withOffset(v, S.sides[k]));
  $("note").textContent = "";
  paint(vals, psi, cvals);
  drawCut(vals);
  $("tlab").textContent = `t = ${MAN.times[S.i].toFixed(1)} r_g/c · dump ${step}`;
  $("slider").value = S.i;
}
function paint(vals, psi, cvals = []) {
  const cv = $("cv");
  let D = dpr();
  R.setPlotTheme(isDark());
  const circ = S.shape === "circle";
  const xa = circ ? [-S.rmax, S.rmax] : [Math.min(S.x0, S.x1), Math.max(S.x0, S.x1)];
  const za = circ ? [-S.rmax, S.rmax] : [Math.min(S.z0, S.z1), Math.max(S.z0, S.z1)];
  // width: the box's (auto) or a fixed one in CSS px (S.width; the box scrolls if it is wider)
  if (figPx() > 0) cv.style.width = figPx() + "px"; else cv.style.width = "";
  const W = (figPx() > 0 ? figPx() : cv.clientWidth) || 800;
  const axes = !circ || !!S.view;                                // a zoomed circle gets axes (its θ labels are off-plot)
  const aspect = (xa[1] - xa[0]) / (za[1] - za[0]);
  const hmax = figPx() > 0 ? Infinity : Math.max(240, window.innerHeight - 250);   // auto: fits the window
  // the layout at font scale fs; the scale follows the plot's size, so lay out, scale, and lay out again
  const layout = fs => {
    K.useFonts(fs);
    const m = R.axisMargins(), cbw = 14 * Math.sqrt(fs), cbLab = 58 * fs;   // a colour bar and its numbers, each side
    const gap = axes ? 18 * fs : 34 * fs;                                  // room for the circle's θ labels
    const left = cbw + cbLab + (axes ? m.l + 6 : gap), right = gap + cbw + cbLab;
    const top = 54 * fs, bottom = axes ? m.b + 6 : 30 * fs;
    let pw = Math.max(120, W - left - right), ph = pw / aspect;
    if (ph > hmax) { ph = hmax; pw = ph * aspect; }
    return { m, cbw, cbLab, gap, left, right, top, bottom, pw, ph };
  };
  let Lo = layout(S.textMode === "fixed" ? (S.textMult || 1) : 1);
  if (S.textMode !== "fixed") {
    for (let it = 0; it < 2; it++) {
      FS = K.fontScale("movie", S.textMult, Math.min(Lo.pw, Lo.ph), MOVIE_TICK_FRAC);
      Lo = layout(FS);
    }
  } else FS = S.textMult || 1;
  const { cbw, gap, left, right, top, bottom } = Lo;
  let { pw, ph } = Lo;
  const H = top + ph + bottom, x0 = left + Math.max(0, (W - left - right - pw) / 2);
  D = Math.min(D, Math.sqrt(4e7 / (W * H)));                    // at most ~40 Mpx (browsers refuse much larger canvases)
  cv.width = Math.round(W * D); cv.height = Math.round(H * D); cv.style.height = H + "px";
  const ctx = cv.getContext("2d");
  ctx.fillStyle = R.THEME.bg; ctx.fillRect(0, 0, cv.width, cv.height);
  const plot = { x: Math.round(x0 * D), y: Math.round(top * D), w: Math.round(pw * D), h: Math.round(ph * D) };
  const v = S.view;                                          // zoom / pan (wheel, drag; double-click resets)
  const ax = R.axis(v ? v.x0 : xa[0], v ? v.x1 : xa[1], plot.x, plot.x + plot.w, false);
  const ay = R.axis(v ? v.z0 : za[0], v ? v.z1 : za[1], plot.y + plot.h, plot.y, false);
  const map = buildMap(plot, ax, ay);
  // colour each pixel from its cell and side
  const norms = S.sides.map(s => { const [lo, hi] = lims(s); return R.makeNorm(s.scale || "log", lo, hi, linth(s)); });
  const luts = S.sides.map(s => R.lut(cmapOf(s)));
  const img = ctx.createImageData(plot.w, plot.h), px = new Uint32Array(img.data.buffer);
  const bg = R.plotThemeDark() ? 0xff1c1816 : 0xffffffff;          // THEME.bg (#16181c dark, #fff light) as ABGR
  const { idx, side } = map, nr = MAN.nr;
  const logs = S.sides.map(s => (s.scale || "log") === "log");
  // smooth: bilinear between the 4 surrounding cell centers (in log10 of the value on a log scale); blank
  // neighbours (NaN, or <= 0 on a log scale) are left out and the weights of the others renormalized
  const smoothAt = (k, s) => {
    const a = vals[s], b = map.base[k], t = map.ft[k], q = map.fr[k], lg = logs[s];
    let sw = 0, sv = 0;
    const add = (c, w) => { if (w <= 0) return; let v = a[c]; if (v !== v) return; if (lg) { if (!(v > 0)) return; v = Math.log10(v); } sw += w; sv += w * v; };
    add(b, (1 - t) * (1 - q)); add(b + 1, (1 - t) * q); add(b + nr, t * (1 - q)); add(b + nr + 1, t * q);
    if (!(sw > 0)) return NaN;
    return lg ? 10 ** (sv / sw) : sv / sw;
  };
  for (let k = 0; k < idx.length; k++) {
    const c = idx[k];
    if (c < 0) { px[k] = bg; continue; }
    const s = side[k], v = map.base ? smoothAt(k, s) : vals[s][c];
    if (v !== v || (logs[s] && !(v > 0))) { px[k] = bg; continue; }
    const u = norms[s].f(v), L = luts[s];
    px[k] = L[u <= 0 ? 0 : u >= 1 ? 255 : (u * 255 + 0.5) | 0];
  }
  // the area outside the circle / grid shows the page background
  ctx.putImageData(img, plot.x, plot.y);
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.x, plot.y, plot.w, plot.h); ctx.clip();
  if (circ) { ctx.beginPath(); ctx.arc(ax.to(0), ay.to(0), (ax.to(S.rmax) - ax.to(0)), 0, 2 * Math.PI); ctx.clip(); }
  if (psi) drawLines(ctx, psi, ax, ay, D);
  (S.contours || []).forEach((c, k) => { if (cvals[k]) drawContour(ctx, cvals[k], c, ax, ay, D); });
  drawRefs(ctx, ax, ay, plot, D);
  drawCutMark(ctx, ax, ay, plot, D);
  if (S.seam) {
    ctx.strokeStyle = R.THEME.fg; ctx.lineWidth = 0.8 * D; ctx.beginPath();
    ctx.moveTo(ax.to(0), plot.y); ctx.lineTo(ax.to(0), plot.y + plot.h); ctx.stroke();
  }
  if (circ && S.polar) drawPolarGrid(ctx, ax, ay, D);
  ctx.restore();
  let axHits = null;
  if (circ) {
    ctx.save(); ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.w, plot.h); ctx.clip();
    ctx.strokeStyle = R.THEME.frame; ctx.lineWidth = D; ctx.beginPath();
    ctx.arc(ax.to(0), ay.to(0), ax.to(S.rmax) - ax.to(0), 0, 2 * Math.PI); ctx.stroke();
    ctx.restore();
    if (S.view) axHits = R.drawAxes(ctx, plot, ax, ay, { dpr: D, xlabel: S.text?.xlabel ?? XLAB, ylabel: S.text?.ylabel ?? YLAB, title: " " });
    else if (S.polar) drawPolarLabels(ctx, ax, ay, D);
  } else {
    axHits = R.drawAxes(ctx, plot, ax, ay, { dpr: D, xlabel: S.text?.xlabel ?? XLAB, ylabel: S.text?.ylabel ?? YLAB, title: " " });
  }
  // color bars: the left field's at the far left, the right field's at the far right
  const hits = {};                                            // click regions (click-to-set, text editing)
  const boxL = { x: Math.round(6 * D), y: plot.y, w: Math.round(cbw * D), h: plot.h };
  const boxR = { x: Math.round((W - right + gap) * D), y: plot.y, w: Math.round(cbw * D), h: plot.h };
  [boxL, boxR].forEach((b, s) => {
    const [lo, hi] = lims(S.sides[s]);
    hits["cb" + s] = R.drawColorbar(ctx, b, luts[s], norms[s], S.sides[s].scale || "log", lo, hi, "", D).scale;
  });
  // titles: each field over its half, the time in the middle
  ctx.fillStyle = R.THEME.fg; ctx.textBaseline = "top";
  const tfs = 13 * FS * D, ty = Math.round(8 * FS * D);
  ctx.font = `600 ${tfs}px system-ui, sans-serif`;
  const tl = S.text?.titleL ?? titleOf(0), tr = S.text?.titleR ?? titleOf(1);
  const wl = K.richWidth(ctx, tl, tfs, true), wr = K.richWidth(ctx, tr, tfs, true);
  ctx.textAlign = "left"; K.richText(ctx, tl, Math.round(6 * D), ty, tfs, true);
  const xr = Math.round((W - 6) * D) - wr;
  ctx.textAlign = "left"; K.richText(ctx, tr, xr, ty, tfs, true);
  hits.titleL = { x: 6 * D, y: ty - 2 * D, w: wl, h: tfs + 4 * D }; hits.titleR = { x: xr, y: ty - 2 * D, w: wr, h: tfs + 4 * D };
  ctx.font = `${13 * FS * D}px system-ui, sans-serif`; ctx.textAlign = "center";
  ctx.fillText(`t = ${MAN.times[S.i].toFixed(1)} r_g/c`, Math.round((x0 + pw / 2) * D), Math.round(8 * FS * D));
  if (axHits) Object.assign(hits, { xaxis: axHits.xaxis, yaxis: axHits.yaxis, xlabel: axHits.xlabel, ylabel: axHits.ylabel });
  GEO = { plot, ax, ay, vals, xa, za, hits, map };
  $("resinfo").textContent = resText(cv, W, H);
}
// "10 in × 150 dpi = 1500 × 1260 px" (the size of a PNG or MP4 frame)
function resText(cv, Wcss, Hcss) {
  const dpi = Math.round(96 * cv.width / Wcss);
  return `${(Wcss / 96).toFixed(1)} × ${(Hcss / 96).toFixed(1)} in at ${dpi} dpi = ${cv.width} × ${cv.height} px`;
}
function titleOf(s) {
  const f = S.sides[s].f, t = MAN.fields[f].title;
  if (f !== "Theta_e_NR") return t;
  const cut = S.scut === undefined ? MAN.sigma_cut : S.scut;
  return `${t} (R_low ${S.rlow ?? MAN.r_low}, R_high ${S.rhigh ?? MAN.r_high}${cut == null ? ", no σ cut" : `, σ ≤ ${cut}`})`;
}
const XLAB = "x = ±R [r_g]", YLAB = "z [r_g]";
const linth = s => (s.lt > 0 ? s.lt : Math.max(Math.abs(lims(s)[1]), 1e-30) * 1e-3);    // symlog's linear range
const nums = t => String(t || "").split(/[,\s]+/).filter(x => x !== "").map(Number).filter(isFinite);
const sideSigns = side => (side === "left" ? [-1] : side === "right" ? [1] : [-1, 1]);
// map a contour segment of the (θ, r) grid to the (x, z) plane, mirrored to the side(s)
function strokeSegs(ctx, segs, ax, ay, signs) {
  for (const sg of segs) {
    const t0 = R.coordAt(MAN.th, sg[0]), r0 = R.coordAt(MAN.r, sg[1]), t1 = R.coordAt(MAN.th, sg[2]), r1 = R.coordAt(MAN.r, sg[3]);
    for (const sgn of signs) {
      ctx.moveTo(ax.to(sgn * r0 * Math.sin(t0)), ay.to(r0 * Math.cos(t0)));
      ctx.lineTo(ax.to(sgn * r1 * Math.sin(t1)), ay.to(r1 * Math.cos(t1)));
    }
  }
}
function drawContour(ctx, v, c, ax, ay, D) {               // contours of any field at the listed levels
  ctx.save(); ctx.strokeStyle = c.color || "#ffffff"; ctx.lineWidth = (c.lw || 1) * D; ctx.beginPath();
  for (const lv of nums(c.levels)) strokeSegs(ctx, R.contourSegments(v, MAN.nth, MAN.nr, lv), ax, ay, sideSigns(c.side));
  ctx.stroke(); ctx.restore();
}
function drawRefs(ctx, ax, ay, plot, D) {                  // circles at r, rays at θ (both halves), lines at x and z
  const f = S.refs || {}, cx = ax.to(0), cy = ay.to(0), k = ax.to(1) - ax.to(0), far = 1e4;
  ctx.save(); ctx.strokeStyle = f.color || "#ffffff"; ctx.lineWidth = D; ctx.setLineDash((R.DASHES[f.dash] || []).map(x => x * D));
  ctx.beginPath();
  for (const r of nums(f.circles)) if (r > 0) { ctx.moveTo(cx + r * k, cy); ctx.arc(cx, cy, r * k, 0, 2 * Math.PI); }
  for (const d of nums(f.rays)) { const t = d * Math.PI / 180; for (const sg of [-1, 1]) { ctx.moveTo(cx, cy); ctx.lineTo(ax.to(sg * far * Math.sin(t)), ay.to(far * Math.cos(t))); } }
  for (const x of nums(f.xs)) { ctx.moveTo(ax.to(x), plot.y); ctx.lineTo(ax.to(x), plot.y + plot.h); }
  for (const z of nums(f.zs)) { ctx.moveTo(plot.x, ay.to(z)); ctx.lineTo(plot.x + plot.w, ay.to(z)); }
  ctx.stroke(); ctx.restore();
}
function drawCutMark(ctx, ax, ay, plot, D) {               // where the 1D cut runs
  const c = S.cut || {}; if (c.mode !== "r" && c.mode !== "theta") return;
  const cx = ax.to(0), cy = ay.to(0), k = ax.to(1) - ax.to(0), far = 1e4;
  ctx.save(); ctx.strokeStyle = R.plotThemeDark() ? "#ffffff" : "#111111"; ctx.lineWidth = 1.2 * D; ctx.setLineDash([5 * D, 4 * D]);
  ctx.beginPath();
  if (c.mode === "r") { const t = c.at * Math.PI / 180; for (const sg of [-1, 1]) { ctx.moveTo(cx, cy); ctx.lineTo(ax.to(sg * far * Math.sin(t)), ay.to(far * Math.cos(t))); } }
  else { ctx.moveTo(cx + c.at * k, cy); ctx.arc(cx, cy, c.at * k, 0, 2 * Math.PI); }
  ctx.stroke(); ctx.restore();
}
// the 1D cut: each side's field along r at θ (both halves at the same θ), or along θ at r, in a panel under the map;
// one small plot per side (the two fields have different units)
function drawCut(vals) {
  const cv = $("cutcv"), c = S.cut || {};
  if (c.mode !== "r" && c.mode !== "theta") { cv.style.display = "none"; $("cutX").style.display = "none"; return; }
  cv.style.display = ""; $("cutX").style.display = "";
  const D = cvRatio() || 1, W = $("cv").getBoundingClientRect().width || 800, H = Math.round(220 * Math.max(1, FS * 0.9));
  cv.width = Math.round(W * D); cv.height = Math.round(H * D); cv.style.height = H + "px";
  const ctx = cv.getContext("2d"); ctx.fillStyle = R.THEME.bg; ctx.fillRect(0, 0, cv.width, cv.height);
  K.useFonts(FS);
  const near = (arr, v) => arr.reduce((b, x, j) => (Math.abs(x - v) < Math.abs(arr[b] - v) ? j : b), 0);
  const nr = MAN.nr, nth = MAN.nth, alongR = c.mode === "r";
  const it = alongR ? near(MAN.th, c.at * Math.PI / 180) : 0, ir = alongR ? 0 : near(MAN.r, c.at);
  const xs = alongR ? MAN.r : MAN.th.map(t => t * 180 / Math.PI);
  const m = R.axisMargins(), half = W / 2;
  S.sides.forEach((s, k) => {
    const ys = xs.map((_, j) => vals[k][alongR ? it * nr + j : j * nr + ir]);
    const lg = (s.scale || "log") === "log", ok = ys.filter(y => y === y && (!lg || y > 0));
    const plot = { x: Math.round((k * half + m.l + 4) * D), y: Math.round((m.t + 6) * D), w: Math.round((half - m.l - 22) * D), h: Math.round((H - m.t - m.b - 10) * D) };
    let lo = Math.min(...ok), hi = Math.max(...ok);
    if (!ok.length) { lo = 0; hi = 1; } else if (lo === hi) { lo = lg ? lo / 2 : lo - 1; hi = lg ? hi * 2 : hi + 1; }
    const ax = R.axis(alongR ? MAN.r[0] : 0, alongR ? MAN.r[nr - 1] : 180, plot.x, plot.x + plot.w, alongR);
    const ay = R.axis(lg ? lo / 1.3 : lo, lg ? hi * 1.3 : hi + 0.05 * (hi - lo), plot.y + plot.h, plot.y, lg);
    const title = `${S.text?.[k ? "titleR" : "titleL"] ?? titleOf(k)} · ${alongR ? `θ = ${(MAN.th[it] * 180 / Math.PI).toFixed(1)}°` : `r = ${MAN.r[ir].toFixed(2)} r_g`}`;
    R.drawAxes(ctx, plot, ax, ay, { dpr: D, xlabel: alongR ? "r [r_g]" : "θ [deg]", ylabel: s.f, title });
    ctx.save(); ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.w, plot.h); ctx.clip();
    R.drawPolyline(ctx, xs, ys.map(y => (lg && !(y > 0) ? NaN : y)), ax, ay, k ? "#eb6834" : "#2a78d6", 1.6, "solid", D);
    ctx.restore();
  });
}
function drawLines(ctx, psi, ax, ay, D) {
  // the movie's levels: n evenly spaced and symmetric about 0 (field_line_levels), white
  let m = 0; for (const v of psi) if (v === v) m = Math.max(m, Math.abs(v));
  const n = Math.max(2, S.nlines | 0), nth = MAN.nth, nr = MAN.nr;
  const sides = S.lines === "both" ? [-1, 1] : S.lines === "left" ? [-1] : [1];
  ctx.strokeStyle = `rgba(255,255,255,${S.lalpha})`; ctx.lineWidth = S.lw * D; ctx.beginPath();
  // levels: n even ones (the movie's), or ψ at footpoints (the general visualizer's preset, adapted to a black
  // hole): through the equator at the listed r, or through the horizon r_H = 1 + sqrt(1 - a^2) at the listed θ
  const near = (c, v) => c.reduce((b, x, j) => (Math.abs(x - v) < Math.abs(c[b] - v) ? j : b), 0);
  const list = String(S.foot || "").split(/[,\s]+/).map(Number).filter(isFinite);
  let levels = [];
  if (S.lineMode === "equator") { const it = near(MAN.th, Math.PI / 2); levels = list.map(rr => psi[it * nr + near(MAN.r, rr)]); }
  else if (S.lineMode === "horizon") {
    const ir = near(MAN.r, 1 + Math.sqrt(1 - (MAN.spin ?? 0.998) ** 2));
    levels = list.map(d => psi[near(MAN.th, d * Math.PI / 180) * nr + ir]);
  } else for (let k = 1; k <= n; k++) levels.push(-m + (2 * m * k) / (n + 1));
  for (const level of levels.filter(v => v === v)) {
    for (const sg of R.contourSegments(psi, nth, nr, level)) {
      const t0 = R.coordAt(MAN.th, sg[0]), r0 = R.coordAt(MAN.r, sg[1]), t1 = R.coordAt(MAN.th, sg[2]), r1 = R.coordAt(MAN.r, sg[3]);
      for (const sgn of sides) {
        ctx.moveTo(ax.to(sgn * r0 * Math.sin(t0)), ay.to(r0 * Math.cos(t0)));
        ctx.lineTo(ax.to(sgn * r1 * Math.sin(t1)), ay.to(r1 * Math.cos(t1)));
      }
    }
  }
  ctx.stroke();
}
function drawPolarGrid(ctx, ax, ay, D) {
  const cx = ax.to(0), cy = ay.to(0), k = ax.to(1) - ax.to(0);
  ctx.strokeStyle = "rgba(128,128,128,0.55)"; ctx.lineWidth = 0.5 * D; ctx.beginPath();
  for (const r of R.niceTicks(0, S.rmax, 4)) if (r > 0 && r < S.rmax) { ctx.moveTo(cx + r * k, cy); ctx.arc(cx, cy, r * k, 0, 2 * Math.PI); }
  for (let a = 0; a < 360; a += 30) { const t = a * Math.PI / 180; ctx.moveTo(cx, cy); ctx.lineTo(cx + S.rmax * k * Math.sin(t), cy - S.rmax * k * Math.cos(t)); }
  ctx.stroke();
}
function drawPolarLabels(ctx, ax, ay, D) {
  const cx = ax.to(0), cy = ay.to(0), k = ax.to(1) - ax.to(0), Rr = S.rmax * k;
  ctx.fillStyle = R.THEME.fg; ctx.font = `${11 * FS * D}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let a = 0; a < 360; a += 30) {                       // the polar angle θ from +z on both halves
    const t = a * Math.PI / 180, lab = `${a <= 180 ? a : 360 - a}°`, o = 14 * FS * D;
    ctx.fillText(lab, cx + (Rr + o) * Math.sin(t), cy - (Rr + o) * Math.cos(t));
  }
  ctx.textAlign = "left";                                    // ring radii down the lower seam
  for (const r of R.niceTicks(0, S.rmax, 4)) if (r > 0 && r < S.rmax) ctx.fillText(`${R.fmt(r)}`, cx + 3 * D, cy + r * k - 7 * FS * D);
  ctx.fillText("r [r_g]", cx + 3 * D, cy + Rr - 8 * FS * D);
}

// ---- hover ---------------------------------------------------------------------------------------------------------
// ---- zoom and pan (as the general visualizer's 2D panels: wheel zooms about the cursor, drag pans, double-click
// resets; 2026-11-05, Aaron) ----------------------------------------------------------------------------------------
let DRAG = null, zoomRaf = 0;
const cvRatio = () => { const c = $("cv"); return c.width / (c.getBoundingClientRect().width || 1); };   // canvas px per CSS px, as drawn
function devXY(ev) { const r = $("cv").getBoundingClientRect(), D = cvRatio(); return [(ev.clientX - r.left) * D, (ev.clientY - r.top) * D]; }
const inPlot = (x, y) => GEO && x >= GEO.plot.x && x < GEO.plot.x + GEO.plot.w && y >= GEO.plot.y && y < GEO.plot.y + GEO.plot.h;
const curView = () => ({ x0: GEO.ax.v0, x1: GEO.ax.v1, z0: GEO.ay.v0, z1: GEO.ay.v1 });
function setView(v) {
  // zoomed back out to (or past) the whole bounds: no view
  const { xa, za } = GEO;
  S.view = v && (v.x1 - v.x0) < (xa[1] - xa[0]) * 0.999 ? v : null;
  if (!zoomRaf) zoomRaf = requestAnimationFrame(() => { zoomRaf = 0; draw(); saveHash(); });
}
$("cv").addEventListener("wheel", ev => {
  const [x, y] = devXY(ev); if (!inPlot(x, y)) return;
  const f = wheelFactor(ev); if (f === 1) return;
  ev.preventDefault();
  const v = curView(), cx = GEO.ax.from(x), cz = GEO.ay.from(y);
  setView({ x0: cx + (v.x0 - cx) * f, x1: cx + (v.x1 - cx) * f, z0: cz + (v.z0 - cz) * f, z1: cz + (v.z1 - cz) * f });
}, { passive: false });
$("cv").addEventListener("mousedown", ev => { const [x, y] = devXY(ev); if (inPlot(x, y)) { DRAG = { x, y, view: curView(), moved: false }; ev.preventDefault(); } });
window.addEventListener("mouseup", () => { if (DRAG) { DRAG = null; $("cv").style.cursor = "crosshair"; } });
window.addEventListener("mousemove", ev => {
  if (!DRAG) return;
  const [x, y] = devXY(ev);
  if (!DRAG.moved && Math.hypot(x - DRAG.x, y - DRAG.y) < 3) return;
  DRAG.moved = true; $("cv").style.cursor = "grabbing";
  const kx = (DRAG.view.x1 - DRAG.view.x0) / GEO.plot.w, kz = (DRAG.view.z1 - DRAG.view.z0) / GEO.plot.h;
  const dx = -(x - DRAG.x) * kx, dz = (y - DRAG.y) * kz, v = DRAG.view;
  S.view = { x0: v.x0 + dx, x1: v.x1 + dx, z0: v.z0 + dz, z1: v.z1 + dz };
  if (!zoomRaf) zoomRaf = requestAnimationFrame(() => { zoomRaf = 0; draw(); saveHash(); });
});
$("cv").addEventListener("dblclick", () => { S.view = null; draw(); saveHash(); });
// click-to-set and text editing (as the general visualizer): a click (not a drag) on a colour bar, an axis, a title
// or an axis label opens its settings; Shift-click on the map sets the 1D cut there
let lastDown = null;
$("cv").addEventListener("mousedown", ev => { lastDown = [ev.clientX, ev.clientY]; });
$("cv").addEventListener("click", ev => {
  if (!GEO || !lastDown || Math.hypot(ev.clientX - lastDown[0], ev.clientY - lastDown[1]) > 3) return;
  const [x, y] = devXY(ev), h = GEO.hits || {}, cx = ev.clientX, cy = ev.clientY;
  if (ev.shiftKey && inPlot(x, y)) {
    const X = GEO.ax.from(x), Z = GEO.ay.from(y);
    if ((S.cut?.mode || "off") === "off") S.cut = { mode: "r", at: 90 };
    S.cut.at = S.cut.mode === "r" ? +(Math.atan2(Math.abs(X), Z) * 180 / Math.PI).toFixed(1) : +Math.hypot(X, Z).toFixed(2);
    return changed();
  }
  for (const k of [0, 1]) if (K.inside(h["cb" + k], x, y)) return colorPopover(k, cx, cy);
  if (K.inside(h.titleL, x, y)) return K.editText(cx, cy, "left title", S.text?.titleL, titleOf(0), v => setText("titleL", v));
  if (K.inside(h.titleR, x, y)) return K.editText(cx, cy, "right title", S.text?.titleR, titleOf(1), v => setText("titleR", v));
  if (K.inside(h.xlabel, x, y)) return K.editText(cx, cy, "x label", S.text?.xlabel, XLAB, v => setText("xlabel", v));
  if (K.inside(h.ylabel, x, y)) return K.editText(cx, cy, "z label", S.text?.ylabel, YLAB, v => setText("ylabel", v));
  if (K.inside(h.xaxis, x, y) || K.inside(h.yaxis, x, y)) return rangePopover(cx, cy);
});
function setText(key, v) { S.text = { ...(S.text || {}) }; if (v == null) delete S.text[key]; else S.text[key] = v; draw(); saveHash(); }
function colorPopover(k, cx, cy) {
  const s = S.sides[k];
  K.popover(cx, cy, `${k ? "right" : "left"} colour bar: ${MAN.fields[s.f].title}`, el => {
    const [lo, hi] = lims(s);
    K.row(el, "scale", K.select([["log", "log"], ["linear", "linear"], ["symlog", "symlog"]], s.scale || "log", v => { s.scale = v; changed(); }));
    K.row(el, "min / max", K.input("number", +lo.toPrecision(4), v => { s.lo = Number(v); changed(); }, { step: "any", style: "width:90px" }),
      K.input("number", +hi.toPrecision(4), v => { s.hi = Number(v); changed(); }, { step: "any", style: "width:90px" }));
    K.row(el, "linthresh", K.input("number", +linth(s).toPrecision(3), v => { s.lt = Number(v) > 0 ? Number(v) : null; changed(); }, { step: "any", style: "width:90px" }));
    K.row(el, "limits", K.button("auto", () => setLims(s, "auto")), K.button("frame", () => setLims(s, "frame")),
      K.button("visible", () => setLims(s, "visible")), K.button("run", () => setLims(s, "run")));
    K.row(el, "colormap", K.select(R.CMAPS.map(c => [c, c]), cmapOf(s), v => { s.cmap = v; changed(); }));
    el.append(K.hint("auto: the movie's limits; frame / visible / run: the 10–90th percentiles of this frame, of the cells now in view, or of every frame."));
  });
}
function rangePopover(cx, cy) {
  const v = curView();
  K.popover(cx, cy, "zoom window [r_g]", el => {
    const set = (key, val) => { const w = curView(); w[key] = Number(val); if (w.x1 > w.x0 && w.z1 > w.z0) { S.view = w; draw(); saveHash(); } };
    K.row(el, "x", K.input("number", +v.x0.toFixed(2), val => set("x0", val), { step: "any", style: "width:80px" }), K.input("number", +v.x1.toFixed(2), val => set("x1", val), { step: "any", style: "width:80px" }));
    K.row(el, "z", K.input("number", +v.z0.toFixed(2), val => set("z0", val), { step: "any", style: "width:80px" }), K.input("number", +v.z1.toFixed(2), val => set("z1", val), { step: "any", style: "width:80px" }));
    K.row(el, null, K.button("reset zoom", () => { S.view = null; draw(); saveHash(); K.closePopover(); }));
    el.append(K.hint("The x and z ranges may differ: the aspect then follows them."));
  });
}
// colour limits from the 10–90th percentiles: "frame" (this dump), "visible" (the cells in view on this side), "run"
// (every dump, loaded as needed); "auto" = the movie's
async function setLims(s, how) {
  const k = S.sides.indexOf(s), pct = a => { a.sort((p, q) => p - q); return [a[Math.floor(0.1 * (a.length - 1))], a[Math.floor(0.9 * (a.length - 1))]]; };
  const keep = x => x === x && ((s.scale || "log") !== "log" || x > 0);
  let a = [];
  if (how === "auto") { s.lo = s.hi = null; return changed(); }
  if (how === "frame") a = [...withOffset(await fieldValues(s.f, MAN.steps[S.i]), s)].filter(keep);
  else if (how === "visible" && GEO) {
    const seen = new Set(), { idx, side } = GEO.map, v = GEO.vals[k];
    for (let j = 0; j < idx.length; j++) if (idx[j] >= 0 && side[j] === k && !seen.has(idx[j])) { seen.add(idx[j]); if (keep(v[idx[j]])) a.push(v[idx[j]]); }
  } else if (how === "run") {
    for (let j = 0; j < MAN.steps.length; j++) {
      $("exportNote").textContent = `limits over the run: dump ${j + 1} / ${MAN.steps.length}`;
      const v = [...withOffset(await fieldValues(s.f, MAN.steps[j]), s)].filter(keep);
      for (let q = 0; q < 3000 && v.length; q++) a.push(v[(Math.random() * v.length) | 0]);
    }
    $("exportNote").textContent = "";
  }
  if (a.length) { [s.lo, s.hi] = pct(a); if (s.lo === s.hi) s.hi = s.lo * 1.01 + 1e-30; }
  changed();
}
function wheelFactor(e) {                                   // ui.js's: one notch ~ ×1.25, clamped
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1, d = e.deltaY * unit;
  if (!d || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return 1;
  return Math.exp(Math.max(-0.7, Math.min(0.7, d * 0.0022)));
}

$("cv").addEventListener("mousemove", ev => {
  if (!GEO || !MAP || DRAG?.moved) return;
  const r = $("cv").getBoundingClientRect(), D = cvRatio(), X = Math.floor((ev.clientX - r.left) * D), Y = Math.floor((ev.clientY - r.top) * D);
  const { plot, ax, ay, vals } = GEO;
  const px = X - plot.x, py = Y - plot.y;
  if (px < 0 || py < 0 || px >= plot.w || py >= plot.h) { $("readout").textContent = ""; return; }
  const k = py * plot.w + px, c = MAP.idx[k], x = ax.from(X + 0.5), z = ay.from(Y + 0.5);
  if (c < 0) { $("readout").textContent = `x = ${x.toFixed(2)}, z = ${z.toFixed(2)} r_g · outside the grid / bounds`; return; }
  const it = Math.floor(c / MAN.nr), ir = c % MAN.nr, f = v => (v === v ? R.fmt(v) : "blank");
  $("readout").textContent = `r = ${MAN.r[ir].toFixed(2)} r_g, θ = ${(MAN.th[it] * 180 / Math.PI).toFixed(1)}° (cell ${it}, ${ir}) · ` +
    `${S.sides[0].f} = ${f(vals[0][c])} · ${S.sides[1].f} = ${f(vals[1][c])}`;
});
$("cv").addEventListener("mouseleave", () => { $("readout").textContent = ""; });

// ---- controls -----------------------------------------------------------------------------------------------------
function opt(sel, value, text) { const o = document.createElement("option"); o.value = value; o.textContent = text; sel.append(o); }
function buildSides() {
  const box = $("sides"); box.innerHTML = "";
  S.sides.forEach((s, k) => {
    const d = document.createElement("div");
    d.innerHTML = `<h3>${k ? "Right" : "Left"}</h3>
      <div class="row"><label>field</label><select data-k="f"></select></div>
      <div class="row"><label>scale</label><span class="seg"><button data-v="log">log</button><button data-v="linear">linear</button><button data-v="symlog">symlog</button></span></div>
      <div class="row" data-k="ltrow"><label>linthresh</label><input type="number" data-k="lt" step="any" style="width:92px"> <span class="hint">symlog's linear range</span></div>
      <div class="row"><label>min / max</label><input type="number" data-k="lo" step="any"><input type="number" data-k="hi" step="any"></div>
      <div class="row"><label></label><button data-a="auto">auto</button><button data-a="frame">frame</button><button data-a="visible">visible</button><button data-a="run">run</button><span class="hint" data-k="dec"></span></div>
      <div class="row"><label>colormap</label><select data-k="cmap"></select></div>
      <div class="row"><label>offset</label><label><input type="checkbox" data-k="off"> +</label><input type="number" data-k="offx" step="any" style="width:92px"><span class="hint">×</span>
        <select data-k="offbase" title="which maximum"><option value="median">median frame max</option><option value="frame">this frame's max</option><option value="run">run max</option></select></div>
      <div class="row"><label></label><span class="hint" data-k="offv"></span></div>`;
    const fsel = d.querySelector('[data-k="f"]'), csel = d.querySelector('[data-k="cmap"]');
    for (const f of Object.keys(MAN.fields)) opt(fsel, f, MAN.fields[f].title);
    for (const c of R.CMAPS) opt(csel, c, c);
    const sync = () => {
      fsel.value = s.f; csel.value = cmapOf(s);
      const [lo, hi] = lims(s);
      d.querySelector('[data-k="lo"]').value = +lo.toPrecision(4); d.querySelector('[data-k="hi"]').value = +hi.toPrecision(4);
      d.querySelectorAll(".seg button").forEach(b => b.classList.toggle("on", b.dataset.v === (s.scale || "log")));
      d.querySelector('[data-k="ltrow"]').style.display = s.scale === "symlog" ? "" : "none";
      d.querySelector('[data-k="lt"]').value = +linth(s).toPrecision(3);
      d.querySelector('[data-k="offbase"]').value = s.offbase || "median";
      d.querySelector('[data-k="off"]').checked = !!s.off; d.querySelector('[data-k="offx"]').value = s.offx ?? 1e-5;
      d.querySelector('[data-k="dec"]').textContent = s.scale === "log" && lo > 0 ? `${Math.log10(hi / lo).toFixed(1)} decades` : "";
    };
    s.sync = sync;
    fsel.addEventListener("change", () => { s.f = fsel.value; s.lo = s.hi = s.cmap = null; s.scale = MAN.fields[s.f].log ? "log" : "linear"; changed(); });
    csel.addEventListener("change", () => { s.cmap = csel.value; changed(); });
    s.syncOff = () => { d.querySelector('[data-k="offv"]').textContent = s.off ? `offset: ${R.fmt(OFFSET[k])}${(s.offbase || "median") === "frame" ? " (this frame)" : " (whole run)"}` : ""; };
    d.querySelector('[data-k="off"]').addEventListener("change", e => { s.off = e.target.checked; changed(); });
    d.querySelector('[data-k="offbase"]').addEventListener("change", e => { s.offbase = e.target.value; changed(); });
    d.querySelector('[data-k="offx"]').addEventListener("change", e => { const v = Number(e.target.value); if (isFinite(v) && v >= 0) s.offx = v; changed(); });
    d.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", () => { s.scale = b.dataset.v; changed(); }));
    d.querySelector('[data-k="lo"]').addEventListener("change", e => { s.lo = Number(e.target.value); changed(); });
    d.querySelector('[data-k="hi"]').addEventListener("change", e => { s.hi = Number(e.target.value); changed(); });
    for (const how of ["auto", "frame", "visible", "run"]) d.querySelector(`[data-a="${how}"]`).addEventListener("click", () => setLims(s, how));
    d.querySelector('[data-k="lt"]').addEventListener("change", e => { const v = Number(e.target.value); s.lt = v > 0 ? v : null; changed(); });
    box.append(d);
  });
}
function syncControls() {
  S.sides.forEach(s => s.sync?.());
  const nr = S.sides.some(s => s.f === "Theta_e_NR");
  $("nrBox").style.display = nr ? "" : "none";
  $("rlow").value = S.rlow ?? MAN.r_low; $("rhigh").value = S.rhigh ?? MAN.r_high;
  const cut = S.scut === undefined ? MAN.sigma_cut : S.scut; $("scut").value = cut ?? "";
  for (const id of ["shape", "lines"]) $(id).querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === S[id]));
  $("circRow").style.display = S.shape === "circle" ? "" : "none"; $("rectRow").style.display = S.shape === "rect" ? "" : "none";
  for (const id of ["rmax", "x0", "x1", "z0", "z1", "nlines", "lw", "lalpha"]) $(id).value = S[id];
  $("polar").checked = S.polar; $("smooth").checked = S.smooth; $("textMode").value = S.textMode || "movie"; $("textMult").value = S.textMult || 1;
  { const pre = ["0", "72", "100", "150", "200", "300", "600"], v = String(S.dpi || 0), man = !pre.includes(v) || $("dpi").value === "manual";
    $("dpi").value = man ? "manual" : v; $("dpiNum").style.display = man ? "" : "none"; if (man && S.dpi) $("dpiNum").value = S.dpi; } $("widthIn").value = S.widthIn > 0 ? S.widthIn : "";
  $("lineMode").value = S.lineMode || "even"; $("foot").value = S.foot ?? "";
  $("nlinesRow").style.display = (S.lineMode || "even") === "even" ? "" : "none";
  $("footRow").style.display = (S.lineMode || "even") === "even" ? "none" : "";
  $("footUnit").textContent = S.lineMode === "horizon" ? "θ in degrees" : "r in r_g";
  const f = S.refs || {};
  $("refCircles").value = f.circles || ""; $("refRays").value = f.rays || ""; $("refXs").value = f.xs || ""; $("refZs").value = f.zs || "";
  $("refColor").value = f.color || "#ffffff"; $("refDash").value = f.dash || "dashed";
  $("cutMode").value = S.cut?.mode || "off"; $("cutAt").value = S.cut?.at ?? ""; $("cacheMB").value = S.cacheMB || 600;
  renderContours();
 $("seam").checked = S.seam; $("fps").value = S.fps; $("loop").checked = S.loop;
}
function changed() { syncControls(); draw(); saveHash(); }
const BOUND_KEYS = ["rmax", "x0", "x1", "z0", "z1"];
function num(id, key, min = -Infinity) { $(id).addEventListener("change", e => { const v = Number(e.target.value); if (e.target.value !== "" && isFinite(v) && v >= min) { S[key] = v; if (BOUND_KEYS.includes(key)) S.view = null; } changed(); }); }
function seg(id, key) { $(id).addEventListener("click", e => { const v = e.target.dataset?.v; if (v) { S[key] = v; if (key === "shape") S.view = null; changed(); } }); }
function wire() {
  seg("shape", "shape"); seg("lines", "lines");
  num("rmax", "rmax", 0.5); num("x0", "x0"); num("x1", "x1"); num("z0", "z0"); num("z1", "z1");
  num("nlines", "nlines", 2); num("lw", "lw", 0.1); num("lalpha", "lalpha", 0.05);
  $("rlow").addEventListener("change", e => { S.rlow = e.target.value === "" ? null : Number(e.target.value); changed(); });
  $("rhigh").addEventListener("change", e => { S.rhigh = e.target.value === "" ? null : Number(e.target.value); changed(); });
  $("scut").addEventListener("change", e => { S.scut = e.target.value === "" ? null : Number(e.target.value); changed(); });
  $("polar").addEventListener("change", e => { S.polar = e.target.checked; changed(); });
  $("smooth").addEventListener("change", e => { S.smooth = e.target.checked; changed(); });
  // dpi: a preset, or "manual" with any value (2026-11-05, Aaron)
  $("dpi").addEventListener("change", e => {
    if (e.target.value === "manual") { $("dpiNum").style.display = ""; $("dpiNum").value = S.dpi || 150; $("dpiNum").focus(); return; }
    S.dpi = Number(e.target.value) || 0; S.rscale = 1; changed();
  });
  $("dpiNum").addEventListener("change", e => { const v = Number(e.target.value); if (v >= 10 && v <= 1200) { S.dpi = v; S.rscale = 1; } changed(); });
  $("widthIn").addEventListener("change", e => { const v = Number(e.target.value); S.widthIn = e.target.value === "" || !(v >= 2) ? 0 : Math.min(60, v); S.width = 0; changed(); });
  $("seam").addEventListener("change", e => { S.seam = e.target.checked; changed(); });
  $("swap").addEventListener("click", () => { S.sides.reverse(); buildSides(); changed(); });
  $("lineMode").addEventListener("change", e => { S.lineMode = e.target.value; if (S.lines === "none") S.lines = "both"; changed(); });
  $("foot").addEventListener("change", e => { S.foot = e.target.value; changed(); });
  const ref = (id, key) => $(id).addEventListener("change", e => { S.refs = { ...(S.refs || {}), [key]: e.target.value }; changed(); });
  ref("refCircles", "circles"); ref("refRays", "rays"); ref("refXs", "xs"); ref("refZs", "zs"); ref("refColor", "color"); ref("refDash", "dash");
  $("cutMode").addEventListener("change", e => { S.cut = { ...(S.cut || {}), mode: e.target.value, at: e.target.value === "theta" ? (S.cut?.mode === "theta" ? S.cut.at : 10) : (S.cut?.mode === "r" ? S.cut.at : 90) }; changed(); });
  $("cutAt").addEventListener("change", e => { const v = Number(e.target.value); if (isFinite(v)) S.cut = { ...(S.cut || {}), at: v }; changed(); });
  $("addContour").addEventListener("click", () => { S.contours = [...(S.contours || []), { f: "sigma", levels: "1", side: "both", color: "#ffffff", lw: 1 }]; changed(); });
  $("cacheMB").addEventListener("change", e => { const v = Number(e.target.value); if (v >= 50) S.cacheMB = v; saveHash(); });
  $("precache").addEventListener("click", precache);
  $("undo").addEventListener("click", () => H.undo()); $("redo").addEventListener("click", () => H.redo());
  $("resetZoom").addEventListener("click", () => { S.view = null; changed(); });
  $("resetBounds").addEventListener("click", () => { S.view = null; S.rmax = S.x0 = S.x1 = S.z0 = S.z1 = null; fixState(); changed(); });
  $("fps").addEventListener("change", e => { S.fps = Math.max(1, Math.min(60, Number(e.target.value) || 10)); saveHash(); });
  $("loop").addEventListener("change", e => { S.loop = e.target.checked; saveHash(); });
  $("slider").addEventListener("input", e => { S.i = Number(e.target.value); draw(); });
  $("slider").addEventListener("change", () => { prefetch(); saveHash(); });
  $("play").addEventListener("click", () => setPlaying(!playing));
  $("first").addEventListener("click", () => step(-Infinity));
  $("prev").addEventListener("click", () => step(-1));
  $("next").addEventListener("click", () => step(1));
  window.addEventListener("keydown", e => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
    if (e.key === " ") { e.preventDefault(); setPlaying(!playing); }
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
  });
  let rz; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(draw, 120); });
  // the Export box saves everything (the map, and the cut when it is on); each tile has its own PNG / MP4 (2026-11-05)
  $("png").addEventListener("click", () => savePNG(compose, `${movieName()}_t${MAN.times[S.i].toFixed(0)}`));
  $("mapPng").addEventListener("click", () => savePNG(() => $("cv"), `${movieName()}_map_t${MAN.times[S.i].toFixed(0)}`));
  $("mapMp4").addEventListener("click", () => makeMovie(() => $("cv"), `${movieName()}_map`));
  $("cutPng").addEventListener("click", () => savePNG(() => $("cutcv"), `${movieName()}_cut_t${MAN.times[S.i].toFixed(0)}`));
  $("cutMp4").addEventListener("click", () => makeMovie(() => $("cutcv"), `${movieName()}_cut`));
  $("textMode").addEventListener("change", e => { S.textMode = e.target.value; changed(); });
  $("textMult").addEventListener("change", e => { const v = Number(e.target.value); S.textMult = v > 0 ? Math.min(5, v) : 1; changed(); });
  $("movie").addEventListener("click", () => makeMovie());
}
function step(d) {
  const n = MAN.steps.length;
  S.i = d === -Infinity ? 0 : S.loop ? (((S.i + d) % n) + n) % n : Math.max(0, Math.min(n - 1, S.i + d));
  draw(); prefetch(); saveHash();
}
async function tick() {
  if (!playing) return;
  const t0 = performance.now();
  if (S.i + 1 >= MAN.steps.length && !S.loop) { setPlaying(false); return; }
  S.i = (S.i + 1) % MAN.steps.length; await draw(); prefetch();
  setTimeout(tick, Math.max(0, 1000 / S.fps - (performance.now() - t0)));
}
function setPlaying(on) {
  // at the last frame with loop off, play starts the movie again from the first frame (2026-11-05, Aaron)
  if (on && !S.loop && S.i >= MAN.steps.length - 1) { S.i = 0; $("slider").value = 0; }
  playing = on; $("play").textContent = on ? "❚❚" : "▶";
  if (on) draw().then(() => setTimeout(tick, 1000 / S.fps)); else saveHash();
}

// ---- export ----------------------------------------------------------------------------------------------------------
// the contour rows (Tools box): field, levels, side, colour, width, remove
function renderContours() {
  const box = $("contourList"); box.replaceChildren();
  (S.contours || []).forEach((c, k) => {
    const upd = (key, v) => { S.contours = S.contours.map((x, j) => (j === k ? { ...x, [key]: v } : x)); changed(); };
    const r = document.createElement("div"); r.className = "row";
    r.append(K.select(Object.keys(MAN.fields).map(f => [f, f]), c.f, v => upd("f", v)),
      K.input("text", c.levels, v => upd("levels", v), { style: "width:70px", title: "levels, comma separated" }),
      K.select([["both", "both"], ["left", "left"], ["right", "right"]], c.side || "both", v => upd("side", v)),
      K.input("color", c.color || "#ffffff", v => upd("color", v)),
      K.input("number", c.lw || 1, v => upd("lw", Number(v) || 1), { step: "0.1", min: "0.2", style: "width:46px", title: "width" }),
      K.button("×", () => { S.contours = S.contours.filter((_, j) => j !== k); changed(); }));
    box.append(r);
  });
}
// precache: every frame of every field the view needs, a few at a time (button again: stop)
let PRE = null;
async function precache() {
  if (PRE) { PRE.stop = true; return; }
  PRE = { stop: false }; $("precache").textContent = "stop";
  const fields = [...neededFields()], jobs = MAN.steps.flatMap(st => fields.map(f => [f, st]));
  const per = MAN.nth * MAN.nr * 4 / 1e6, fit = Math.floor((S.cacheMB || 600) / per);
  let done = 0;
  for (let j = 0; j < jobs.length && !PRE.stop; j += 4) {
    await Promise.all(jobs.slice(j, j + 4).map(([f, st]) => load(f, st, "low").catch(() => {})));
    done = Math.min(jobs.length, j + 4);
    $("precacheNote").textContent = `${done} / ${jobs.length} files${jobs.length > fit ? ` (cache holds ${fit}: raise "cache")` : ""}`;
  }
  PRE = null; $("precache").textContent = "precache";
}
// the state as saved (URL, undo, views), and applying one (undo/redo, a saved view)
const stateJSON = () => JSON.stringify({ ...S, sides: S.sides.map(({ sync, syncOff, ...s }) => s) });
async function applyState(json) {
  const o = JSON.parse(json);
  Object.assign(S, o);
  if (AVAIL.some(([d]) => d === S.ds) && BASE !== `../data/fluid_d${S.ds}/`) { useD(S.ds); $("dsel").value = S.ds; $("slider").max = MAN.steps.length - 1; }
  S.i = Math.max(0, Math.min(MAN.steps.length - 1, S.i));
  MAP = null; fixState(); buildSides(); syncControls();
  history.replaceState(null, "", "#" + encodeURIComponent(stateJSON()));
  await draw();
}
const H = K.history(stateJSON, applyState);
const movieName = () => `split_${S.sides[0].f}_${S.sides[1].f}_d${S.ds}_${S.shape === "circle" ? `r${S.rmax}` : `x${S.x0}_${S.x1}_z${S.z0}_${S.z1}`}`.replace(/[^\w.\-]/g, "_");
const cutOn = () => S.cut?.mode === "r" || S.cut?.mode === "theta";
function compose() {                                          // the map, and below it the cut when it is on
  const a = $("cv"), b = $("cutcv");
  if (!cutOn()) return a;
  const out = document.createElement("canvas"); out.width = Math.max(a.width, b.width); out.height = a.height + b.height;
  const ctx = out.getContext("2d"); ctx.fillStyle = R.THEME.bg; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(a, 0, 0); ctx.drawImage(b, 0, a.height);
  return out;
}
async function savePNG(grab, name) {
  K.exporting(true);
  try {
    await draw();
    const a = document.createElement("a"); a.href = grab().toDataURL("image/png"); a.download = `${name}.png`; a.click();
  } finally { K.exporting(false); draw(); }
}
async function makeMovie(grab = compose, name = null) {
  const note = $("exportNote");
  if (!hasMovieApi) { note.textContent = "MP4 needs serve.py with ffmpeg"; return; }
  const M = K.movieStart(); if (!M) return;                  // a second click on its button stops it
  setPlaying(false);
  const job = "fl" + Date.now().toString(36), i0 = S.i;
  K.exporting(true);                                          // the frames are drawn light
  try {
  for (let i = 0; i < MAN.steps.length; i++) {
    S.i = i; await draw(); prefetch();
    const blob = await new Promise(res => grab().toBlob(res, "image/png"));
    const r = await fetch(`/api/movie/frame?job=${job}&i=${i}`, { method: "POST", headers: { "Content-Type": "image/png" }, body: blob });
    if (!r.ok) { const e = (await r.json()).error; note.textContent = `frame ${i}: ${e}`; K.movieEnd(`MP4 failed at frame ${i}: ${e}`); return; }
    K.movieProgress(i + 1, MAN.steps.length);
    if (M.cancel) {
      await fetch("/api/movie/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job }) }).catch(() => {});
      note.textContent = "MP4 stopped"; K.movieEnd("MP4 stopped; nothing written");
      return;
    }
    note.textContent = `MP4: frame ${i + 1} / ${MAN.steps.length}`;
  }
  } finally { K.exporting(false); }
  const r = await fetch("/api/movie/finish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job, name: name ?? movieName(), fps: S.fps }) });
  const j = await r.json();
  // the written movie as a link (2026-11-13, Aaron: "made clickable, so I can just go right to it")
  if (j.ok) {
    const a = document.createElement("a");
    a.href = "/" + j.file; a.target = "_blank"; a.rel = "noopener"; a.textContent = j.file;
    note.replaceChildren("wrote ", a);
  } else note.textContent = `ffmpeg: ${j.error}`;
  K.movieEnd(j.ok ? `MP4 saved: A-Visualizer/visualizer/${j.file}` : `ffmpeg failed: ${j.error}`);
  S.i = i0; draw();
}

// ---- URL state ---------------------------------------------------------------------------------------------------
let hashTimer;
function saveHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    history.replaceState(null, "", "#" + encodeURIComponent(stateJSON()));
    H.record();
  }, 150);
}
function loadHash() {
  try { const o = JSON.parse(decodeURIComponent(location.hash.slice(1))); if (o && typeof o === "object") Object.assign(S, o); } catch { /* none */ }
}

// ---- start -------------------------------------------------------------------------------------------------------------
// switch to the export of coarse-graining d (2026-11-05, Aaron: "another option to pick what d level I want")
function useD(d) {
  const hit = AVAIL.find(([x]) => x === d);
  S.ds = hit[0]; MAN = hit[1]; BASE = `../data/fluid_d${S.ds}/`; MAP = null;
  const mb = (MAN.nth * MAN.nr * 4 / 1e6).toFixed(MAN.nth > 512 ? 0 : 2);
  $("status").textContent = `${MAN.run} · d = ${S.ds} (${MAN.nth}×${MAN.nr} cells) · ${MAN.steps.length} dumps, every ${MAN.steps[1] - MAN.steps[0] || 0}`;
  $("dinfo").textContent = `${MAN.nth}×${MAN.nr} cells, ${mb} MB per field and frame`;
}
async function start() {
  loadHash();
  for (const d of DS_TRY) {
    try { const r = await fetch(`../data/fluid_d${d}/manifest.json`, { cache: "no-store" }); if (r.ok) AVAIL.push([d, await r.json()]); } catch { /* not exported */ }
  }
  if (!AVAIL.length) { $("status").textContent = "no data/fluid_d<d>/: run gr/export_fluid.py"; return; }
  const hit = AVAIL.find(([d]) => d === S.ds) || AVAIL[0];
  useD(hit[0]);
  for (const [d] of AVAIL) opt($("dsel"), d, `d = ${d}`);
  $("dsel").value = S.ds;
  $("dsel").addEventListener("change", async e => {        // keep the time: the nearest dump of the new d
    const t = MAN.times[S.i]; useD(Number(e.target.value));
    S.i = MAN.times.reduce((b, x, j) => (Math.abs(x - t) < Math.abs(MAN.times[b] - t) ? j : b), 0);
    $("slider").max = MAN.steps.length - 1; changed(); prefetch();
  });
  try { const ping = await (await fetch("/api/ping")).json(); hasMovieApi = (ping.features || []).includes("movie"); } catch { hasMovieApi = false; }
  S.i = Math.max(0, Math.min(MAN.steps.length - 1, S.i));
  K.initExportLight();
  K.initTheme(() => draw());
  fixState(); buildSides(); wire(); syncControls();
  $("slider").max = MAN.steps.length - 1;
  await draw(); prefetch();
  H.record();
  K.viewsBox("fluidpage", stateJSON, applyState);
}
start();
