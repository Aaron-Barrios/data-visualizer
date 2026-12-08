// pagekit.js — what the RT page (rt.html) and the fluid split page (fluid.html) share, 2026-11-05 (Aaron: "an option
// for dark mode", and text "proportional (similar to the frames that make up the movies)").
//  * theme: the general visualizer's three (app.js): light · dark page (plots as usual) · dark page and dark plots,
//    kept per browser under the same key (aptvis.theme), so the pages and the general visualizer agree. Exports (PNG,
//    MP4) are drawn light, as the general visualizer's are: exporting(true) while one is drawn.
//  * text: "movie" sizes every font as the same fraction of the plot's side as the movie frames do (frac: the tick
//    labels' share), times a multiplier; "fixed" keeps the general visualizer's pixel sizes, times the multiplier.
import * as R from "./render.js";

const THEMES = [["light", "☀", "light"], ["dark", "◐", "dark page, plots as usual"],
                ["darkplots", "●", "dark page and dark plots (exports too, unless 'exports light' is on)"]];
let theme = "light", exportingNow = false;
try { theme = localStorage.getItem("aptvis.theme") || "light"; } catch { /* no storage */ }
{ const q = new URLSearchParams(location.search).get("theme");    // ?theme=dark|darkplots|light overrides (links)
  if (THEMES.some(([k]) => k === q)) theme = q; }

// exports as shown (default since 2026-11-05, Aaron: "when the plot saves, it's in light mode. Can you fix that?")
// or always light (the general visualizer's way; the "exports light" box); per browser
let exportLight = false;
try { exportLight = localStorage.getItem("aptvis.exportLight2") === "1"; } catch { /* no storage */ }
export const plotDark = () => theme === "darkplots" && !(exportingNow && exportLight);
export function exporting(on) { exportingNow = on; }
/** The "exports light" checkbox (element #exportLight). */
export function initExportLight() {
  const c = document.getElementById("exportLight"); if (!c) return;
  c.checked = exportLight;
  c.addEventListener("change", () => { exportLight = c.checked; try { localStorage.setItem("aptvis.exportLight2", c.checked ? "1" : "0"); } catch { /* no storage */ } });
}
function apply() {
  document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
  for (const b of document.querySelectorAll("#theme button")) b.classList.toggle("on", b.dataset.t === theme);
}
/** The ☀ ◐ ● switch in the element #theme; redraw() after a change. */
export function initTheme(redraw) {
  const box = document.getElementById("theme");
  if (box) {
    box.className = "seg";
    box.replaceChildren(...THEMES.map(([k, ch, tip]) => {
      const b = document.createElement("button"); b.dataset.t = k; b.title = tip; b.textContent = ch;
      b.addEventListener("click", () => {
        theme = k; try { localStorage.setItem("aptvis.theme", k); } catch { /* no storage */ }
        apply(); redraw();
      });
      return b;
    }));
  }
  apply();
}

/** The font scale for a plot of side `side` CSS px: "movie" makes the tick labels `frac` of it. */
export function fontScale(mode, mult, side, frac) {
  const m = mult > 0 ? mult : 1;
  return mode === "fixed" ? m : Math.max(0.6, (frac * side) / 11) * m;
}
/** render.js's text sizes, scaled (title, axis labels, ticks, colour bar). */
export function useFonts(fs) {
  R.useStyle({ title: 12 * fs, label: 12 * fs, tick: 11 * fs, legend: 11 * fs, cbar: 11 * fs, cbarTick: 10 * fs });
}

// ---- 2026-11-05 (Aaron: the general visualizer's options that make sense on these pages) -------------------------
import { hasMath, drawRich, measureRich } from "./mathtext.js";

/** Text that may hold $...$ LaTeX (mathtext.js, as the general visualizer's labels): draw / measure. */
export function richText(ctx, s, x, y, sizePx, bold = false) {
  if (hasMath(s)) drawRich(ctx, s, x, y, sizePx, R.STYLE.family, bold); else ctx.fillText(s, x, y);
}
export function richWidth(ctx, s, sizePx, bold = false) {
  return hasMath(s) ? measureRich(ctx, s, sizePx, R.STYLE.family, bold) : ctx.measureText(s).width;
}

// popovers: a small box of controls at the click (click-to-set, text editing); Escape or a click outside closes it
let POP = null;
(() => {
  const st = document.createElement("style");
  st.textContent = `.kpop{position:fixed;z-index:50;background:var(--panel);color:var(--fg);border:1px solid var(--line);
    border-radius:8px;padding:8px 10px;box-shadow:0 6px 24px rgba(0,0,0,.25);font:12px system-ui,sans-serif;min-width:220px}
    .kpop .r{display:flex;gap:6px;align-items:center;margin:4px 0;flex-wrap:wrap}.kpop .t{font-weight:600;margin-bottom:4px}
    .kpop .r>label:first-child{min-width:56px;color:var(--dim)}.kpop input[type=text]{width:220px}
    .kpop .h{color:var(--dim);font-size:11px;max-width:260px}`;
  document.head.append(st);
})();
export function closePopover() { POP?.remove(); POP = null; }
/** Open a popover at client (x, y); build(el) fills it. */
export function popover(x, y, title, build) {
  closePopover();
  const el = document.createElement("div"); el.className = "kpop";
  const t = document.createElement("div"); t.className = "t"; t.textContent = title; el.append(t);
  build(el);
  document.body.append(el);
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(4, Math.min(x + 8, innerWidth - w - 8)) + "px";
  el.style.top = Math.max(4, Math.min(y + 8, innerHeight - h - 8)) + "px";
  POP = el;
  setTimeout(() => {
    const off = e => { if (!POP) return document.removeEventListener("mousedown", off);
      if (!POP.contains(e.target)) { closePopover(); document.removeEventListener("mousedown", off); } };
    document.addEventListener("mousedown", off);
  });
  return el;
}
addEventListener("keydown", e => { if (e.key === "Escape") closePopover(); });
/** A labelled row of a popover; returns the row. */
export function row(el, label, ...children) {
  const r = document.createElement("div"); r.className = "r";
  if (label != null) { const l = document.createElement("label"); l.textContent = label; r.append(l); }
  r.append(...children); el.append(r); return r;
}
export function input(type, value, on, attrs = {}) {
  const i = document.createElement("input"); i.type = type;
  if (type === "checkbox") i.checked = !!value; else i.value = value ?? "";
  Object.assign(i, attrs);
  i.addEventListener("change", () => on(type === "checkbox" ? i.checked : i.value));
  return i;
}
export function select(options, value, on) {
  const s = document.createElement("select");
  for (const [v, t] of options) { const o = document.createElement("option"); o.value = v; o.textContent = t; s.append(o); }
  s.value = value; s.addEventListener("change", () => on(s.value)); return s;
}
export function button(text, on) { const b = document.createElement("button"); b.textContent = text; b.addEventListener("click", on); return b; }
export function hint(text) { const d = document.createElement("div"); d.className = "h"; d.textContent = text; return d; }
/** Edit one text (title, label): empty restores the automatic one. */
export function editText(x, y, what, current, auto, onSet) {
  popover(x, y, `edit ${what}`, el => {
    const i = input("text", current ?? auto, v => onSet(v === "" || v === auto ? null : v));
    row(el, null, i);
    row(el, null, button("↺ automatic", () => { onSet(null); closePopover(); }));
    el.append(hint("$...$ for LaTeX, e.g. $\\Theta_e$, $\\beta_p$. Applies live; kept in the URL and in exports."));
    setTimeout(() => { i.focus(); i.select(); });
    i.addEventListener("input", () => onSet(i.value === "" || i.value === auto ? null : i.value));
  });
}
export const inside = (r, x, y) => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

// undo / redo over the page state (a JSON string per step; consecutive equal states are one step)
export function history(getState, applyState) {
  const past = [], future = [];
  let last = null, applying = false;
  const api = {
    record() { if (applying) return; const s = getState(); if (s === last) return; if (last != null) past.push(last); if (past.length > 200) past.shift(); future.length = 0; last = s; },
    async undo() { if (!past.length) return; future.push(last); last = past.pop(); applying = true; try { await applyState(last); } finally { applying = false; } },
    async redo() { if (!future.length) return; past.push(last); last = future.pop(); applying = true; try { await applyState(last); } finally { applying = false; } },
  };
  addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); api.undo(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); api.redo(); }
  });
  return api;
}

// saved views: {name: state} in visualizer/views/library/<page>_views.json (serve.py's views API, read statically)
export async function loadViews(page) {
  try { const r = await fetch(`../views/library/${page}_views.json`, { cache: "no-store" }); return r.ok ? await r.json() : {}; }
  catch { return {}; }
}
export async function saveViews(page, obj) {
  const r = await fetch(`/api/views/library/${page}_views`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
}
/** The saved-views box (in element #views): a list, load, save as, delete. */
export async function viewsBox(page, getState, applyState) {
  const box = document.getElementById("views"); if (!box) return;
  let all = await loadViews(page);
  const render = () => {
    box.replaceChildren();
    const names = Object.keys(all).sort();
    const sel = select([["", names.length ? "— saved views —" : "(none saved)"], ...names.map(n => [n, n])], "", () => {});
    const name = input("text", "", () => {}, { placeholder: "name", style: "width:120px" });
    const note = hint("");
    row(box, null, sel, button("load", async () => { if (sel.value) { await applyState(JSON.stringify(all[sel.value])); note.textContent = `loaded ${sel.value}`; } }),
      button("delete", async () => { if (!sel.value) return; delete all[sel.value]; try { await saveViews(page, all); render(); } catch (e) { note.textContent = e.message; } }));
    row(box, null, name, button("save as", async () => {
      const n = name.value.trim().replace(/[^\w.\- ]/g, "_"); if (!n) { note.textContent = "give a name"; return; }
      all[n] = JSON.parse(getState());
      try { await saveViews(page, all); render(); } catch (e) { note.textContent = `not saved: ${e.message}`; }
    }));
    box.append(note);
  };
  render();
}

// MP4 progress on the button that started it (2026-11-05, Aaron: pressing MP4 "just plays the video again"): the
// button counts the frames ("■ 47 / 265", click it to stop), the other MP4 buttons wait, and a note says where the
// file went. One movie at a time.
let MOVIE = null;
const MP4_BUTTONS = '#movie, #mapMp4, #cutMp4, #lcMp4, [data-x="mp4"]';
/** Start: the movie's handle, or null if one is running (a click on its button stops it). */
export function movieStart() {
  if (MOVIE) { MOVIE.cancel = true; return null; }
  const a = document.activeElement, btn = a && a.matches?.(MP4_BUTTONS) ? a : document.getElementById("movie");
  MOVIE = { btn, label: btn?.textContent, title: btn?.title, cancel: false };
  for (const b of document.querySelectorAll(MP4_BUTTONS)) if (b !== btn) b.disabled = true;
  if (btn) { btn.title = "click to stop"; btn.classList.add("on"); }
  return MOVIE;
}
export function movieProgress(i, n) { if (MOVIE?.btn) MOVIE.btn.textContent = `■ ${i} / ${n}`; }
export function movieEnd(msg) {
  if (!MOVIE) return;
  const { btn, label, title } = MOVIE; MOVIE = null;
  for (const b of document.querySelectorAll(MP4_BUTTONS)) b.disabled = false;
  if (btn) { btn.textContent = label; btn.title = title; btn.classList.remove("on"); }
  if (msg) toast(msg);
}
export function toast(msg) {
  const t = document.createElement("div");
  t.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:60;background:var(--panel);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px 12px;box-shadow:0 6px 24px rgba(0,0,0,.25);font:12px system-ui,sans-serif;max-width:480px";
  t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 9000);
}
