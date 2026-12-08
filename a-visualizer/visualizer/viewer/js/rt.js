// rt.js — the GR RT page (rt.html), 2026-11-05 (Aaron: "a browser renderer to show the RT images but with the
// choice of controlling when you're seeing them, at what R_high, pair plasma or relabeled, frequency, and what
// inclination", with the add-ons planned that day: T_b colour scales (shared over the run / per frame / manual,
// linear or log), the light curve with a cursor, a second image to compare, the 20 µas blur, the time-averaged
// image, a hover readout, the dump-1450 inclination snapshots, PNG and MP4 export).
// Later the same day (Aaron, as the general visualizer's 2D panels): zoom and pan (wheel, drag, double-click), a
// symlog scale, the "visible area" range, click-to-set (color bar, axis numbers, title and labels), T_b contours,
// reference circles and lines, 1D cuts, undo / redo, saved views, and precaching a whole run.
// Reads the store written by gr/export_rt.py (data/rt_index.json + one dataset per reading, inclination and
// R_high) through data.js's Store (float16 frames, byte-bounded cache); draws with render.js.
import { Store } from "./data.js";
import * as R from "./render.js";
import * as K from "./pagekit.js";
const hasMathLabel = s => /(^|[^\\])\$/.test(s);
// the RT movie frames' text: 10 pt tick labels on a ~4.4 in image, ~3.2% of its side
const MOVIE_TICK_FRAC = 0.042;      // 2026-11-08 (Aaron: labels too small in the frames): was 0.032

const $ = id => document.getElementById(id);
const uniq = a => [...new Set(a)];
const nearest = (arr, v) => arr.reduce((b, x) => (Math.abs(x - v) < Math.abs(b - v) ? x : b), arr[0]);
const store = new Store("../data/", 1.5e9);
const PANE_COLORS = ["#2a78d6", "#eb6834"];
let IDX = null;                                   // rt_index.json
let SCAT = null;                                  // data/rt_scatter/index.json (gr/scatter_kernel.py), null: none
let T = [];                                       // the timeline: sorted times of the shown movies
let playing = false, drawSeq = 0, hasMovieApi = false;

const S = {                                       // the page state (kept in the URL hash)
  view: "frame", blur: false, compare: false, scale: "linear", range: "run", vmax: null, decades: 3,
  scatter: false,             // 2026-12-07 (Aaron): Sgr A* interstellar scattering (ehtim's ensemble average), beside the blur
  eblur: false,               // 2026-12-07 (Aaron): ehtim's own 20 µas blur (blur_circ), beside the scattering; excludes "blur"
  cmap: "afmhot", link: true, fps: 8, loop: true, t: null,
  want: null,                 // the time last chosen (kept across option changes; 2026-11-05, Aaron: "you should be put on the same timestep")
  units: "rg",                // 2026-11-05 (Aaron): axes in r_g or the equivalent µas (θ_g per r_g, manifest rt.rg_uas)
  fade: true, fadeS: 0.7,     // 2026-11-05 (Aaron): "fade into" the newly chosen simulation, 0.5-1 s, adjustable
  // 2026-11-05 (Aaron: "set the display resolution"): render scale (canvas px per screen px, times the screen's
  // ratio), the image's side in CSS px (0: fit), and smooth (interpolated) or sharp (one block per pixel) display
  // size and dpi (2026-11-05, Aaron), as matplotlib's figsize and dpi: each image's side is sizeIn inches (0: fit;
  // 1 in = 96 CSS px on screen), drawn at dpi pixels per inch (0: the screen's own); exports are inches × dpi pixels
  rscale: 1, size: 0, sizeIn: 0, dpi: 0, smoothImg: true,
  lcShow: true, lcH: 190, lcW: 0,   // 2026-11-09 (Aaron): the light curve optional; its height and width (CSS px; width
                                    // 0: fit the column), set in the boxes or by dragging its corner grip, as the image
  textMode: "movie", textMult: 1,   // text: "movie" (proportional to the image, as the movie frames) or "fixed" px
  panels: [{ reading: "relabeled", inc: 60, rh: 20, f: "230GHz", d: 4 }, { reading: "relabeled", inc: 60, rh: 100, f: "230GHz", d: 4 }],
  // 2026-11-05 (Aaron, as the general visualizer). "view" above is the frame / time-average choice, so the zoom
  // window is "zoom": {x0, x1, y0, y1} in r_g (α, β), shared by both panes; null = the whole ±30 r_g image.
  zoom: null,
  linthresh: null,            // symlog's linear range, K (null: 1/100 of the color max)
  text: {},                   // text overrides {xlabel, ylabel, cbar} ($...$ LaTeX); a pane's title: panels[k].title
  contours: [],               // [{levels: "1e9, 5e9" | "50%, 90%" (of the frame's max), color, width, on}]
  refs: [],                   // [{kind: "circle" | "alpha" | "beta", values: "5, 10" (r_g), color, dash, width, on}]
  // 2026-11-08 (Aaron: "manual ticks"): tick values in place of the automatic ones, null = automatic. cbar in K
  // (shown in the color bar's own unit), x and y in r_g (shown in the axes' unit)
  ticks: { cbar: null, x: null, y: null },
  cut: { dir: "off", at: 0 }, // 1D cut: "alpha" = along α at β = at, "beta" = along β at α = at (r_g)
  cacheMB: 1500,              // the frame cache's byte limit (MB)
};
const DEFAULTS = JSON.parse(JSON.stringify(S));      // what a state without a key gets (old hashes, saved views)
const PANES = [];                                 // runtime: {cfg, el, run, src, lc, vals, geo}

// ---- datasets ------------------------------------------------------------------------------------------------
// d: the coarse-graining of the traced fluid (2026-11-05, Aaron: "an option for d"); 4 is production, others are
// test sets (export_rt.py takes every d with the production tag)
const dOf = x => x.ds ?? 4;
const inD = p => IDX.datasets.filter(d => dOf(d) === (p.d ?? 4));
const dsOf = p => inD(p).find(d => d.reading === p.reading && d.inc === p.inc && (p.reading === "pair" || d.rhigh === p.rh));
// readings: "pair", "relabeled" (n_e = 1e6 cm^-3) and "relabeled24" (relabeled, normalized to 2.4 Jy at 230 GHz;
// 2026-11-08, Aaron); both relabeled readings have an R_high menu
const hasRh = r => r !== "pair";
const READING_LABEL = { pair: "pair plasma", relabeled: "relabeled (ions)", relabeled24: "relabeled (ions), 2.4 Jy" };
const readingTag = p => p.reading === "pair" ? "pair" : (p.reading === "relabeled24" ? "n24Jy_" : "") + "Rh" + p.rh;
const freqsOf = d => Object.entries(d.freqs).sort((a, b) => a[1].hz - b[1].hz);
function fix(p) {                                  // make a selection valid, keeping what can be kept
  const dss = uniq(IDX.datasets.map(dOf)).sort((a, b) => a - b);
  if (!dss.includes(p.d ?? 4)) p.d = dss.includes(4) ? 4 : dss[0];
  p.d = p.d ?? 4;
  const readings = uniq(inD(p).map(d => d.reading));
  if (!readings.includes(p.reading)) p.reading = readings[0];
  const incs = uniq(inD(p).filter(d => d.reading === p.reading).map(d => d.inc)).sort((a, b) => a - b);
  if (!incs.includes(p.inc)) p.inc = nearest(incs, p.inc ?? 60);
  if (hasRh(p.reading)) {
    const rhs = inD(p).filter(d => d.reading === p.reading && d.inc === p.inc).map(d => d.rhigh);
    if (!rhs.includes(p.rh)) p.rh = nearest(rhs, p.rh ?? 20);
  }
  const fs = freqsOf(dsOf(p)).map(e => e[0]);
  if (!fs.includes(p.f)) p.f = fs.includes("230GHz") ? "230GHz" : fs.includes("16MHz") ? "16MHz" : fs[0];
  return p;
}
// ---- Sgr A* scattering (2026-12-07, Aaron: "add the option ... right next to the Gaussian blur option") ---------
// ehtim's ensemble-average scattering kernel (ScatteringModel(), the dipole model: 23.4 x 11.9 µas at PA 81.9° at
// 230 GHz), precomputed by gr/scatter_kernel.py as the FFT multiplier for each (frequency, pixel size) and checked
// there against ehtim's own blur. The image is taken at position angle 0 (north up = +β, east left = −α). It is
// applied here, after a frame is loaded, to whatever the pane shows (frame or time average, blurred or not: both
// are convolutions, so the order does not matter). Not offered where the kernel would wrap round the field (86 GHz)
// or at MHz (the λ² kernel is degrees wide). Flux is kept; negative ringing (< 1e-6 of the peak) is clipped.
const FFT = new Map();                                       // n -> {rev, cos, sin}
function fftPlan(n) {
  if (FFT.has(n)) return FFT.get(n);
  const bits = Math.log2(n), rev = new Uint32Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  const plan = { rev, cos, sin }; FFT.set(n, plan); return plan;
}
// in-place radix-2 FFT of n points at re[o + k*st], im[o + k*st]; inv: the inverse without the 1/n
function fft1(re, im, o, st, n, plan, inv, tr, ti) {
  for (let k = 0; k < n; k++) { const j = plan.rev[k]; tr[k] = re[o + j * st]; ti[k] = im[o + j * st]; }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
      const c = plan.cos[k * step], sn = inv ? plan.sin[k * step] : -plan.sin[k * step];
      const a = i + k, b = a + h, xr = tr[b] * c - ti[b] * sn, xi = tr[b] * sn + ti[b] * c;
      tr[b] = tr[a] - xr; ti[b] = ti[a] - xi; tr[a] += xr; ti[a] += xi;
    }
  }
  for (let k = 0; k < n; k++) { re[o + k * st] = tr[k]; im[o + k * st] = ti[k]; }
}
function fft2(re, im, n, inv) {
  const plan = fftPlan(n), tr = new Float64Array(n), ti = new Float64Array(n);
  for (let r = 0; r < n; r++) fft1(re, im, r * n, 1, n, plan, inv, tr, ti);
  for (let c = 0; c < n; c++) fft1(re, im, c, n, n, plan, inv, tr, ti);
}
/** The image (Float32Array, [y][x], n²) convolved with the kernel whose FFT multiplier is mult ([ky][kx]). */
function convolveFFT(a, mult, n) {
  const re = new Float64Array(n * n), im = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++) { const v = a[i]; re[i] = v === v ? v : 0; }
  fft2(re, im, n, false);
  for (let i = 0; i < n * n; i++) { re[i] *= mult[i]; im[i] *= mult[i]; }
  fft2(re, im, n, true);
  const out = new Float32Array(n * n), s = 1 / (n * n);
  for (let i = 0; i < n * n; i++) out[i] = a[i] === a[i] ? Math.max(0, re[i] * s) : NaN;
  return out;
}
const KERNELS = new Map();                                   // file -> Promise<Float32Array>
const kernelData = f => KERNELS.get(f) ?? (KERNELS.set(f, fetch(`../data/rt_scatter/${f}`)
  .then(r => { if (!r.ok) throw new Error(`rt_scatter/${f}: ${r.status}`); return r.arrayBuffer(); })
  .then(b => new Float32Array(b))
  .catch(e => { KERNELS.delete(f); throw e; })), KERNELS.get(f));
/** The kernel entry for a pane ({file, maj_uas, ...}), or {why} when scattering is not offered there. */
function scatterKernel(p, run) {
  if (!SCAT) return { why: "no data/rt_scatter/index.json: run gr/scatter_kernel.py" };
  const cam = run.m.rt.camera, ps = 2 * cam.fov_rg * run.m.rt.rg_uas / cam.npix;
  const k = SCAT.kernels.find(x => x.freq === p.f && x.npix === cam.npix && Math.abs(x.psize_uas - ps) < 1e-5 * ps);
  const f = dsOf(p).freqs[p.f];
  if (!k) return { why: f.hz < 1e10 ? `Sgr A* scattering is for GHz frequencies (at ${f.label} its kernel is degrees wide): not applied`
                                    : `no scattering kernel for ${f.label} at this pixel size: run gr/scatter_kernel.py` };
  return k.file ? k : { why: `Sgr A* scattering not applied at ${f.label}: ${k.why}` };
}
// ehtim's blur_circ(20 µas) (2026-12-07, Aaron: "the ehtim blurring ... as a checkbox"): scipy's
// gaussian_filter with its defaults, i.e. a sampled Gaussian cut at 4σ (radius int(4σ + 0.5)), normalized, along
// each axis, with the edge mirrored ("reflect": d c b a | a b c d). It differs from the stored 20 µas blur (an
// FFT, periodic) only near the edges (< 1e-4 of the peak inside 64 pixels of them; m8_ehtim_check.py).
function gaussReflect(a, n, sig) {
  const r = Math.floor(4 * sig + 0.5), w = new Float64Array(2 * r + 1);
  let sw = 0; for (let k = -r; k <= r; k++) { w[k + r] = Math.exp(-0.5 * k * k / (sig * sig)); sw += w[k + r]; }
  for (let k = 0; k < w.length; k++) w[k] /= sw;
  const idx = i => { while (i < 0 || i >= n) i = i < 0 ? -i - 1 : 2 * n - i - 1; return i; };
  const src = new Float64Array(n * n), tmp = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++) { const v = a[i]; src[i] = v === v ? v : 0; }
  for (let y = 0; y < n; y++) { const o = y * n;                          // along rows (x)
    for (let x = 0; x < n; x++) { let acc = 0; for (let k = -r; k <= r; k++) acc += w[k + r] * src[o + idx(x + k)]; tmp[o + x] = acc; } }
  const out = new Float32Array(n * n);
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {                // along columns (y)
    let acc = 0; for (let k = -r; k <= r; k++) acc += w[k + r] * tmp[idx(y + k) * n + x];
    out[y * n + x] = a[y * n + x] === a[y * n + x] ? acc : NaN;
  }
  return out;
}
/** A source that serves its base source's frames through `ops` (ehtim's blur, the scattering kernel), applied in
 *  the browser. Low-priority requests (prefetch) only warm the base frame; a few processed frames are kept. The
 *  colour-range statistics are those of `stats` (the stored 20 µas blur when ehtim's blur is on, else the base)
 *  times `ratio`, the peak the operations keep, measured once on the pane's time average (or its frame). */
class ProcSource {
  constructor(base, ops, stats, ratio) {
    this.base = base; this.ops = ops; this.ratio = ratio; this.done = new Map();
    const st = stats.q.stats, sc = a => a.map(v => (v == null ? v : v * ratio));
    this.q = { ...base.q, stats: { min: sc(st.min), max: sc(st.max), minpos: sc(st.minpos) } };
  }
  get hasTime() { return this.base.hasTime; } get steps() { return this.base.steps; } get times() { return this.base.times; }
  get nFrames() { return this.base.nFrames; } get frameBytes() { return this.base.frameBytes; }
  indexAt(t) { return this.base.indexAt(t); }
  compactFrame(...a) { return this.base.compactFrame(...a); }
  apply(a) { return this.ops.reduce((x, f) => f(x), a); }
  frame(i, low = false, cols = null, prio = "high") {
    if (low) return this.base.frame(i, low, cols, prio);
    if (!this.done.has(i)) {
      this.done.set(i, this.base.frame(i, false, null, prio).then(a => this.apply(a)));
      while (this.done.size > 24) this.done.delete(this.done.keys().next().value);
    }
    return this.done.get(i);
  }
}
const maxOf = a => { let m = 0; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; };
/** The pane's source with ehtim's blur and / or the scattering applied: {src, why}; src is `base` itself when
 *  neither is on. Works only on its arguments (the base source and a copy of the options taken before any await),
 *  so a later option change cannot leak into it; loadPane keeps the result only if it is still the newest load. */
async function procSource(base, run, p, qn, o) {
  const cam = run.m.rt.camera, n = cam.npix, ps = 2 * cam.fov_rg * run.m.rt.rg_uas / n, ops = [];
  let why = "";
  if (o.eblur) { const sig = (IDX.beam_uas ?? 20) / (2 * Math.sqrt(2 * Math.log(2))) / ps; ops.push(a => gaussReflect(a, n, sig)); }
  if (o.scatter) {
    const k = scatterKernel(p, run);
    if (k.file) { const mult = await kernelData(k.file); ops.push(a => convolveFFT(a, mult, n)); } else why = k.why;
  }
  if (!ops.length) return { src: base, why };
  const has = q => !!run.m.quantities[q];
  const statsQ = o.eblur ? (qn.mean ? "Tbmeanblur_" : "Tbblur_") + p.f : qn.q;
  const stats = has(statsQ) ? run.source(statsQ) : base;
  // the peak kept: the processed time average against the stats' time average (else this frame against its own)
  const mData = (o.blur ? "Tbmeanblur_" : "Tbmean_") + p.f, mStats = o.eblur ? "Tbmeanblur_" + p.f : mData;
  let a, b;
  if (has(mData) && has(mStats)) { a = await run.source(mData).frame(0); b = await run.source(mStats).frame(0); }
  else { const i = base.hasTime ? base.indexAt(o.t ?? 0) : 0; a = await base.frame(i); b = stats === base ? a : await stats.frame(i); }
  const m0 = maxOf(b), m1 = maxOf(ops.reduce((x, f) => f(x), a));
  return { src: new ProcSource(base, ops, stats, m0 > 0 ? m1 / m0 : 1), why };
}

function qName(p, d) {                             // the stored quantity this pane shows (and why, if not the asked one)
  const mean = S.view === "mean" && (d.freqs[p.f].nmean ?? 0) >= 2;
  return { q: (mean ? (S.blur ? "Tbmeanblur_" : "Tbmean_") : (S.blur ? "Tbblur_" : "Tb_")) + p.f, mean,
           why: S.view === "mean" && !mean ? "a single frame has no time average: showing the frame" : "" };
}

// ---- resizing by dragging (2026-11-09, Aaron): the corner grip sets the image's side (S.sizeIn, as the size box);
// a double-click on it goes back to fitting the pane --------------------------------------------------------------
function gripDrag(g, k) {
  let start = null, raf = 0;
  const sideNow = () => { const P = PANES[k], c = P.el.canvas; return (P.geo?.plot?.w || 0) / cvRatio(c); };
  g.addEventListener("pointerdown", e => {
    e.preventDefault(); e.stopPropagation(); g.setPointerCapture(e.pointerId);
    start = { x: e.clientX, y: e.clientY, side: sideNow() };
  });
  g.addEventListener("pointermove", e => {
    if (!start) return;
    const d = Math.abs(e.clientX - start.x) > Math.abs(e.clientY - start.y) ? e.clientX - start.x : e.clientY - start.y;
    S.sizeIn = Math.min(40, Math.max(1, (start.side + d) / 96)); S.size = 0;
    $("sizeIn").value = S.sizeIn.toFixed(1);
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; drawAll(); });
  });
  const end = e => { if (!start) return; start = null; try { g.releasePointerCapture(e.pointerId); } catch (_) {} saveHash(); };
  g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);
  g.addEventListener("dblclick", e => { e.stopPropagation(); S.sizeIn = 0; S.size = 0; $("sizeIn").value = ""; drawAll(); saveHash(); });
}

// ---- the panes -------------------------------------------------------------------------------------------------
function opt(sel, value, text, disabled = false) {
  const o = document.createElement("option"); o.value = value; o.textContent = text; o.disabled = disabled; sel.append(o); return o;
}
function buildPane(k) {
  const root = document.createElement("div"); root.className = "pane box";
  root.innerHTML = `<div class="sel"><span class="tilex"><button data-x="png" title="save this image as PNG">PNG</button><button data-x="mp4" title="this image as an MP4 of the run">MP4</button></span>
    <span class="tag" style="color:${PANE_COLORS[k]}">${"AB"[k]}</span>
    <select data-k="reading" title="reading"></select><select data-k="inc" title="inclination"></select>
    <select data-k="rh" title="R_high"></select><select data-k="f" title="frequency"></select>
    <select data-k="d" title="coarse-graining d of the traced fluid"></select></div>
    <div class="cwrap"><canvas></canvas><div class="grip" title="drag to resize the image; double-click: fit the pane"></div></div><div class="readout"></div><div class="note"></div>`;
  // the tile's own export (2026-11-05, Aaron: "save specific tiles"); the Export box saves everything
  root.querySelector('[data-x="png"]').addEventListener("click", () => savePNG(() => PANES[k].el.canvas, `${paneFile(S.panels[k])}_t${S.t.toFixed(0)}`));
  root.querySelector('[data-x="mp4"]').addEventListener("click", () => makeMovie(() => PANES[k].el.canvas, paneFile(S.panels[k])));
  gripDrag(root.querySelector(".grip"), k);
  const el = { root, canvas: root.querySelector("canvas"), readout: root.querySelector(".readout"), note: root.querySelector(".note"),
               sel: Object.fromEntries([...root.querySelectorAll("select")].map(s => [s.dataset.k, s])) };
  for (const [key, s] of Object.entries(el.sel)) s.addEventListener("change", async () => {
    const p = S.panels[k], v = s.value;
    p[key] = key === "reading" || key === "f" ? v : Number(v);
    const ov = fadeFrom(k);
    fix(p); await loadPane(k); fillSelects(k); rebuildTimeline(); await drawAll(); fadeOut(ov); saveHash();
  });
  el.canvas.addEventListener("mousemove", e => hover(k, e));
  el.canvas.addEventListener("mouseleave", () => { PANES[k].el.readout.textContent = ""; });
  el.canvas.addEventListener("wheel", e => wheelZoom(k, e), { passive: false });
  el.canvas.addEventListener("mousedown", e => pressDown(k, e));
  el.canvas.addEventListener("dblclick", e => { const [x, y] = devXY(k, e); if (inPlot(k, x, y)) setZoom(null); });
  return el;
}
function fillSelects(k) {
  const p = S.panels[k], s = PANES[k].el.sel;
  for (const x of Object.values(s)) x.innerHTML = "";
  for (const dd of uniq(IDX.datasets.map(dOf)).sort((a, b) => a - b)) {
    const n = Math.max(...IDX.datasets.filter(x => dOf(x) === dd).map(x => x.frames));
    opt(s.d, dd, `d = ${dd}${dd === 4 ? "" : n < 10 ? ` (test: ${n} dumps)` : ""}`);
  }
  const readings = uniq(inD(p).map(d => d.reading));
  for (const r of readings) opt(s.reading, r, READING_LABEL[r] ?? r);
  const ds = inD(p).filter(d => d.reading === p.reading);
  for (const inc of uniq(ds.map(d => d.inc)).sort((a, b) => a - b)) {
    const full = ds.some(d => d.inc === inc && d.frames > 1);
    opt(s.inc, inc, `i = ${inc}°${full ? "" : " (1450)"}`);
  }
  s.rh.style.display = hasRh(p.reading) ? "" : "none";
  if (hasRh(p.reading)) {
    for (const rh of uniq(ds.map(d => d.rhigh)).sort((a, b) => a - b)) {
      const d = ds.find(x => x.rhigh === rh && x.inc === p.inc);
      opt(s.rh, rh, `R_high = ${rh}${d && d.frames === 1 ? " (1450)" : ""}`, !d);
    }
  }
  for (const [fk, f] of freqsOf(dsOf(p))) opt(s.f, fk, f.label + (f.frames === 1 ? " (1450)" : ""));
  s.d.value = p.d ?? 4; s.reading.value = p.reading; s.inc.value = p.inc; if (hasRh(p.reading)) s.rh.value = p.rh; s.f.value = p.f;
}
async function loadPane(k) {
  // 2026-12-07: built in locals and committed only if no newer loadPane(k) started meanwhile (quick option
  // changes otherwise let an older load finish last, e.g. with the scattering applied twice or left on)
  const P = PANES[k], seq = (P.loadSeq = (P.loadSeq || 0) + 1);
  const p = { ...S.panels[k] }, d = dsOf(p), o = { blur: S.blur, eblur: S.eblur, scatter: S.scatter, t: S.t };
  const run = store.runs[d.name] || await store.loadRun(d.name);
  const qn = qName(p, d);
  const { src, why } = await procSource(run.source(qn.q), run, p, qn, o);
  const fq = run.m.quantities["F_" + p.f];            // the light curve (one float32 array)
  let lc = null;
  if (fq) {
    const r = await fetch(`../data/${encodeURIComponent(d.name)}/${fq.path}`);
    const a = new Float32Array(await r.arrayBuffer());
    lc = { t: fq.steps.map(s => run.timeOfStep.get(s)), F: a, label: paneLabel(p) };
  }
  if (seq !== P.loadSeq) return;                      // a newer load owns the pane
  Object.assign(P, { run, d, qn, src, scatWhy: why, lc, opts: o });
}
const paneLabel = p => `${p.reading === "pair" ? "pair" : p.reading === "relabeled24" ? "RLB 2.4 Jy" : "RLB"}, $i$ = ${p.inc}°${hasRh(p.reading) ? `, $R_{\\rm high}$ = ${p.rh}` : ""}, ${dsOf(p).freqs[p.f].label}${(p.d ?? 4) !== 4 ? `, $d$ = ${p.d}` : ""}`;
async function reloadAll() { for (let k = 0; k < PANES.length; k++) if (PANES[k].shown) await loadPane(k); }

function layoutPanes() {
  const box = $("panels"); box.innerHTML = "";
  for (let k = 0; k < 2; k++) {
    PANES[k].shown = k === 0 || S.compare;
    if (PANES[k].shown) box.append(PANES[k].el.root);
  }
}

// ---- the timeline ----------------------------------------------------------------------------------------------
function rebuildTimeline() {
  const ts = [];
  for (const P of PANES) if (P.shown && P.run) {             // the frame movies' times, also while a time average is shown
    const q = P.run.m.quantities["Tb_" + S.panels[PANES.indexOf(P)].f];
    if (q && q.steps.length > 1) ts.push(...q.steps.map(st => P.run.timeOfStep.get(st)));
  }
  T = uniq(ts.map(t => Math.round(t * 1e6) / 1e6)).sort((a, b) => a - b);
  // the time last chosen survives every option change: the nearest frame of the new run is shown, and a
  // dump-1450 snapshot (no movie) leaves it alone, so going back to a movie returns to the same time
  // a fresh page starts at t = 0, the first dump (2026-11-05, Aaron; it was dump 1450); a run traced only from
  // dump 250 on then shows its first frame
  const want = S.want ?? S.t ?? 0;
  $("slider").disabled = !T.length;
  if (!T.length) T = [want];
  S.t = nearest(T, want);
  if (S.want == null) S.want = S.t;
  $("slider").max = T.length - 1; $("slider").value = T.indexOf(S.t);
}
const tIndex = () => T.indexOf(S.t);
function setT(i) { const n = T.length; S.t = S.want = T[S.loop ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))]; $("slider").value = tIndex(); }

// ---- fade into a new selection (2026-11-05): the old image on top, faded out once the new one is drawn ----------
function fadeFrom(k) {
  const c = PANES[k].el.canvas;
  if (!S.fade || !c.width || !c.clientWidth) return null;
  const o = document.createElement("canvas"); o.width = c.width; o.height = c.height; o.className = "fade";
  o.getContext("2d").drawImage(c, 0, 0);
  o.style.width = c.clientWidth + "px"; o.style.height = c.clientHeight + "px";
  c.parentElement.append(o);
  return o;
}
function fadeOut(o) {
  if (!o) return;
  const d = Math.max(0.05, S.fadeS);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    o.style.transition = `opacity ${d}s ease-in-out`; o.style.opacity = "0";
    setTimeout(() => o.remove(), d * 1000 + 100);
  }));
}

// ---- drawing ---------------------------------------------------------------------------------------------------
let LAST_D = null;
let FORCE_EXTRA = false;                            // a pane's time needs its own line: give every pane that room                                  // the scale the panes were drawn at (the light curve follows)
const dpr = () => (S.dpi > 0 ? S.dpi / 96 : (window.devicePixelRatio || 1) * (S.rscale || 1));   // canvas px per CSS px
const sidePx = () => (S.sizeIn > 0 ? S.sizeIn * 96 : S.size > 0 ? S.size : 0);   // CSS px (S.size: older views)
const cvRatio = c => c.width / (c.getBoundingClientRect().width || 1);   // canvas px per CSS px, as drawn
function vmaxOf(P, i) {
  if (S.range === "manual" && S.vmax > 0) return S.vmax;
  const st = P.src.q.stats, mx = st.max.filter(v => v != null);
  if (S.range === "frame" || !P.src.hasTime) return (P.src.hasTime ? st.max[i] : mx[0]) || 1;
  // fixed over the run: the median of the frame maxima (the images fade by ~10x over the run, so a range set by
  // the bright early frames would leave most of the movie dark; those few saturate instead)
  const s = [...mx].sort((a, b) => a - b);
  return s[Math.floor(0.5 * (s.length - 1))] || 1;
}
// "visible area" (2026-11-05, Aaron): the largest T_b among the pixels whose centers lie in the zoom window
function visibleMax(P, vals) {
  const xs = P.run.coord("x").values, ys = P.run.coord("y").values, nx = xs.length, z = S.zoom;
  const rng = (c, a, b) => {                                 // the index range of centers in [a, b] (at least one)
    let i0 = c.findIndex(v => v >= a), i1 = c.length - 1;
    while (i1 >= 0 && c[i1] > b) i1--;
    if (i0 < 0 || i1 < i0) { const m = R.nearestIndex(c, (a + b) / 2); const j = m < 0 ? (a + b) / 2 < c[0] ? 0 : c.length - 1 : m; return [j, j]; }
    return [i0, i1];
  };
  const [x0, x1] = z ? rng(xs, z.x0, z.x1) : [0, nx - 1], [y0, y1] = z ? rng(ys, z.y0, z.y1) : [0, ys.length - 1];
  let m = 0;
  for (let j = y0; j <= y1; j++) for (let i = x0, o = j * nx; i <= x1; i++) { const v = vals[o + i]; if (v > m) m = v; }
  return m > 0 ? m : 1;
}
const colorKind = () => (S.scale === "log" || S.scale === "symlog" ? S.scale : "linear");
const linthreshOf = vmax => (S.linthresh > 0 ? S.linthresh : vmax / 100);
async function drawAll() {
  const seq = ++drawSeq, shown = PANES.filter(P => P.shown);
  const got = await Promise.all(shown.map(async P => {
    const i = P.src.hasTime ? P.src.indexAt(S.t) : 0;
    return { P, i, vals: await P.src.frame(i) };
  }));
  if (seq !== drawSeq) return;                               // a newer draw started meanwhile
  for (const g of got) g.vmax = S.range === "visible" ? visibleMax(g.P, g.vals) : vmaxOf(g.P, g.i);
  if (S.compare && S.link && got.length > 1) { const m = Math.max(...got.map(g => g.vmax)); for (const g of got) g.vmax = m; }
  FORCE_EXTRA = false;
  for (const g of got) paint(g);
  if (got.length > 1 && got.some(g => !g.P.oneLine)) { FORCE_EXTRA = true; for (const g of got) paint(g); }
  drawCut(got);
  drawLC();
  const c0 = shown[0]?.el.canvas;
  if (c0) { const w = c0.getBoundingClientRect().width || 1, h = c0.getBoundingClientRect().height || 1;
    const D = c0.width / w, side = (shown[0].geo?.plot?.w || 0) / D;     // the image's side, CSS px
    $("resinfo").textContent = `image ${(side / 96).toFixed(1)} in at ${Math.round(96 * D)} dpi = ${Math.round(side * D)} px a side (whole pane ${c0.width} × ${c0.height} px)`; }
  const t = S.t, dump = shown.map(P => P.src.hasTime ? P.src.steps[P.src.indexAt(t)] : null).find(x => x != null);
  $("tlab").textContent = $("slider").disabled ? `dump-1450 snapshot (your time t = ${t.toFixed(0)} is kept)` : S.view === "mean" ? `t = ${t.toFixed(0)} r_g/c (images: time average)` : `t = ${t.toFixed(0)} r_g/c` + (dump != null ? ` · dump ${dump}` : "");
}
function paint({ P, i, vals, vmax }) {
  const cv = P.el.canvas, p = S.panels[PANES.indexOf(P)];
  let D = dpr();
  R.setPlotTheme(K.plotDark());
  // 2026-11-09 (Aaron): the image is centered in its pane, and a pane with a chosen size shrinks to the image;
  // the width available is the pane's own (its holder is shrink-wrapped around the canvas)
  const root = P.el.root, rs = getComputedStyle(root);
  const padX = parseFloat(rs.paddingLeft) + parseFloat(rs.paddingRight) + parseFloat(rs.borderLeftWidth) + parseFloat(rs.borderRightWidth);
  if (!(sidePx() > 0)) { root.style.width = ""; root.classList.remove("sized"); }
  const W0 = (sidePx() > 0 ? $("panels").clientWidth / (S.compare ? 2 : 1) - 12 : root.clientWidth) - padX || 480;
  // the side at font scale fs; "movie" text follows the side, so size, scale, and size again
  // the colour bar's label stands rotated beside its numbers (2026-11-05, Aaron), so it needs a column of its own
  const cbarR = () => R.cbarRight() + 2.1 * R.STYLE.label + 10;   // + the label and its gap (as the y axis's)
  const sideAt = () => { const m = R.axisMargins(), cbr = cbarR();
    return sidePx() > 0 ? sidePx() : Math.max(160, W0 - m.l - cbr - 8); };
  let FS = S.textMode === "fixed" ? (S.textMult || 1) : 1;
  K.useFonts(FS);
  if (S.textMode !== "fixed") for (let it = 0; it < 2; it++) { FS = K.fontScale("movie", S.textMult, sideAt(), MOVIE_TICK_FRAC); K.useFonts(FS); }
  const m = R.axisMargins(), cbr = cbarR();
  // fit (default; 2026-11-09, Aaron: "always fit to the size of the full panel"): the image fills the pane's
  // width; or the chosen side (the size box, or dragging the image's corner grip; the pane scrolls if wider)
  const side = sidePx() > 0 ? sidePx() : Math.max(160, W0 - m.l - cbr - 8);
  const W = m.l + side + cbr + 8;                         // the plot's own width: the canvas hugs it
  // the time goes on the title's line, centered, when it fits between the title and the colour bar's label;
  // otherwise on its own line above (extra top room)
  const po = P.opts || {}, autoTitle = paneLabel(p) + (po.blur ? " · 20 µas blur" : "") + (po.eblur ? " · ehtim blur" : "") + (po.scatter && !P.scatWhy ? " · scattered" : ""), title = p.title ?? autoTitle;
  const tt = P.qn.mean ? "$\\langle I_\\nu \\rangle$" :   // 2026-11-08 (Aaron): RLB, and <I_nu> for the average
    `$t$ = ${P.src.hasTime ? P.src.times[i].toFixed(0) : 1450} $r_g/c$`;
  const mc = P.mctx || (P.mctx = document.createElement("canvas").getContext("2d"));
  mc.font = `bold ${R.STYLE.title}px ${R.STYLE.family}`;
  // 2026-11-08 (Aaron): the title centered over the image ("the title is not centered"); the time goes inside
  // the image's top-right corner (below), so the title has its line to itself
  const tW = K.richWidth(mc, title, R.STYLE.title, true), wT = K.richWidth(mc, tt, R.STYLE.title, true);
  const oneLine = true;                                        // the time is drawn inside the image
  P.oneLine = oneLine;
  const extra = (oneLine && !FORCE_EXTRA ? 0 : R.STYLE.title + 6) + 0.3 * R.STYLE.title;     // both panes keep the same height (aligned)
  const H = m.t + 8 + extra + side + m.b;
  D = Math.min(D, Math.sqrt(4e7 / (W * H)));                 // at most ~40 Mpx per canvas
  LAST_D = D;
  cv.style.width = W + "px";
  if (sidePx() > 0) { root.classList.add("sized"); root.style.width = W + padX + "px"; }
  cv.width = Math.round(W * D); cv.height = Math.round(H * D); cv.style.height = H + "px";
  const ctx = cv.getContext("2d");
  ctx.fillStyle = R.THEME.bg; ctx.fillRect(0, 0, cv.width, cv.height);
  const plot = { x: Math.round(m.l * D), y: Math.round((m.t + 8 + extra) * D), w: Math.round(side * D), h: Math.round(side * D) };
  const uf = S.units === "uas" ? P.run.m.rt.rg_uas : 1, ul = S.units === "uas" ? "µas" : "r_g";
  const xs = P.run.coord("x").values.map(v => v * uf), ys = P.run.coord("y").values.map(v => v * uf), nx = xs.length, ny = ys.length;
  const hx = (xs[1] - xs[0]) / 2, hy = (ys[1] - ys[0]) / 2;
  const ex0 = xs[0] - hx, ex1 = xs[nx - 1] + hx, ey0 = ys[0] - hy, ey1 = ys[ny - 1] + hy;   // the image's edges
  const z = S.zoom;                                          // the zoom window (r_g), or the whole image
  const ax = R.axis(z ? z.x0 * uf : ex0, z ? z.x1 * uf : ex1, plot.x, plot.x + plot.w, false);
  const ay = R.axis(z ? z.y0 * uf : ey0, z ? z.y1 * uf : ey1, plot.y + plot.h, plot.y, false);
  // colours: linear from 0 in units of 10^n K, log over `decades` below the maximum, or symlog (linear within
  // ±linthresh, log beyond; in K)
  const kind = colorKind(), e = Math.floor(Math.log10(vmax)), U = kind === "linear" ? 10 ** e : 1;
  const vmin = kind === "log" ? vmax / 10 ** S.decades : 0, lt = linthreshOf(vmax);
  const norm = R.makeNorm(kind, vmin / U, vmax / U, lt / U), L = R.lut(S.cmap);
  const off = P.off || (P.off = document.createElement("canvas"));
  if (off.width !== nx || off.height !== ny) { off.width = nx; off.height = ny; }
  const octx = off.getContext("2d"), img = octx.createImageData(nx, ny), px = new Uint32Array(img.data.buffer);
  const bad = 0xff808080, lo = L[0];
  for (let r = 0; r < ny; r++) {                              // row 0 of the array is the lowest beta: flip
    const src = (ny - 1 - r) * nx, dst = r * nx;
    for (let c = 0; c < nx; c++) {
      const v = vals[src + c];
      if (v !== v) { px[dst + c] = bad; continue; }
      const u = norm.f(v / U);
      px[dst + c] = u !== u || u <= 0 ? lo : L[u >= 1 ? 255 : (u * 255 + 0.5) | 0];
    }
  }
  octx.putImageData(img, 0, 0);
  ctx.save(); ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.w, plot.h); ctx.clip();
  // only the part of the image inside the zoom window: a source rectangle of the offscreen image (fractional pixels)
  const vx0 = Math.max(ax.v0, ex0), vx1 = Math.min(ax.v1, ex1), vy0 = Math.max(ay.v0, ey0), vy1 = Math.min(ay.v1, ey1);
  if (vx1 > vx0 && vy1 > vy0) {
    const sx = (vx0 - ex0) / (ex1 - ex0) * nx, sw = (vx1 - vx0) / (ex1 - ex0) * nx;
    const sy = (ey1 - vy1) / (ey1 - ey0) * ny, sh = (vy1 - vy0) / (ey1 - ey0) * ny;
    const X0 = ax.to(vx0), X1 = ax.to(vx1), Y0 = ay.to(vy1), Y1 = ay.to(vy0);
    ctx.imageSmoothingEnabled = S.smoothImg !== false; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(off, sx, sy, sw, sh, X0, Y0, X1 - X0, Y1 - Y0);
  }
  const geo = { plot, ax, ay, xs, ys, nx, ny, vals, i, uf };
  drawContours(ctx, geo, D);
  drawRefs(ctx, geo, D);
  if (S.cut?.dir === "alpha") R.drawRule(ctx, plot, ay, S.cut.at * uf, false, CUT_COLOR, 1, "dashed", D);
  else if (S.cut?.dir === "beta") R.drawRule(ctx, plot, ax, S.cut.at * uf, true, CUT_COLOR, 1, "dashed", D);
  ctx.restore();
  const ulT = ul === "r_g" ? "$r_g$" : ul, T0 = S.text || {}, autoX = `$\\alpha$ [${ulT}]`, autoY = `$\\beta$ [${ulT}]`;
  const TK = S.ticks || {};
  P.hits = R.drawAxes(ctx, plot, ax, ay, { dpr: D, xlabel: T0.xlabel ?? autoX, ylabel: T0.ylabel ?? autoY, title: " ",
    xticks: TK.x ? TK.x.map(v => v * uf) : null, yticks: TK.y ? TK.y.map(v => v * uf) : null,
    edited: { title: p.title != null, xlabel: T0.xlabel != null, ylabel: T0.ylabel != null } });
  // the title and the frame's time (or <I_nu> for the time average), centered over the image
  {
    const fs = R.STYLE.title * D, tg = 6 * D + 0.3 * fs, cx = plot.x + plot.w / 2, yb = plot.y - tg;   // room for subscripts
    ctx.save(); ctx.font = `bold ${fs}px ${R.STYLE.family}`; ctx.textBaseline = "bottom"; ctx.textAlign = "left";
    const draw = (s, x, y, col) => { ctx.fillStyle = col; K.richText(ctx, s, x, y, fs, true); };
    const tCol = p.title != null ? R.THEME.edited : R.THEME.fg;
    let tx, ty;
    // the title alone, centered; the time (or <I_nu>) inside the image's top-right corner (2026-11-08, Aaron:
    // "the time separate from the main image ... where the green rectangle is"), light with a dark glow so it
    // reads on any part of the image, in either theme
    tx = cx - tW * D / 2; ty = yb;
    draw(title, tx, ty, tCol);
    const pad = 0.6 * fs;
    ctx.textBaseline = "alphabetic"; ctx.shadowColor = "rgba(0,0,0,0.85)"; ctx.shadowBlur = 4 * D;
    draw(tt, plot.x + plot.w - pad - wT * D, plot.y + pad + 0.8 * fs, "#f2f2f2");
    ctx.restore();
    P.hits.title = { x: tx, y: ty - fs - 4 * D, w: Math.max(tW * D, 60 * D), h: fs + 6 * D };
  }
  const box = { x: plot.x + plot.w + Math.round(12 * D), y: plot.y, w: Math.round(14 * D), h: plot.h };
  const cbHit = R.drawColorbar(ctx, box, L, norm, kind, vmin / U, vmax / U, "", D, TK.cbar ? TK.cbar.map(v => v / U) : null);
  P.cbU = U; P.cbTicks = cbHit.ticks;                        // the color bar's unit and ticks (the ticks editor)
  const autoCb = kind === "linear" ? `$T_b$ [$10^{${e}}$ K]` : "$T_b$ [K]";
  {                                                          // the label, rotated, beside the numbers
    // 2026-11-08 (Aaron: "spaced better, like beta [r_g]"): the axis labels' size, and a gap from the numbers
    const lab = T0.cbar ?? autoCb, fs = R.STYLE.label * D;
    const lx = cbHit.scale.x + cbHit.scale.w + 1.0 * fs + fs, ly = box.y + box.h / 2;
    ctx.save(); ctx.translate(lx, ly); ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = T0.cbar != null ? R.THEME.edited : R.THEME.fg; ctx.font = `${fs}px ${R.STYLE.family}`; ctx.textAlign = "center"; ctx.textBaseline = "bottom";
    const w = K.richWidth(ctx, lab, fs);
    K.richText(ctx, lab, 0, 0, fs);        // centered: drawRich honors textAlign (no extra -w/2, 2026-11-08)
    ctx.restore();
    P.cbHit = { ...cbHit.scale, w: lx - cbHit.scale.x + 4 * D };
    // the rotated label's own click region (rotated by -90°: the text runs up, its height lies left of lx)
    const lh = Math.max(w, 60 * D);
    P.cbLab = { x: lx - fs - 3 * D, y: ly - lh / 2, w: fs + 6 * D, h: lh };
    P.cbScale = cbHit.scale;
  }
  P.auto = { title: autoTitle, xlabel: autoX, ylabel: autoY, cbar: autoCb };
  P.geo = geo;
  const notes = [];
  if (P.d.frames === 1 || P.d.freqs[p.f].frames === 1) notes.push("only the dump-1450 snapshot exists at this inclination");
  if (P.qn.why) notes.push(P.qn.why);
  if (P.scatWhy) notes.push(P.scatWhy);
  if ((p.d ?? 4) !== 4 && P.d.frames > 1 && P.d.frames < 10)
    notes.push(`d = ${p.d} is a test set: dumps ${P.src.steps?.join(", ") ?? ""} only${P.qn.mean ? " (the time average is their mean)" : ""}`);
  if (P.src.hasTime && P.src.nFrames > 1 && S.view === "frame") { const tf = P.src.times[i]; if (Math.abs(tf - S.t) > 1) notes.push(`no frame at t = ${S.t.toFixed(0)}: showing t = ${tf.toFixed(0)}`); }
  P.el.note.textContent = notes.join(" · ");
}
function hover(k, ev) {
  const P = PANES[k], g = P.geo; if (!g) return;
  const [X, Y] = devXY(k, ev);
  const c = P.el.canvas;                                     // what a click here would do
  c.style.cursor = DRAG?.moved ? "grabbing" : clickTarget(k, X, Y) ? "pointer" : inPlot(k, X, Y) ? "crosshair" : "default";
  if (DRAG?.moved) return;
  const { plot, ax, ay, xs, ys, nx, vals } = g;
  if (X < plot.x || X > plot.x + plot.w || Y < plot.y || Y > plot.y + plot.h) { P.el.readout.textContent = ""; return; }
  const a = ax.from(X), b = ay.from(Y), uas = P.run.m.rt.rg_uas, ar = a / g.uf, br = b / g.uf;    // back to r_g
  const ix = R.nearestIndex(xs, a), iy = R.nearestIndex(ys, b);         // -1: outside the image (panned past it)
  const v = ix < 0 || iy < 0 ? null : vals[iy * nx + ix];
  P.el.readout.textContent = `α = ${ar.toFixed(2)} r_g (${(ar * uas).toFixed(1)} µas), β = ${br.toFixed(2)} r_g (${(br * uas).toFixed(1)} µas), ` +
    `r = ${Math.hypot(ar, br).toFixed(2)} r_g · ` + (v == null ? "outside the image" : `T_b = ${v === v ? v.toExponential(3) : "masked"} K`);
}

// ---- zoom and pan (2026-11-05, Aaron: as the general visualizer's 2D panels and the fluid page: the wheel zooms
// about the cursor, a drag pans, a double-click resets). One window S.zoom (r_g) for both panes. ------------------
let DRAG = null, zoomRaf = 0;
function devXY(k, ev) {                                      // canvas px of a mouse event on pane k's canvas
  const c = PANES[k].el.canvas, r = c.getBoundingClientRect(), D = cvRatio(c);
  return [(ev.clientX - r.left) * D, (ev.clientY - r.top) * D];
}
const inPlot = (k, x, y) => K.inside(PANES[k].geo?.plot, x, y);
function fullView(k = 0) {                                   // the whole image's edges, r_g
  const P = PANES[k].run ? PANES[k] : PANES.find(Q => Q.run);
  const xs = P.run.coord("x").values, ys = P.run.coord("y").values, hx = (xs[1] - xs[0]) / 2, hy = (ys[1] - ys[0]) / 2;
  return { x0: xs[0] - hx, x1: xs.at(-1) + hx, y0: ys[0] - hy, y1: ys.at(-1) + hy };
}
const curView = k => S.zoom ? { ...S.zoom } : fullView(k);
/** Set the zoom window (r_g); null or a window as large as the image = no zoom. `now`: draw at once, else on the
 *  next animation frame (wheel / drag events come faster than the frames are drawn). */
function setZoom(v, now = false) {
  if (v && [v.x0, v.x1, v.y0, v.y1].every(Number.isFinite) && v.x1 > v.x0 && v.y1 > v.y0) {
    const f = fullView(), min = 0.05;                        // at most ~1/1200 of the field across
    if (v.x1 - v.x0 < min) { const c = (v.x0 + v.x1) / 2; v.x0 = c - min / 2; v.x1 = c + min / 2; }
    if (v.y1 - v.y0 < min) { const c = (v.y0 + v.y1) / 2; v.y0 = c - min / 2; v.y1 = c + min / 2; }
    S.zoom = (v.x1 - v.x0) >= (f.x1 - f.x0) * 0.999 && (v.y1 - v.y0) >= (f.y1 - f.y0) * 0.999 ? null : v;
  } else S.zoom = null;
  const go = () => { drawAll(); saveHash(); };
  if (now) { cancelAnimationFrame(zoomRaf); zoomRaf = 0; go(); }
  else if (!zoomRaf) zoomRaf = requestAnimationFrame(() => { zoomRaf = 0; go(); });
}
function wheelFactor(e) {                                    // ui.js's: one notch ~ ×1.25, clamped
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1, d = e.deltaY * unit;
  if (!d || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return 1;
  return Math.exp(Math.max(-0.7, Math.min(0.7, d * 0.0022)));
}
function wheelZoom(k, ev) {
  const [x, y] = devXY(k, ev); if (!inPlot(k, x, y)) return;
  const f = wheelFactor(ev); if (f === 1) return;
  ev.preventDefault();
  const g = PANES[k].geo, v = curView(k), cx = g.ax.from(x) / g.uf, cy = g.ay.from(y) / g.uf;
  setZoom({ x0: cx + (v.x0 - cx) * f, x1: cx + (v.x1 - cx) * f, y0: cy + (v.y0 - cy) * f, y1: cy + (v.y1 - cy) * f });
}
function pressDown(k, ev) {
  if (ev.button !== 0) return;
  const [x, y] = devXY(k, ev), pan = inPlot(k, x, y);
  DRAG = { k, x, y, cx: ev.clientX, cy: ev.clientY, view: curView(k), moved: false, pan };
  if (pan) ev.preventDefault();                              // no text selection while panning
}
window.addEventListener("mousemove", ev => {
  if (!DRAG) return;
  // a click moves less than 3 screen px; more is a drag (a pan, when it started on the image)
  if (!DRAG.moved && Math.hypot(ev.clientX - DRAG.cx, ev.clientY - DRAG.cy) < 3) return;
  DRAG.moved = true;
  if (!DRAG.pan) return;
  const k = DRAG.k, g = PANES[k].geo, c = PANES[k].el.canvas, [x, y] = devXY(k, ev);
  c.style.cursor = "grabbing";
  const v = DRAG.view, kx = (v.x1 - v.x0) / g.plot.w, ky = (v.y1 - v.y0) / g.plot.h;
  const dx = -(x - DRAG.x) * kx, dy = (y - DRAG.y) * ky;
  setZoom({ x0: v.x0 + dx, x1: v.x1 + dx, y0: v.y0 + dy, y1: v.y1 + dy });
});
window.addEventListener("mouseup", ev => {
  const d = DRAG; DRAG = null;
  if (!d) return;
  if (d.moved) { PANES[d.k].el.canvas.style.cursor = "crosshair"; return; }
  clickAt(d.k, d.x, d.y, ev);
});

// ---- click-to-set (2026-11-05, Aaron: as the general visualizer): the color bar → the color scale; an axis'
// numbers → the zoom window's range; the title, an axis label or the color bar's label → its text ------------------
function clickTarget(k, x, y) {
  const P = PANES[k], h = P.hits || {};
  if (K.inside(P.cbLab, x, y)) return "cbar";
  if (K.inside(P.cbScale, x, y)) return "colors";
  for (const key of ["title", "xlabel", "ylabel", "xaxis", "yaxis"]) if (K.inside(h[key], x, y)) return key;
  return null;
}
function clickAt(k, x, y, ev) {
  const t = clickTarget(k, x, y), P = PANES[k], cx = ev.clientX, cy = ev.clientY;
  if (!t) {                                                  // Shift-click on the image: the cut goes through here
    if (ev.shiftKey && inPlot(k, x, y)) {
      const g = P.geo, a = g.ax.from(x) / g.uf, b = g.ay.from(y) / g.uf, r2 = v => Math.round(v * 100) / 100;
      if (S.cut.dir === "off") S.cut.dir = "alpha";
      S.cut.at = r2(S.cut.dir === "alpha" ? b : a);
      syncControls(); drawAll(); saveHash();
    }
    return;
  }
  if (t === "colors") return colorPopover(cx, cy);
  if (t === "xaxis" || t === "yaxis") return zoomPopover(k, cx, cy, t === "xaxis" ? "x" : "y");
  const auto = P.auto?.[t] ?? "";
  if (t === "title") {
    const p = S.panels[k];
    return K.editText(cx, cy, `title of ${"AB"[k]}`, p.title, auto, v => { if (v == null) delete p.title; else p.title = v; drawAll(); saveHash(); });
  }
  const what = { xlabel: "α label", ylabel: "β label", cbar: "color bar label" }[t];
  K.editText(cx, cy, what, S.text?.[t], auto, v => { S.text = S.text || {}; if (v == null) delete S.text[t]; else S.text[t] = v; drawAll(); saveHash(); });
}
function colorChanged() { syncControls(); drawAll(); saveHash(); }
function setRange(v) {
  S.range = v;
  if (S.range === "manual" && !(S.vmax > 0)) {                // start from what was shown
    const P = PANES[0]; S.vmax = P.geo ? (S.zoom ? visibleMax(P, P.geo.vals) : vmaxOf(P, P.geo.i)) : null;
  }
}
function colorPopover(cx, cy) {
  const again = () => colorPopover(cx, cy);                  // rows follow the scale and range: rebuild
  K.popover(cx, cy, "color scale", el => {
    K.row(el, "range", K.select([["run", "fixed over the run"], ["frame", "each frame"], ["visible", "visible area"], ["manual", "manual"]],
      S.range, v => { setRange(v); colorChanged(); again(); }));
    if (S.range === "manual") K.row(el, "T_b max", K.input("number", S.vmax ?? "", v => { S.vmax = Number(v) || null; colorChanged(); }, { step: "any", style: "width:110px" }), "K");
    K.row(el, "scale", K.select([["linear", "linear"], ["log", "log"], ["symlog", "symlog"]], S.scale, v => { S.scale = v; colorChanged(); again(); }));
    if (S.scale === "log") K.row(el, "decades", K.input("number", S.decades, v => { S.decades = Math.max(0.5, Number(v) || 3); colorChanged(); }, { min: 0.5, max: 8, step: 0.5, style: "width:70px" }));
    if (S.scale === "symlog") K.row(el, "linthresh", K.input("number", S.linthresh ?? "", v => { S.linthresh = Number(v) > 0 ? Number(v) : null; colorChanged(); }, { step: "any", placeholder: "max/100", style: "width:110px" }), "K");
    K.row(el, "colormap", K.select(R.CMAPS.map(c => [c, c]), S.cmap, v => { S.cmap = v; colorChanged(); }));
    const U = PANES[0]?.cbU || 1;
    tickRows(el, "cbar", U, () => PANES[0]?.cbTicks || [], U === 1 ? "K" : `× 10^${Math.round(Math.log10(U))} K`, again);
    if (S.compare) K.row(el, "link", K.input("checkbox", S.link, v => { S.link = v; colorChanged(); }), "same range for both");
    el.append(K.hint("Applies live; the Color box shows the same settings."));
  });
}
// ---- manual ticks (2026-11-08, Aaron: "click on the numbers ... an option that says manual ticks"): S.ticks[key] is
// null (automatic) or the tick values in stored units (K for the color bar, r_g for the axes); the popover shows and
// takes them in the displayed unit, value_shown = value_stored / U. shown() gives the ticks drawn now (a start).
const parseTicks = str => [...new Set(String(str).split(/[\s,;]+/).filter(Boolean).map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
const fmtTicks = (vals, U) => vals.map(v => Number((v / U).toPrecision(6))).join(", ");
function tickRows(el, key, U, shown, unit, again) {
  S.ticks = S.ticks || { cbar: null, x: null, y: null };
  const cur = S.ticks[key];
  K.row(el, "ticks", K.select([["auto", "automatic"], ["manual", "manual ticks"]], cur ? "manual" : "auto", v => {
    S.ticks[key] = v === "manual" ? (shown().length ? shown().map(t => t * U) : [0]) : null;
    colorChanged(); again();
  }));
  if (!cur) return;
  K.row(el, "at", K.input("text", fmtTicks(cur, U), v => {
    const t = parseTicks(v);
    S.ticks[key] = t.length ? t.map(x => x * U) : null;
    colorChanged();
  }, { style: "width:180px", placeholder: "e.g. 0, 2, 4, 6" }), unit);
  el.append(K.hint("Comma- or space-separated values, in the numbers' own unit; ticks outside the range are not drawn. Empty: automatic."));
}
function zoomPopover(k, cx, cy, which) {
  const g = PANES[k].geo, uf = g.uf, ul = S.units === "uas" ? "µas" : "r_g", name = which === "x" ? "α" : "β";
  const v = curView(k), [a0, a1] = which === "x" ? [v.x0, v.x1] : [v.y0, v.y1], r3 = x => Number((x * uf).toPrecision(5));
  K.popover(cx, cy, `${name} range of the zoom [${ul}]`, el => {
    const lo = K.input("number", r3(a0), () => apply(), { step: "any", style: "width:90px" });
    const hi = K.input("number", r3(a1), () => apply(), { step: "any", style: "width:90px" });
    const sq = K.input("checkbox", true, () => apply());
    function apply() {
      const l = Number(lo.value) / uf, h = Number(hi.value) / uf;
      if (!(h > l)) return;
      const nv = curView(k), c = which === "x" ? (nv.y0 + nv.y1) / 2 : (nv.x0 + nv.x1) / 2, hw = (h - l) / 2;
      if (which === "x") { nv.x0 = l; nv.x1 = h; if (sq.checked) { nv.y0 = c - hw; nv.y1 = c + hw; } }
      else { nv.y0 = l; nv.y1 = h; if (sq.checked) { nv.x0 = c - hw; nv.x1 = c + hw; } }
      setZoom(nv, true);
    }
    K.row(el, "from", lo); K.row(el, "to", hi);
    K.row(el, "square", sq, `the other axis gets the same span (about its center)`);
    tickRows(el, which, 1 / uf, () => (which === "x" ? PANES[k].hits?.xt : PANES[k].hits?.yt) || [], ul,
      () => zoomPopover(k, cx, cy, which));
    K.row(el, null, K.button("whole image", () => { setZoom(null, true); K.closePopover(); }));
    el.append(K.hint("The plot stays square: unequal α and β spans stretch the image. Wheel / drag / double-click on the image also zoom, pan and reset."));
  });
}

// ---- tools (2026-11-05, Aaron): T_b contours, reference circles and lines, 1D cuts ---------------------------------
const CUT_COLOR = "#00d5ff";
const DASH_OPTS = [["solid", "solid"], ["dashed", "dashed"], ["dotted", "dotted"], ["dashdot", "dash-dot"]];
/** Levels in K from "1e9, 5e9" or "50%, 90%" (percent of `fmax`, the frame's max). */
function parseLevels(text, fmax) {
  return String(text ?? "").split(/[,;\s]+/).filter(Boolean).map(w => {
    const pc = w.endsWith("%"), v = Number(pc ? w.slice(0, -1) : w);
    return pc ? fmax * v / 100 : v;
  }).filter(v => Number.isFinite(v) && v > 0);
}
function drawContours(ctx, g, D) {
  const on = (S.contours || []).filter(c => c.on !== false && String(c.levels ?? "").trim());
  if (!on.length) return;
  const { vals, nx, ny, xs, ys, ax, ay } = g;
  let fmax = 0; for (const v of vals) if (v > fmax) fmax = v;
  for (const c of on) {
    ctx.strokeStyle = c.color || "#00ff88"; ctx.lineWidth = (Number(c.width) > 0 ? Number(c.width) : 1) * D; ctx.setLineDash([]);
    ctx.beginPath();
    for (const lev of parseLevels(c.levels, fmax))
      for (const [j0, i0, j1, i1] of R.contourSegments(vals, ny, nx, lev)) {   // row j = β index, column i = α index
        ctx.moveTo(ax.to(R.coordAt(xs, i0)), ay.to(R.coordAt(ys, j0)));
        ctx.lineTo(ax.to(R.coordAt(xs, i1)), ay.to(R.coordAt(ys, j1)));
      }
    ctx.stroke();
  }
}
const numList = t => String(t ?? "").split(/[,;\s]+/).filter(Boolean).map(Number).filter(Number.isFinite);
function drawRefs(ctx, g, D) {
  const { plot, ax, ay, uf } = g;
  for (const r of S.refs || []) {
    if (r.on === false) continue;
    const col = r.color || "#7fdbff", lw = Number(r.width) > 0 ? Number(r.width) : 1, dash = r.dash || "dashed";
    for (const v of numList(r.values)) {
      if (r.kind === "alpha") R.drawRule(ctx, plot, ax, v * uf, true, col, lw, dash, D);
      else if (r.kind === "beta") R.drawRule(ctx, plot, ay, v * uf, false, col, lw, dash, D);
      else if (v > 0) {                                       // a circle of radius v r_g about the origin
        ctx.strokeStyle = col; ctx.lineWidth = lw * R.STYLE.lineScale * D; ctx.setLineDash((R.DASHES[dash] || []).map(x => x * D));
        ctx.beginPath();
        ctx.ellipse(ax.to(0), ay.to(0), Math.abs(ax.to(v * uf) - ax.to(0)), Math.abs(ay.to(v * uf) - ay.to(0)), 0, 0, 2 * Math.PI);
        ctx.stroke(); ctx.setLineDash([]);
      }
    }
  }
}
function toolChanged() { drawAll(); saveHash(); }
function trow(parent, item, list, fields) {                 // one row of the Tools box: fields + on + remove
  const r = document.createElement("div"); r.className = "trow";
  for (const f of fields) r.append(f);
  const on = K.input("checkbox", item.on !== false, v => { item.on = v; toolChanged(); }); on.title = "show";
  const rm = K.button("×", () => { list.splice(list.indexOf(item), 1); renderTools(); toolChanged(); }); rm.title = "remove";
  r.append(on, rm); parent.append(r);
}
function renderTools() {
  const cr = $("contourRows"); cr.replaceChildren();
  for (const c of S.contours) {
    const lv = K.input("text", c.levels, v => { c.levels = v; toolChanged(); }, { placeholder: "1e9, 50%", title: "levels: K, or % of the frame's max" });
    lv.addEventListener("input", () => { c.levels = lv.value; drawAll(); });
    trow(cr, c, S.contours, [lv,
      K.input("color", c.color || "#00ff88", v => { c.color = v; toolChanged(); }, { title: "color" }),
      K.input("number", c.width ?? 1, v => { c.width = Math.max(0.2, Number(v) || 1); toolChanged(); }, { min: 0.2, max: 8, step: 0.5, title: "line width (px)" })]);
  }
  const rr = $("refRows"); rr.replaceChildren();
  for (const r of S.refs) {
    const vs = K.input("text", r.values, v => { r.values = v; toolChanged(); }, { placeholder: "5.2, 10", title: "values in r_g" });
    vs.style.width = "70px";
    vs.addEventListener("input", () => { r.values = vs.value; drawAll(); });
    trow(rr, r, S.refs, [
      K.select([["circle", "r ="], ["alpha", "α ="], ["beta", "β ="]], r.kind || "circle", v => { r.kind = v; toolChanged(); }), vs,
      K.input("color", r.color || "#7fdbff", v => { r.color = v; toolChanged(); }, { title: "color" }),
      K.select(DASH_OPTS, r.dash || "dashed", v => { r.dash = v; toolChanged(); })]);
  }
}

// the cut panel: T_b along the cut for each shown pane, at the shown time; x follows the zoom window, y the color
// scale (linear, or log for log / symlog)
let CUTgeo = null;
function drawCut(got) {
  const on = S.cut?.dir === "alpha" || S.cut?.dir === "beta";
  $("cutBox").style.display = on ? "" : "none";
  CUTgeo = null;
  if (!on || !got.length) return;
  const cv = $("cut"), D = LAST_D ?? dpr(), W = cv.clientWidth || 800, H = 220;
  cv.width = Math.round(W * D); cv.height = Math.round(H * D); cv.style.height = H + "px";
  const ctx = cv.getContext("2d"); R.useStyle();
  ctx.fillStyle = R.THEME.bg; ctx.fillRect(0, 0, cv.width, cv.height);
  const alongA = S.cut.dir === "alpha", g0 = got[0].P.geo, uf = g0.uf, ul = S.units === "uas" ? "µas" : "r_g";
  const lines = [];
  for (const g of got) {
    const { xs, ys, nx, vals } = g.P.geo;
    const xr = g.P.run.coord("x").values, yr = g.P.run.coord("y").values;     // r_g
    const j = R.nearestIndex(alongA ? yr : xr, S.cut.at);
    if (j < 0) continue;
    const pos = alongA ? xs : ys, v = new Float64Array(pos.length);
    for (let i = 0; i < pos.length; i++) v[i] = alongA ? vals[j * nx + i] : vals[i * nx + j];
    lines.push({ pos, v, at: (alongA ? yr : xr)[j], color: PANE_COLORS[PANES.indexOf(g.P)], label: paneLabel(S.panels[PANES.indexOf(g.P)]) });
  }
  const a = alongA ? g0.ax : g0.ay, lo = Math.min(a.v0, a.v1), hi = Math.max(a.v0, a.v1);
  let ymax = 0;
  for (const l of lines) l.pos.forEach((p, i) => { if (p >= lo && p <= hi && l.v[i] > ymax) ymax = l.v[i]; });
  if (!(ymax > 0)) ymax = 1;
  const kind = colorKind(), log = kind !== "linear";
  const ylo = kind === "log" ? ymax / 10 ** S.decades : kind === "symlog" ? linthreshOf(ymax) : 0;
  const m = R.axisMargins(), plot = { x: Math.round((m.l + 16) * D), y: Math.round(m.t * D), w: Math.round((W - m.l - 16 - 16) * D), h: Math.round((H - m.t - m.b) * D) };
  const ax = R.axis(lo, hi, plot.x, plot.x + plot.w, false), ay = R.axis(ylo, (log ? 1.5 : 1.08) * ymax, plot.y + plot.h, plot.y, log);
  const at = lines.length ? lines[0].at : S.cut.at;
  const title = lines.length ? `T_b along ${alongA ? "α" : "β"} at ${alongA ? "β" : "α"} = ${(at * uf).toFixed(2)} ${ul}` : `the cut at ${S.cut.at} r_g misses the image`;
  R.drawAxes(ctx, plot, ax, ay, { dpr: D, xlabel: `$\\${alongA ? "alpha" : "beta"}$ [${ul === "r_g" ? "$r_g$" : ul}]`, ylabel: "$T_b$ [K]", title });
  ctx.save(); ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.w, plot.h); ctx.clip();
  for (const l of lines) R.drawPolyline(ctx, l.pos, [...l.v].map(v => (log && !(v > 0) ? NaN : v)), ax, ay, l.color, 1.6 * D, "solid", D);
  ctx.restore();
  ctx.font = `${11 * D}px system-ui, sans-serif`; ctx.textAlign = "right"; ctx.textBaseline = "top";
  lines.forEach((l, k) => { ctx.fillStyle = l.color; K.richText(ctx, l.label, plot.x + plot.w - 6 * D, plot.y + (4 + 14 * k) * D, 11 * D); });
  CUTgeo = { plot };
}

// ---- precache (2026-11-05, Aaron): every frame of the shown runs into the cache, a few downloads at a time ----------
let PC = null;
async function precache() {
  if (PC) { PC.stop = true; return; }                         // a second click stops it
  const note = $("pcNote"), btn = $("precache");
  const jobs = [];
  for (const P of PANES) if (P.shown && P.src?.hasTime) for (let j = 0; j < P.src.nFrames; j++) jobs.push([P.src, j]);
  if (!jobs.length) { note.textContent = "nothing to cache (snapshots only)"; return; }
  const need = jobs.reduce((s, [src]) => s + src.frameBytes, 0) / 1e6, have = store.cache.max / 1e6;
  PC = { stop: false }; btn.textContent = "stop"; btn.classList.add("on");
  let next = 0, done = 0, fail = 0;
  const show = () => { note.textContent = `${done} / ${jobs.length} frames` + (need > have ? ` (needs ~${need.toFixed(0)} MB > cache ${have.toFixed(0)} MB: the first ones get evicted)` : ""); };
  const worker = async () => {
    while (next < jobs.length && !PC.stop) {
      const [src, j] = jobs[next++];
      try { await (src.compactFrame ? src.compactFrame(j, true, null, "low") : src.frame(j, true, null, "low")); } catch { fail++; }
      done++; if (done % 5 === 0 || done === jobs.length) show();
    }
  };
  show();
  await Promise.all([worker(), worker(), worker(), worker()]);
  note.textContent = `${PC.stop ? "stopped at" : "cached"} ${done} / ${jobs.length} frames${fail ? `, ${fail} failed` : ""} · cache ${(store.cache.bytes / 1e6).toFixed(0)} / ${(store.cache.max / 1e6).toFixed(0)} MB`;
  PC = null; btn.textContent = "precache"; btn.classList.remove("on");
}
function applyCacheLimit() {
  const mb = Math.max(100, Math.min(16000, Number(S.cacheMB) || 1500));
  store.cache.max = mb * 1e6; store.cache.evict();
}

// ---- the light curve -------------------------------------------------------------------------------------------
let LCgeo = null;
function drawLC() {
  $("lcBox").style.display = S.lcShow === false ? "none" : "";
  if (S.lcShow === false) return;
  const box = $("lcBox"), bs = getComputedStyle(box);
  const padX = parseFloat(bs.paddingLeft) + parseFloat(bs.paddingRight) + parseFloat(bs.borderLeftWidth) + parseFloat(bs.borderRightWidth);
  const full = (box.parentElement.clientWidth || 800) - padX;
  const W = S.lcW > 0 ? Math.max(240, Math.min(full, S.lcW)) : full;   // a set width: the box shrinks to it, centered
  box.style.width = S.lcW > 0 ? W + padX + "px" : ""; box.style.marginLeft = box.style.marginRight = S.lcW > 0 ? "auto" : "";
  const cv = $("lc"), D = LAST_D ?? dpr(), H = Math.max(80, Math.min(1200, S.lcH || 190));
  cv.style.width = W + "px";
  cv.width = Math.round(W * D); cv.height = Math.round(H * D); cv.style.height = H + "px";
  const ctx = cv.getContext("2d"); R.useStyle();
  ctx.fillStyle = R.THEME.bg; ctx.fillRect(0, 0, cv.width, cv.height);
  const lcs = PANES.filter(P => P.shown && P.lc).map((P, k) => ({ ...P.lc, color: PANE_COLORS[PANES.indexOf(P)] }));
  if (!lcs.length) return;
  const m = R.axisMargins(), plot = { x: Math.round((m.l + 16) * D), y: Math.round(m.t * D), w: Math.round((W - m.l - 16 - 16) * D), h: Math.round((H - m.t - m.b) * D) };
  const tmin = Math.min(...lcs.map(l => l.t[0]), T[0]), tmax = Math.max(...lcs.map(l => l.t.at(-1)), T.at(-1));
  const maxes = lcs.map(l => Math.max(...l.F)), pos = lcs.flatMap(l => [...l.F].filter(v => v > 0));
  const log = maxes.length > 1 && Math.max(...maxes) / Math.max(1e-300, Math.min(...maxes)) > 30 && pos.length;
  const med = a => { const s = [...a].filter(v => v > 0).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 1e-300; };
  // log: from 1/100 of the dimmest curve's median (the pair plasma's first frames are ~0 and would stretch it)
  const ylo = log ? Math.max(Math.min(...pos), Math.min(...lcs.map(l => med(l.F))) / 100) : 0, yhi = (log ? 1.5 : 1.08) * Math.max(...maxes, 1e-300);
  const ax = R.axis(tmax > tmin ? tmin : tmin - 1, tmax > tmin ? tmax : tmax + 1, plot.x, plot.x + plot.w, false);
  const ay = R.axis(ylo, yhi, plot.y + plot.h, plot.y, !!log);
  ctx.fillStyle = R.plotThemeDark() ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.045)";      // the averaging window
  const w0 = Math.max(plot.x, ax.to(IDX.mean_window[0])), w1 = Math.min(plot.x + plot.w, ax.to(IDX.mean_window[1]));
  if (w1 > w0) ctx.fillRect(w0, plot.y, w1 - w0, plot.h);
  R.drawAxes(ctx, plot, ax, ay, { dpr: D, xlabel: "$t$ [$r_g/c$]", ylabel: "$F_\\nu$ [Jy]", title: "light curve" + (log ? " (log)" : "") + " · shaded: averaging window" });
  ctx.save(); ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.w, plot.h); ctx.clip();
  lcs.forEach(l => {
    if (l.t.length < 10) {                                         // a test set (a few dumps): points, not a curve
      ctx.fillStyle = l.color;
      l.t.forEach((t, j) => { const v = l.F[j]; if (log && !(v > 0)) return; ctx.beginPath(); ctx.arc(ax.to(t), ay.to(v), 4 * D, 0, 2 * Math.PI); ctx.fill(); });
    } else R.drawPolyline(ctx, l.t, [...l.F].map(v => (log && !(v > 0) ? NaN : v)), ax, ay, l.color, 1.6, "solid", D);
    const sel = l.t.map((t, j) => (t >= IDX.mean_window[0] && t < IDX.mean_window[1] ? l.F[j] : NaN)).filter(v => v === v);
    if (S.view === "mean" && sel.length > 1) {                    // the mean flux over the window, dashed
      const mu = sel.reduce((a, b) => a + b, 0) / sel.length;
      R.drawPolyline(ctx, [IDX.mean_window[0], IDX.mean_window[1]], [mu, mu], ax, ay, l.color, 1.2, "dashed", D);
    }
  });
  ctx.strokeStyle = R.THEME.fg; ctx.lineWidth = D; ctx.beginPath(); ctx.moveTo(ax.to(S.t), plot.y); ctx.lineTo(ax.to(S.t), plot.y + plot.h); ctx.stroke();
  ctx.restore();
  ctx.font = `${11 * D}px system-ui, sans-serif`; ctx.textAlign = "right"; ctx.textBaseline = "top";
  lcs.forEach((l, k) => { ctx.fillStyle = l.color; K.richText(ctx, l.label, plot.x + plot.w - 6 * D, plot.y + (4 + 14 * k) * D, 11 * D); });
  LCgeo = { ax, plot };
}
$("lc").addEventListener("click", ev => {
  if (!LCgeo) return;
  const r = $("lc").getBoundingClientRect(), X = (ev.clientX - r.left) * cvRatio($("lc"));
  S.t = S.want = nearest(T, LCgeo.ax.from(X)); $("slider").value = tIndex(); drawAll(); saveHash();
});

// ---- playback --------------------------------------------------------------------------------------------------
function prefetch() {
  for (const P of PANES) if (P.shown && P.src?.hasTime) {
    const i = P.src.indexAt(S.t);
    for (let k = 1; k <= 8; k++) { const j = i + k; if (j < P.src.nFrames) P.src.frame(j, true, null, "low").catch(() => {}); }
  }
}
async function tick() {
  if (!playing) return;
  const t0 = performance.now();
  const i = tIndex() + 1;
  if (i >= T.length && !S.loop) { setPlaying(false); return; }
  setT(i); await drawAll(); prefetch();
  setTimeout(tick, Math.max(0, 1000 / S.fps - (performance.now() - t0)));
}
function setPlaying(on) { playing = on; $("play").textContent = on ? "❚❚" : "▶"; if (on) tick(); else saveHash(); }

// ---- controls ---------------------------------------------------------------------------------------------------
const markSeg = (id, key) => $(id).querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === S[key]));
function segment(id, key, after) {
  const seg = $(id);
  seg.addEventListener("click", async e => { const v = e.target.closest("button")?.dataset?.v; if (!v) return; S[key] = v; markSeg(id, key); await after?.(); drawAll(); saveHash(); });
  markSeg(id, key);
}
function syncControls() {
  $("blur").checked = S.blur; $("scatter").checked = !!S.scatter; $("eblur").checked = !!S.eblur; $("compare").checked = S.compare; $("range").value = S.range; $("link").checked = S.link;
  $("vmax").value = S.vmax ?? ""; $("decades").value = S.decades; $("cmap").value = S.cmap; $("fps").value = S.fps; $("loop").checked = S.loop;
  $("textMode").value = S.textMode || "movie"; $("textMult").value = S.textMult || 1;
  { const pre = ["0", "72", "100", "150", "200", "300", "600"], v = String(S.dpi || 0), man = !pre.includes(v) || $("dpi").value === "manual";
    $("dpi").value = man ? "manual" : v; $("dpiNum").style.display = man ? "" : "none"; if (man && S.dpi) $("dpiNum").value = S.dpi; } $("sizeIn").value = S.sizeIn > 0 ? S.sizeIn : ""; $("lcShow").checked = S.lcShow !== false; $("lcH").value = S.lcH || 190; $("lcH").disabled = S.lcShow === false; $("lcW").value = S.lcW > 0 ? S.lcW : ""; $("lcW").disabled = S.lcShow === false; $("smoothImg").checked = S.smoothImg !== false;
  $("fade").checked = S.fade; $("fadeS").value = S.fadeS; $("fadeS").disabled = !S.fade;
  $("manualRow").style.display = S.range === "manual" ? "" : "none";
  $("decRow").style.display = S.scale === "log" ? "" : "none";
  $("linRow").style.display = S.scale === "symlog" ? "" : "none"; $("linthresh").value = S.linthresh ?? "";
  markSeg("view", "view"); markSeg("scale", "scale"); markSeg("units", "units");
  $("cutDir").value = S.cut?.dir || "off"; $("cutAt").value = S.cut?.at ?? 0; $("cacheMB").value = S.cacheMB ?? 1500;
}
function wire() {
  for (const c of R.CMAPS) opt($("cmap"), c, c);
  segment("view", "view", async () => { await reloadAll(); rebuildTimeline(); });
  segment("scale", "scale", () => syncControls());
  segment("units", "units");
  $("blur").addEventListener("change", async e => { S.blur = e.target.checked; if (S.blur) S.eblur = false; syncControls(); await reloadAll(); drawAll(); saveHash(); });
  $("eblur").addEventListener("change", async e => { S.eblur = e.target.checked; if (S.eblur) S.blur = false; syncControls(); await reloadAll(); drawAll(); saveHash(); });
  $("scatter").addEventListener("change", async e => { S.scatter = e.target.checked; await reloadAll(); drawAll(); saveHash(); });
  $("compare").addEventListener("change", async e => {
    S.compare = e.target.checked; layoutPanes();
    if (S.compare) { fix(S.panels[1]); await loadPane(1); fillSelects(1); }
    rebuildTimeline(); drawAll(); saveHash();
  });
  $("range").addEventListener("change", e => { setRange(e.target.value); syncControls(); drawAll(); saveHash(); });
  $("linthresh").addEventListener("change", e => { const v = Number(e.target.value); S.linthresh = e.target.value !== "" && v > 0 ? v : null; drawAll(); saveHash(); });
  $("resetZoom").addEventListener("click", () => setZoom(null, true));
  $("undo").addEventListener("click", () => H.undo());
  $("redo").addEventListener("click", () => H.redo());
  $("addContour").addEventListener("click", () => { S.contours.push({ levels: "50%", color: "#00ff88", width: 1, on: true }); renderTools(); toolChanged(); });
  $("addRef").addEventListener("click", () => { S.refs.push({ kind: "circle", values: "5.2", color: "#7fdbff", dash: "dashed", width: 1, on: true }); renderTools(); toolChanged(); });
  $("cutDir").addEventListener("change", e => { S.cut = { ...S.cut, dir: e.target.value }; drawAll(); saveHash(); });
  $("cutAt").addEventListener("change", e => { S.cut = { ...S.cut, at: Number(e.target.value) || 0 }; drawAll(); saveHash(); });
  $("precache").addEventListener("click", precache);
  $("cacheMB").addEventListener("change", e => { S.cacheMB = Math.max(100, Math.min(16000, Number(e.target.value) || 1500)); applyCacheLimit(); syncControls(); saveHash(); });
  $("vmax").addEventListener("change", e => { S.vmax = Number(e.target.value) || null; drawAll(); saveHash(); });
  $("decades").addEventListener("change", e => { S.decades = Math.max(0.5, Number(e.target.value) || 3); drawAll(); saveHash(); });
  $("cmap").addEventListener("change", e => { S.cmap = e.target.value; drawAll(); saveHash(); });
  $("link").addEventListener("change", e => { S.link = e.target.checked; drawAll(); saveHash(); });
  $("fps").addEventListener("change", e => { S.fps = Math.max(1, Math.min(60, Number(e.target.value) || 8)); saveHash(); });
  $("loop").addEventListener("change", e => { S.loop = e.target.checked; saveHash(); });
  // dpi: a preset, or "manual" with any value (2026-11-05, Aaron)
  $("dpi").addEventListener("change", e => {
    if (e.target.value === "manual") { $("dpiNum").style.display = ""; $("dpiNum").value = S.dpi || 150; $("dpiNum").focus(); return; }
    S.dpi = Number(e.target.value) || 0; S.rscale = 1; drawAll(); saveHash();
  });
  $("dpiNum").addEventListener("change", e => { const v = Number(e.target.value); if (v >= 10 && v <= 1200) { S.dpi = v; S.rscale = 1; } drawAll(); saveHash(); });
  $("lcShow").addEventListener("change", e => { S.lcShow = e.target.checked; $("lcH").disabled = $("lcW").disabled = !S.lcShow; drawLC(); saveHash(); });
  $("lcW").addEventListener("change", e => { const v = Number(e.target.value); S.lcW = e.target.value === "" || !(v >= 240) ? 0 : Math.min(4000, v); e.target.value = S.lcW || ""; drawLC(); saveHash(); });
  $("lcH").addEventListener("change", e => { const v = Number(e.target.value); S.lcH = v >= 80 ? Math.min(1200, v) : 190; e.target.value = S.lcH; drawLC(); saveHash(); });
  { // drag the light curve's corner grip to set its width and height, as the image's; double-click: fit, 190 px
    const g = $("lcGrip"); let st = null, raf = 0;
    g.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); g.setPointerCapture(e.pointerId);
      st = { x: e.clientX, y: e.clientY, w: $("lc").getBoundingClientRect().width, h: S.lcH || 190 }; });
    g.addEventListener("pointermove", e => { if (!st) return;
      S.lcH = Math.round(Math.max(80, Math.min(1200, st.h + e.clientY - st.y)));
      S.lcW = Math.round(Math.max(240, st.w + 2 * (e.clientX - st.x)));   // the box is centered: both sides move
      $("lcH").value = S.lcH; $("lcW").value = S.lcW;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; drawLC(); }); });
    const end = () => { if (st) { st = null; saveHash(); } };
    g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);
    g.addEventListener("dblclick", () => { S.lcH = 190; S.lcW = 0; $("lcH").value = 190; $("lcW").value = ""; drawLC(); saveHash(); });
  }
  $("sizeIn").addEventListener("change", e => { const v = Number(e.target.value); S.sizeIn = e.target.value === "" || !(v >= 1) ? 0 : Math.min(40, v); S.size = 0; drawAll(); saveHash(); });
  $("smoothImg").addEventListener("change", e => { S.smoothImg = e.target.checked; drawAll(); saveHash(); });
  $("fade").addEventListener("change", e => { S.fade = e.target.checked; syncControls(); saveHash(); });
  $("fadeS").addEventListener("change", e => { S.fadeS = Math.max(0.1, Math.min(3, Number(e.target.value) || 0.7)); syncControls(); saveHash(); });
  $("slider").addEventListener("input", e => { S.t = S.want = T[Number(e.target.value)]; drawAll(); });
  $("slider").addEventListener("change", () => { prefetch(); saveHash(); });
  $("play").addEventListener("click", () => setPlaying(!playing));
  $("first").addEventListener("click", () => { setT(0); drawAll(); saveHash(); });
  $("prev").addEventListener("click", () => { setT(tIndex() - 1); drawAll(); saveHash(); });
  $("next").addEventListener("click", () => { setT(tIndex() + 1); drawAll(); prefetch(); saveHash(); });
  window.addEventListener("keydown", e => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
    if (e.key === " ") { e.preventDefault(); setPlaying(!playing); }
    else if (e.key === "ArrowRight") { setT(tIndex() + 1); drawAll(); prefetch(); }
    else if (e.key === "ArrowLeft") { setT(tIndex() - 1); drawAll(); }
  });
  let rz; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(drawAll, 120); });
  $("png").addEventListener("click", () => savePNG(compose, `RT_${S.panels[0].reading}_i${S.panels[0].inc}_${S.panels[0].f}_t${S.t.toFixed(0)}`));
  $("lcPng").addEventListener("click", () => savePNG(() => $("lc"), `${paneFile(S.panels[0])}${S.compare ? "_vs_B" : ""}_lightcurve`));
  $("lcMp4").addEventListener("click", () => makeMovie(() => $("lc"), `${paneFile(S.panels[0])}${S.compare ? "_vs_B" : ""}_lightcurve`));
  $("cutPng").addEventListener("click", () => savePNG(() => $("cut"), `${paneFile(S.panels[0])}_cut_t${S.t.toFixed(0)}`));
  $("cutMp4").addEventListener("click", () => makeMovie(() => $("cut"), `${paneFile(S.panels[0])}_cut`));
  $("textMode").addEventListener("change", e => { S.textMode = e.target.value; drawAll(); saveHash(); });
  $("textMult").addEventListener("change", e => { const v = Number(e.target.value); S.textMult = v > 0 ? Math.min(5, v) : 1; drawAll(); saveHash(); });
  $("movie").addEventListener("click", () => makeMovie());
}

// ---- export ------------------------------------------------------------------------------------------------------
async function compose() {                                    // the panes side by side; below, the cut (if on) and the light curve
  const cs = PANES.filter(P => P.shown).map(P => P.el.canvas), gap = 12 * (LAST_D ?? dpr());
  const below = [...(S.cut?.dir === "alpha" || S.cut?.dir === "beta" ? [$("cut")] : []), ...(S.lcShow === false ? [] : [$("lc")])];
  const W = cs.reduce((s, c) => s + c.width, 0) + gap * (cs.length - 1), hp = Math.max(...cs.map(c => c.height));
  const H = hp + below.reduce((s, c) => s + gap + c.height, 0);
  const out = document.createElement("canvas"); out.width = Math.max(W, ...below.map(c => c.width)); out.height = H;
  const ctx = out.getContext("2d"); ctx.fillStyle = R.THEME.bg; ctx.fillRect(0, 0, out.width, out.height);
  let x = 0; for (const c of cs) { ctx.drawImage(c, x, 0); x += c.width + gap; }
  let y = hp; for (const c of below) { y += gap; ctx.drawImage(c, 0, y); y += c.height; }
  return out;
}
// the tile's file name, with what was applied to it (the stored blur, ehtim's blur, the scattering where offered)
const paneFile = p => { const P = PANES[S.panels.indexOf(p)] || {}, o = P.opts || {};
  return `RT_i${p.inc}_${readingTag(p)}${(p.d ?? 4) !== 4 ? "_d" + p.d : ""}_${p.f}${o.blur ? "_blur" : ""}${o.eblur ? "_eblur" : ""}${o.scatter && !P.scatWhy ? "_scat" : ""}`; };
// one PNG of grab()'s canvas (everything, or one tile), drawn as the export setting says
async function savePNG(grab, name) {
  K.exporting(true);
  try {
    await drawAll();
    const c = await grab(), a = document.createElement("a");
    a.href = c.toDataURL("image/png"); a.download = `${name}.png`; a.click();
  } finally { K.exporting(false); drawAll(); }
}
// an MP4 of the run of grab()'s canvas: everything (compose, the Export box) or one tile (its own buttons)
async function makeMovie(grab = compose, tileName = null) {
  const note = $("exportNote");
  if (!hasMovieApi) { note.textContent = "MP4 needs serve.py with ffmpeg"; return; }
  if (S.view === "mean") { note.textContent = "switch to 'frame' for a movie"; return; }
  const M = K.movieStart(); if (!M) return;                  // a second click on its button stops it
  setPlaying(false);
  const p = S.panels[0], job = "rt" + Date.now().toString(36);
  const name = tileName ?? `RT_i${p.inc}_${readingTag(p)}${(p.d ?? 4) !== 4 ? "_d" + p.d : ""}_${p.f}${S.compare ? "_vs_" + S.panels[1].inc + "_" + readingTag(S.panels[1]) + "_" + S.panels[1].f : ""}${S.blur ? "_blur" : ""}${S.eblur ? "_eblur" : ""}${S.scatter ? "_scat" : ""}`;
  const t0 = S.t;
  K.exporting(true);                                          // the frames are drawn light
  try {
  for (let i = 0; i < T.length; i++) {
    S.t = T[i]; $("slider").value = i; await drawAll(); prefetch();
    const blob = await new Promise(res => Promise.resolve(grab()).then(c => c.toBlob(res, "image/png")));
    const r = await fetch(`/api/movie/frame?job=${job}&i=${i}`, { method: "POST", headers: { "Content-Type": "image/png" }, body: blob });
    if (!r.ok) { const e = (await r.json()).error; note.textContent = `frame ${i}: ${e}`; K.movieEnd(`MP4 failed at frame ${i}: ${e}`); return; }
    K.movieProgress(i + 1, T.length);
    if (M.cancel) {
      await fetch("/api/movie/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job }) }).catch(() => {});
      note.textContent = "MP4 stopped"; K.movieEnd("MP4 stopped; nothing written");
      return;
    }
    note.textContent = `MP4: frame ${i + 1} / ${T.length}`;
  }
  } finally { K.exporting(false); }
  const r = await fetch("/api/movie/finish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job, name, fps: S.fps }) });
  const j = await r.json();
  // the written movie as a link (2026-11-13, Aaron: "made clickable, so I can just go right to it")
  if (j.ok) {
    const a = document.createElement("a");
    a.href = "/" + j.file; a.target = "_blank"; a.rel = "noopener"; a.textContent = j.file;
    note.replaceChildren("wrote ", a);
  } else note.textContent = `ffmpeg: ${j.error}`;
  K.movieEnd(j.ok ? `MP4 saved: A-Visualizer/visualizer/${j.file}` : `ffmpeg failed: ${j.error}`);
  S.t = t0; rebuildTimeline(); drawAll();
}

// ---- URL state ---------------------------------------------------------------------------------------------------
let hashTimer;
const writeHash = () => history.replaceState(null, "", "#" + encodeURIComponent(JSON.stringify(S)));
// every change ends here: the URL, then one undo step (after the debounce, so a drag or typing is one step)
function saveHash() { clearTimeout(hashTimer); hashTimer = setTimeout(() => { writeHash(); H.record(); }, 150); }
/** Keys a state may lack (an old hash, a saved view) get their defaults; malformed new keys are dropped. */
function sanitize(o) {
  const out = { ...o };
  const z = out.zoom;
  if (z != null && !(typeof z === "object" && ["x0", "x1", "y0", "y1"].every(k => Number.isFinite(z[k])) && z.x1 > z.x0 && z.y1 > z.y0)) out.zoom = null;
  if (!Array.isArray(out.contours)) delete out.contours;
  if (!Array.isArray(out.refs)) delete out.refs;
  if (!(out.cut && typeof out.cut === "object")) delete out.cut;
  if (!(out.text && typeof out.text === "object")) delete out.text;
  if (!(out.ticks && typeof out.ticks === "object")) delete out.ticks;
  else out.ticks = Object.fromEntries(["cbar", "x", "y"].map(k => { const v = out.ticks[k];
    return [k, Array.isArray(v) && v.length && v.every(Number.isFinite) ? v : null]; }));
  if (out.blur && out.eblur) out.eblur = false;             // the two blurs exclude each other
  if (!Array.isArray(out.panels)) delete out.panels;
  else out.panels = [0, 1].map(k => ({ ...DEFAULTS.panels[k], ...(out.panels[k] || {}) }));
  return out;
}
function loadHash() {
  try { const o = JSON.parse(decodeURIComponent(location.hash.slice(1))); if (o && typeof o === "object") Object.assign(S, sanitize(o)); } catch { /* no state */ }
}

// ---- undo / redo and saved views (2026-11-05, Aaron: as the general visualizer) ----------------------------------
// The undo steps leave out the time (stepping or playing is not an edit) and the cache size; a step back keeps the
// time shown. Saved views keep the time.
const histState = () => JSON.stringify(S, (k, v) => (k === "t" || k === "want" || k === "cacheMB" ? undefined : v));
async function applyState(json) {
  let o; try { o = JSON.parse(json); } catch { return; }
  if (!o || typeof o !== "object") return;
  setPlaying(false);
  const keep = { t: S.t, want: S.want, cacheMB: S.cacheMB };
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, JSON.parse(JSON.stringify(DEFAULTS)), keep, sanitize(o));
  for (const p of S.panels) fix(p);
  K.closePopover();
  layoutPanes(); await reloadAll();
  fillSelects(0); fillSelects(1);
  applyCacheLimit(); rebuildTimeline(); syncControls(); renderTools();
  await drawAll(); writeHash();
  H.record();                                                 // a loaded view is a step (ignored while undoing)
}
const H = K.history(histState, applyState);

// ---- start ---------------------------------------------------------------------------------------------------------
async function start() {
  loadHash();
  try { IDX = await (await fetch("../data/rt_index.json", { cache: "no-store" })).json(); }
  catch { $("status").textContent = "no data/rt_index.json: run gr/export_rt.py"; return; }
  try { SCAT = await (await fetch("../data/rt_scatter/index.json", { cache: "no-store" })).json(); } catch { SCAT = null; }
  try { const ping = await (await fetch("/api/ping")).json(); hasMovieApi = (ping.features || []).includes("movie"); } catch { hasMovieApi = false; }
  const d4 = IDX.datasets.filter(d => dOf(d) === 4), full = d4.filter(d => d.frames > 1).length, tests = IDX.datasets.length - d4.length;
  $("status").textContent = `${d4.length} datasets at d = 4 (${full} full runs, ${d4.length - full} dump-1450 snapshots)` + (tests ? ` + ${tests} at other d (d = 8: the production retrace and test sets)` : "");
  for (let k = 0; k < 2; k++) { fix(S.panels[k]); PANES[k] = { el: buildPane(k), shown: false }; }
  K.initExportLight();
  K.initTheme(() => drawAll());
  applyCacheLimit();
  wire(); syncControls(); renderTools(); layoutPanes();
  for (let k = 0; k < 2; k++) if (PANES[k].shown) { await loadPane(k); fillSelects(k); }
  if (!S.compare) { fillSelects(1); }
  rebuildTimeline(); await drawAll(); prefetch();
  H.record();                                                 // the first undo step: the page as it opened
  K.viewsBox("rtpage", () => JSON.stringify(S), applyState);
}
start();
