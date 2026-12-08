# A-Visualizer: the GR ray-traced images in the browser

This folder is Nicholas Rackers's Aperture4 visualizer (v8.10, handoff of 2026-10-16), adapted to
show general-relativistic ray-traced (GRRT) images and fluid movies of a ray-tracing project.

## Open it

Run `serve.py` on the machine that holds the data (port 8765 below) and forward the port (e.g. VS Code Remote).

- **RT page:** <http://localhost:8765/viewer/rt.html>
- **Fluid split page:** <http://localhost:8765/viewer/fluid.html> (the split movies, e.g. `split_rho_beta_d8`, redrawn live)
- **General visualizer:** <http://localhost:8765/viewer/> (linked plots and figures, movie export; its quantities
  are listed under "images", "mean images" and "light curves")

To start the server (any Python 3 with numpy):

```
cd a-visualizer/visualizer
python serve.py 8765
```

## Paths

The `gr/` scripts read the ray-tracing project's files. Two settings, from the environment or from
`gr/local.env` (`KEY=VALUE` lines, git-ignored, one per machine; see `gr/rtpaths.py`):
- `RT_PROJECT`: the project's root (`pipeline/`, `fluid_out/`, `.venv/` with h5py, `.venv-ehtim/` with ehtim);
- `RT_RUN`: the run's folder under `fluid_out/`.

## The RT page (`visualizer/viewer/rt.html`, `js/rt.js`)

**Image selection.** Pick the image with four menus:
- reading: relabeled (ions) or pair plasma;
- inclination;
- R_high (relabeled only);
- frequency.

Inclinations marked with a dump number, e.g. "(1450)", exist only as a single snapshot of that dump.

A fifth menu picks the coarse-graining **d** of the traced fluid: every d with stores of the production tag
appears (export_rt.py takes every d). Runs with only a few dumps are noted on the page, and the light curve shows
them as points.

**Display options.**
- **Time:** slider, play/pause, ←/→ step, fps, loop.
- **Image:** the frame or the time average over the window T_MIN ≤ t < T_MAX of `gr/export_rt.py`;
  optionally blurred with the 20 µas EHT beam (circular Gaussian).
- **Sgr A* scattering** (beside the blur): the image convolved with Sgr A*'s ensemble-average
  interstellar-scattering kernel from ehtim (`ScatteringModel()`, the dipole model of Johnson et al. 2018:
  23.4 × 11.9 µas at PA 81.9° at 230 GHz, 10.4 × 5.3 µas at 345 GHz: the model's FWHM). The image is placed at position angle 0
  (north up = +β, east left = −α, as ehtim shows it). It is applied in the browser (`rt.js`, `ProcSource`:
  an FFT with the kernel's precomputed multiplier, ~50 ms per 512² frame) to whatever is shown (frame or time
  average, blurred or not), so it needs no new export. Flux is kept. The color range "fixed over the run" uses the
  stored maxima times the peak the kernel keeps on the time average. Not offered at 86 GHz (the kernel,
  ~150 × 85 µas, is about as wide as the ~300 µas field and would wrap around it) or at MHz. Title "· scattered";
  file names `_scat`.
- **ehtim blur** (beside the scattering): ehtim's own `Image.blur_circ(20 µas)`, i.e. scipy's
  `gaussian_filter` (a sampled Gaussian cut at 4σ, edges mirrored), applied in the browser to the unblurred image
  (`rt.js`, `gaussReflect`; equal to ehtim's to float32 precision, ~0.2 s per 512² frame).
  It differs from the stored 20 µas blur (an FFT, which wraps round the edges) only near the edges.
  The two blurs exclude each other; with the scattering, both are applied. Colour range "fixed over the run": the
  stored blur's maxima. Title "· ehtim blur"; file names `_eblur`.
- **Color:**
  - scale: brightness temperature, linear or log (how many decades);
  - range: fixed over the run (the median of the per-frame maxima), each frame, or manual;
  - colormap: afmhot by default.
- **Size and dpi** (as matplotlib's figsize and dpi): each image's side in inches (blank: fit the pane) and the dpi (a preset, "manual…" for any value, or the screen's); pixels = inches × dpi, shown under them (canvas capped at ~40 Mpx).
  PNG and MP4 exports are the canvases, so they follow these settings. "smooth" on (interpolated) or off (each of
  the 512² pixels a sharp block).
- **Axes:** α, β in r_g or µas (µas per r_g from the camera's mass and the distance, manifest `rt.rg_uas`).
- **Fade into:** a cross-fade, 0.7 s by default and adjustable, when a pane's options change. The time you chose
  is kept across changes: the new run shows its nearest frame, and single-dump snapshots leave it alone.
- **Compare:** a second image with its own menus, sharing the time and, optionally, the color range.

**Zoom, clicking, tools** (2026-11-05, as the general visualizer):
- **Zoom and pan:** the wheel zooms about the cursor, drag pans, double-click or "reset zoom" goes back; both
  images share the window (`zoom` in the URL, in r_g).
- **Colour:** linear, log or symlog (with its linthresh); range "visible area" (the max of the pixels in view)
  besides fixed over the run / each frame / manual.
- **Clicking:** the color bar opens its settings; an axis's numbers open the zoom window; a title, axis label or
  the color bar's label opens it for editing ($...$ LaTeX). Shift-click on an image puts the 1D cut there.
- **Fit and resize** (2026-11-09): by default each image fills its pane's width. Drag the corner grip at the pane's bottom right to set the side
  (the same as typing it in the size box); double-click the grip, or clear the box, to fit again. The plot is
  centered in its pane, and with a set size the pane shrinks to the plot.
- **Light curve** (2026-11-09): "light curve" in the Image box shows or hides it and sets its height and width in
  px (defaults: 190 tall, the column's width). Its corner grip resizes it as the image's does: a set width shrinks
  the box to the plot, centered; double-click the grip to fit again. A hidden light curve is also left out of the
  PNG / MP4 exports.
- **Manual ticks** (2026-11-08): the color bar's and each axis's popover has "ticks: automatic / manual
  ticks"; manual takes a list (`0, 2, 4` or spaces) in the numbers' own unit (the bar's 10^n K, r_g or µas)
  and starts from the ticks shown. Kept in the URL (`ticks`: K and r_g) and in PNG/MP4 exports.
- **Tools:** contours of T_b (levels in K, or % of the frame's max), reference lines (circles of radius r about the
  center, lines at α or β), and a 1D cut (T_b along α at β, or along β at α, for each image, in a panel above the
  light curve; in PNG/MP4 when on).
- **Undo / redo** (↶ ↷, Ctrl+Z / Ctrl+Y; the time is not an undo step); **saved views** by name
  (`visualizer/views/library/rtpage_views.json`); **precache** every frame of the shown images, with the cache size.

**Readouts and export.**
- **Time on the image:** each image shows its frame's time (or "time average") at the top, centered between
  its title and the T_b label; when the title is too long, on its own line above (both images then keep the
  same height). It is part of PNG and MP4 exports.
- **Light curve:** F_ν in Jy of each shown image. A cursor marks the current time; click to jump there. The
  averaging window is shaded, and in time-average mode the mean flux is drawn dashed.
- **Hover:** α, β (in r_g and µas), radius and T_b under the cursor.
- **Export:** PNG of the page, or an MP4 of the whole run (written to `visualizer/movies/` by serve.py and ffmpeg).

The page keeps its state in the URL, so a link brings back the same view.

## Shared by the RT and fluid pages (`js/pagekit.js`)

- **Theme:** ☀ light · ◐ dark page · ● dark page and dark plots, the general visualizer's three, kept per browser
  under the same key (so all pages agree); `?theme=dark` etc. in the URL overrides. PNG and MP4 exports are drawn
  as shown (● saves dark images); tick "exports light" (under Export) to always save light, as the general
  visualizer does.
- **Per-tile export:** each image (top left, before its menus), the 1D cut and the light curve (top right) have
  their own PNG and MP4 buttons; on the fluid page the map and the cut (top left). The Export box saves everything
  together (images, cut, light curve; on the fluid page the map and the cut).
- **Text size:** "as movie" (default) scales every label with the plot, the same fraction of it as the movie
  frames (tick labels ~3.2% of the image side on the RT page, ~2.1% of the disk on the fluid page); "fixed"
  keeps the pixel sizes. Both take a multiplier.

## The fluid split page (`visualizer/viewer/fluid.html`, `js/fluid.js`)

Redraws the ray-tracing project's split movies (`pipeline/evolution_movie.py`, `render_split`) from the movie's own
fields, so their look can be tuned before a movie is made. The (x, z) plane is shown with x = ±R: the left field
at x < 0 (mirrored), the right one at x > 0, each cell drawn flat as `pcolormesh` does.

- **Fields:** any of ρ, β_p, Θ_e, σ, |J|, n_e/n_p, ν_p/ν_B, Θ_e,⊥/Θ_e,∥, Θ_eq on either side (the same one
  twice gives a mirrored pair), plus the relabeled NΘ_e/R(β_p), computed in the page from Θ_e, β_p and σ, so
  R_low, R_high and the σ cut change live. Swap sides with one button.
- **Color, per side:** log or linear, min/max (default: the movie's limits; "auto" restores them, "frame"
  takes the shown frame's 10–90th percentiles), colormap, and an optional offset: x × max(field) added to every
  cell of the grid (x default 10⁻⁵): blank cells (invalid fluid, no electrons) count as 0 and anything still ≤ 0
  is put at the offset, so the whole grid is colored. The max is by default the median over the run of each
  dump's maximum, one number, so the offset does not flicker (a frame's own max can jump between frames, and the run's
  largest value can be an outlier); "this frame's max" and
  "run max" are in a menu. For NΘ_e/R(β_p) the max is Θ_e's times N/min(R_low, R_high).
- **Display:** flat cells, as the movie (`pcolormesh`), or "smooth": bilinear between cell centers, in θ and
  log r, and in log10 of the value on a log scale (blank neighbors left out). It removes the blocks far out
  but adds no resolution: a smaller d does.
- **Size and dpi** (as matplotlib's figsize and dpi): the figure's width in inches (blank: fit the page; a wider
  figure scrolls) and the dpi (a preset, "manual…" for any value, or the screen's); pixels = inches × dpi, shown under them (capped at ~40 Mpx).
  10 in at 150 dpi gives the movie's frame (1500 px wide). PNG and MP4 exports are the canvas. Display only: the
  data stay at d's cells.
- **Bounds:** a circle of radius r_max (with optional rings and θ spokes, as the movie) or a rectangle in x and z.
- **Zoom and pan,** as the general visualizer's 2D panels: the wheel zooms about the cursor, dragging pans,
  double-click (or "reset zoom") goes back to the bounds; a zoomed circle gets x/z axes. Changing the bounds or
  the shape resets the zoom; the zoom is kept in the URL and in exported PNGs/MP4s.
- **Field lines:** contours of the flux function ψ (the movie's levels: n evenly spaced, symmetric about 0) on
  the left, right or both halves; number, width, opacity.
- **Clicking (as the general visualizer):** a color bar opens its scale (log, linear, symlog with its linthresh),
  min/max, limits from "auto" (the movie's), "frame", "visible" (the cells in view) or "run" (every dump; 10–90th
  percentiles), and colormap; an axis's numbers open the zoom window; a title or axis label opens it for editing
  ($...$ LaTeX). Shift-click on the map puts the 1D cut there.
- **Tools:** contours of any field (levels, side, color, width; several), reference lines (circles at r, rays at θ,
  lines at x and z), and a 1D cut (each side's field along r at θ, or along θ at r, in a panel under the map).
  Field lines can also run through footpoints: through the equator at listed r, or through the horizon at listed θ
  (the general visualizer's footpoint preset, adapted to a black hole), besides the movie's even levels.
- **Undo / redo** (↶ ↷ or Ctrl+Z / Ctrl+Y) over every change; **saved views** by name (stored on the server in
  `visualizer/views/library/fluidpage_views.json`); **precache** loads every frame of the shown fields, with the
  cache size in MB.
- **Time, export:** slider, play (with loop off, play at the last frame starts again from the first), ←/→; hover gives r, θ and both values; PNG, or an MP4 of the run
  (`visualizer/movies/`). The view is kept in the URL.

**Data** (`gr/export_fluid.py` → `visualizer/data/fluid_d<d>/`): `evolution_movie.derived_fields` at d (the
coarse fluid file), every 20th dump (the movie's frames), float32 [θ, r] per field and dump, NaN where the
fluid is invalid (all but |J|), plus ψ; a manifest with the grid, times and each field's default limits.
About 0.25 MB per field and frame at d = 8, four times that for each halving of d. The page's "d" menu lists
every d it finds and keeps the time when switching.

```
cd a-visualizer/gr
$RT_PROJECT/.venv/bin/python export_fluid.py --ds 8      # resumable; --stride, --force
```

## The data (`gr/export_rt.py` → `visualizer/data/`)

**Source.** The exporter only reads the production-tag stores (512², any d) in `$RT_PROJECT/fluid_out/$RT_RUN/`
`raytrace*/` and in the flux-normalized relabeled runs' folders (`<RUN>_norm24Jy_Rh<R>/raytrace/` and, at d = 8,
`<RUN>_d8n24_Rh<R>_i<inc>/raytrace/`; reading `relabeled24`, menu "relabeled (ions), 2.4 Jy"). For each (reading,
inclination, R_high, d) it keeps the store with the most frames.

**What it writes.** One dataset per (reading, inclination, R_high, d), e.g. `relabeled_i60_Rh20` and `pair_i60` (d = 4), and
`relabeled_i60_Rh20_d8` for another d.
Per frequency:
- `Tb_<f>` and `Tbblur_<f>`: K, float16, one file per frame;
- `F_<f>`: Jy;
- `Tbmean_<f>` and `Tbmeanblur_<f>`: the time-averaged images.

**Constants:**
- T_b = c²I/(2kν²);
- F = (r_g/D)² w_pix² ΣI, with D = 8.178 kpc for the stores traced at M = 4.15×10⁶ M_⊙ and 8.127 kpc for those at
  EHT Sgr A* Paper V's 4.14×10⁶ M_⊙; the camera records only M, so `D_BY_MASS` pairs them (manifest
  `rt.d_kpc`);
- images stored as `I.T`, with the origin at lower left.

**Size.** About 1 MB per frame and frequency (T_b and its blur at 512², float16).

**Scattering kernels** (`gr/scatter_kernel.py`, run with a Python that has ehtim, e.g. `$RT_PROJECT/.venv-ehtim`): one FFT
multiplier per (frequency, pixel size) of the exported datasets, `data/rt_scatter/<f>_n<npix>_p<psize>.bin`
(float32, [ky][kx] in fftfreq order) and `data/rt_scatter/index.json`. Each is checked against ehtim's own
`Ensemble_Average_Blur` on a test image (agreement ~1e-15 of the peak, after undoing the one-pixel shift ehtim's
convolution makes on an even grid). Re-run it when the exporter adds a camera or frequency:

```
cd a-visualizer/gr
$RT_PROJECT/.venv-ehtim/bin/python scatter_kernel.py
```

**Updating: automatic.** `gr/auto_update.sh` is meant for cron, e.g. every 30 min: `export_rt.py` (new or changed stores only; seconds when nothing is new) and then
`scatter_kernel.py`, one run at a time (flock on `gr/.auto_update.lock`), nice'd, on one thread; log
`gr/auto_update.log`. It reads `RT_PROJECT` from the environment or `gr/local.env` (see "Paths").
Stores still being written (`*.part`) are not read. By hand:

```
cd a-visualizer/gr
$RT_PROJECT/.venv/bin/python export_rt.py          # resumable; --list, --only REGEX, --force
```

Run it as one process: parallel runs race on `data/index.json`. Since cron runs it too, run it by hand through the
same lock, `flock gr/.auto_update.lock <command>`, or simply `bash gr/auto_update.sh`. The exporter takes each
store's shared lock (`$RT_PROJECT/.q6s/locks/`, the lock the tracer holds while it appends), so it
never opens a store being traced. The RT page reads the kernel list when it loads: reload it after new kernels.

## What was changed in the original code

| file | change |
|---|---|
| `viewer/js/render.js` | the `afmhot` colormap; `cividis` and `cubehelix` (the fluid page) |
| `viewer/js/panel2d.js` | `axesFor`: a manifest's `geometry.image` gives a new 2D panel's default x and y |
| `viewer/js/model.js` | the time axis unit comes from the manifest's `time_units` (`r_g/c`) |
| `FORMAT.md` | §6: these optional fields |
| new | `viewer/rt.html`, `viewer/js/rt.js`, `gr/export_rt.py`; `viewer/fluid.html`, `viewer/js/fluid.js`, `gr/export_fluid.py` |

The data manager (`claude_work/datamgr`) and the recorder are unchanged. They read Aperture4 runs through a
library that isn't included, so they don't apply to the GR data, which the exporter writes directly.

## How the files arrived

The 148 files arrived flattened into `Research/` on 2026-11-05, with each file's content under another file's
name. For example, `README.md` held `catalog.py`, and `keybindings.json` was a KaTeX font.

The received copies were deleted on 2026-11-05 (the originals are kept elsewhere). The tree was rebuilt from each file's own header (`// app.js …`,
`"""store.py …`), its imports, and the font name inside each WOFF2. The mapping is in
`gr/rebuild_tree.py`.

Not restored:
- the example dataset's binaries, regenerated with `make_example_data.py`;
- two duplicate fonts;
- `vscode/tasks.json` and `keybindings.json`, which were not among the contents.
