# Aperture visualizer: handoff

Written for you **and for the AI assistant that will help you adapt it**. It explains what this is, how the
pieces fit, why it is built the way it is, and what you have to change for your own simulations.

Built by Nicholas Rackers (WashU) with an AI assistant, October 2026, for Aperture4 PIC runs of magnetar
magnetospheres (2D axisymmetric, log-spherical grid). This copy is the state of **v8.10 (2026-10-16)**. It is a
copy of a working setup on a storage server, not a packaged product: expect to adjust paths (see
[Setup](#setup-the-path-issues-for-your-ai-to-sort-out)).

## What it is

An interactive viewer for simulation output, running in the browser:
- **2D colour maps** of fields over (θ, r); they can be drawn as the real shape in the meridional plane.
- **1D line plots** of profiles and time series.
- Played as a movie over the simulation's outputs.
- Plots can be **linked** into figures (rows = datasets, columns = quantities) and compared across runs.
- A **data manager** computes derived quantities once and caches them, so the viewer only ever reads.

## What is in this zip

```
apt-visualizer/
  HANDOFF.md                  this file
  visualizer/
    viewer/                   the browser app (plain HTML/CSS/JS ES modules, no build step)
      index.html, style.css   the viewer page
      datamgr.html            the data manager page (what is stored, compute more)
      js/*.js                 one module per concern (list below)
      vendor/katex, mathlive  vendored libraries (LaTeX rendering; the equation editor), so no internet is needed
    serve.py                  small Python server: serves viewer + data, saves desktops, runs data-manager jobs
    FORMAT.md                 THE data contract between whatever writes data and the viewer (read this first)
    README.md                 user guide + one note per version (the full history of what changed and why)
    make_example_data.py      writes a small made-up dataset so the viewer shows something right away
    data/                     that example dataset (example-1); real data goes here too
    recorder/, record.yml     the first, older way data was written (still works; the data manager replaced it)
    vscode/                   example VS Code tasks (start serve.py on the server, forward the port)
  claude_work/datamgr/        the data manager (Python, numpy): compute + cache quantities into visualizer/data
    methods/*.py              one file per quantity: these are Aperture4 physics (examples for you; replace them)
    README.md                 how to write, check, save and cache a method
```

The folder name `claude_work/` is only where the data manager was built (an AI workspace on the server). It
was meant to move into the group's plotting library. `serve.py` looks for it there, which is why this layout
mirrors the original: `<home>/visualizer/` and `<home>/claude_work/datamgr/` side by side.

## Quick start

```bash
cd apt-visualizer/visualizer
python make_example_data.py        # (already done in this zip) writes data/example-1
python serve.py                    # default port 8765; `python serve.py 8777` for another
```

Open `http://localhost:8765/viewer/`. The data manager page is `http://localhost:8765/viewer/datamgr.html#token=…`;
`serve.py` prints the full link, because the page can start computations and needs the token. Then:
- **+ 2D panel:** quantity "wave", tick "meridional plane".
- **+ 1D panel:** tick "energy" and "example-1".

The built-in "example desktop" refers to Aperture4 quantities, so it shows warnings with the example data.
Python needs numpy. The data manager also imports the reader for Aperture4 output (see below).

## How it fits together

```
simulation output (Aperture4: fld.*.h5 + config.toml per run)
   │  read by the data manager (Python): datamgr/runs.py opens a run with the plotting library's DataSph
   ▼
methods (one Python function per quantity, in datamgr/methods/)  ──  cache: compute only what is missing
   ▼
visualizer/data/<run>/manifest.json + binary arrays   ← the format in FORMAT.md (apt-vis/1)
   ▼
serve.py (HTTP: files + small APIs: save desktops/templates, data-manager status/jobs)
   ▼
browser: viewer/js  (reads the manifest, fetches only the frames/columns a panel shows, draws on canvas)
```

**The viewer never computes physics** beyond point-by-point expressions and fits of what it draws. It doesn't
know Aperture4 exists: it knows dims, coordinates and arrays. Everything simulation-specific is on the Python
side, apart from a few defaults listed below.

### Viewer modules (`viewer/js/`)

| module | role |
|---|---|
| app.js | the desktop: board / focus layout, panels and figures, drag & dock, saving, menus, undo |
| model.js | the state: panels, link groups (shared settings), variables, axis catalogue, tools |
| data.js | reads the store (manifest, binaries, float16 decoding), evaluates expressions |
| panel2d.js / panel1d.js | drawing and mouse interaction of map panels / line panels |
| render.js | pure drawing: colour maps, norms, ticks, axes, legends, contours |
| settings.js | the settings box of a panel (one line per axis, sharing tags) |
| lines.js | the "+ line" form and the line editor (data lines, analytic-function lines) |
| vars.js | the sidebar: dataset / number / config / measured / fit variables |
| measure.js, fit.js | measured variables, means and fits, fit variables (one value per dataset) |
| latex.js, mathtext.js | formulas → LaTeX (KaTeX), the equation editor's reader; LaTeX subset on canvas |
| views.js | saved desktops / templates / library on the server (views/ via serve.py) |
| datamgr.js | the data manager page |
| ui.js, newpanel.js | small DOM helpers, hover help; the new-panel form |

## Why it is set up like this

These were deliberate choices, made while using it for research. Each feature's code comment says which
request it came from (with a date), and `visualizer/README.md` has a note per version.

**A file format between producing data and viewing it.** Writing (Python) and reading (browser) only share
`FORMAT.md`:
- Anything that writes the format can be viewed: other codes, other machines, a notebook one-off.
- The viewer stays free of physics.
- Each quantity is an N-dimensional array with named dims and coordinates (time, θ, r, a field-line label …),
  so the viewer can put any dim on x, y, series, frame or a pick without knowing what it means.

**Compute once, read many times.** Derived quantities (field-line integrals, twist angles, energies) are
expensive. They are computed once by a saved method and cached in the store:
- The viewer and notebooks then read them instantly.
- "Reading never computes": a missing quantity says so and links to the data manager, instead of silently
  starting a long job.
- One file per method: methods are reviewable and reusable, and a notebook experiment becomes a stored
  quantity with `dm.save`.
- Caching only computes outputs that are missing, so it works on simulations that are still running.
  Datasets can "follow" a running simulation.
- Cache jobs take per-dataset file locks. Two jobs writing one dataset at once once corrupted the data, which
  is why the locks are there.

**Data stays where it is; the browser fetches only what is shown.** Runs are large and live on a storage
server:
- `serve.py` runs there, and the browser reaches it through an SSH / VS Code port forward.
- Maps are stored per output as float16 with a per-output scale: small transfers, about 3 significant digits,
  which is enough for colour.
- A zoomed map downloads only the radial band it shows.
- 1D data is one float32 array per quantity, read in one request.
- A frame cache and read-ahead make playback smooth.

**No build step, no framework.** Plain ES modules, KaTeX and MathLive vendored:
- It runs on a cluster without internet and without installing anything.
- Edit a file, reload the page.
- The only server is a small Python file.

**Variables everywhere.** Every number box takes a number or a variable name:
- A **dataset variable** switches every plot that follows it to another run at once: compare runs by changing
  one menu.
- A **list** variable (3, 5, 8) draws one curve per value, with consistent colours across plots.
- **Config variables** read numbers from a run's config.
- **Measured variables** read a number off a line every frame (max, x at max, a mean).
- **Fit variables** keep a fit's parameter, one value per dataset: in a plot they give that plot's dataset's
  value.

The point: set things up once, then explore by changing a value, not by rebuilding plots.

**Linked plots and figures.** Comparing runs and quantities side by side is the main use:
- Plots can be linked: settings are shared or kept own, per setting family.
- Docked plots form a figure. Inside a figure, sharing can go per column or per row: rows = datasets,
  columns = quantities.
- Shared axes drop repeated labels, so figures are compact enough to export as PNG or a movie.

**A grid board, and focus mode as a different display of the same desktop.**
- Panels sit on columns; the width snaps to columns only when close.
- Focus mode shows one block large and the rest as thumbnails. Every grid interaction still works there:
  drag, dock, resize.

**Desktops are saved on the server.** Desktops (`views/desktops/`) and templates are saved there; analytic
functions live in a shared library (`views/library/analytics.json`):
- The working layout is also kept in the browser (localStorage), with undo.
- Switching desktops saves the one you leave.
- Each release was frozen as a copy (`versions/vX`, not included here), so a bad change could be undone at once.

**Analytic functions.** Formulas with {parameters}, shared by every desktop, shown as typeset equations and
editable as equations. Each parameter is filled by a number or variable, a stored quantity or a config number,
and each can come from its own dataset. Use: overlay a model on data, e.g. the expected twist against the
measured one.

**UI choices.**
- The settings box is one click away (⚙ on every panel), one line per axis.
- A tag on each settings row says whether it is shared with ALL / COL / ROW / OWN.
- Help lives in short hover boxes, not paragraphs.
- Clicking any text on a plot edits it, including its size.

## What is generic and what is Aperture4-specific

| generic (keep) | Aperture4-specific (replace or adjust) |
|---|---|
| the whole viewer, the data format, serve.py | `datamgr/methods/*.py`: the quantities (twist, field-line currents, Ψ, E∥/B …) |
| the data manager core: registry, check, save, cache, store, status, locks | how a run is opened: `datamgr/runs.py` → `datalib_logsph.DataSph` (the Aperture4 plotting library's reader, **not included**) |
| variables, links, figures, fits, analytic functions | `datamgr/axes.py`: the axis catalogue (`r_max` field-line labels, `theta_foot`, `s_norm`, `r_out`) |
| | `viewer/js/model.js`: `axisInfo()` labels time as "t [R_*/c]" (lines ~324, ~382); `AXIS_ORDER` (~331) lists the Aperture4 axis names in menu order |
| | `viewer/js/model.js` `defaultDesktop()` (~484): the example desktop and a default `rmax` variable (~492) |
| | the manifest's `geometry.spherical` (θ, r → meridional plane) and log-r grids: true for any 2D spherical run, check yours |
| | some methods import `lib.ai_functions` from the original AI workspace (**not included**) |
| | `visualizer/recorder/` (older writer): Aperture4 field names and recipes |

## Setup: the path issues (for your AI to sort out)

The code was used in one place, so some paths are written into it. They are listed here, not fixed, because
the right fix depends on your setup. An assistant can sort them out.

**Where the data manager is found**
- `serve.py` (`dm_parent()`, ~line 90) looks for the `datamgr` package in `<parent of visualizer>/Aperture_plotting/`
  and then `<parent>/claude_work/`. The zip's layout matches the second. If you move it, adjust that function.
- `serve.py` passes `DATAMGR_STORE` (= `visualizer/data`) and `DATAMGR_JOBS` to the jobs it starts.

**`claude_work/datamgr/config.py`**
- `PERSONAL = "/data/personal/Nicholas_Rackers"` is the original home. It is used for the default store path
  and to put the plotting library and `claude_work` on `sys.path`.
- `DATA_ROOT` is the folder of simulation runs (env `DATAMGR_DATA_ROOT`; it defaults to a path on the original
  cluster).
- The store, jobs folder, methods folder and data root can also be set with environment variables
  (`DATAMGR_STORE`, `DATAMGR_JOBS`, `DATAMGR_METHODS`, `DATAMGR_DATA_ROOT`). `PERSONAL` itself can't.

**Reading your runs**
- `datamgr/runs.py` `open_run()` imports `datalib_logsph.DataSph`, the Aperture4 reader from the group's
  plotting library. For GR data you need your own reader here: an object the methods can ask for fields,
  coordinates, config and outputs.
- `catalog.py` (~line 244) lists raw fields from `fld.*.h5` with h5py.
- Methods use DataSph's attributes (`data.B1`, `data._conf`, …).

**Hard-coded paths in methods and the recorder**
- `methods/twist_energy.py` writes a cache to `/data/personal/Nicholas_Rackers/claude_work/scratch/_shared/energy_cache`.
- `recorder/quantities.py` (~27–28) points at `claude_work` and `Aperture_plotting` on the original server.

**Text that only describes the original setup** (instructions, not code that runs)
- `serve.py` header, `recorder/record.py` and `recorder/vis.py` headers.
- `viewer/js/datamgr.js` (~525, the "how to use in a notebook" text).
- `viewer/index.html` ~79: the offline message names the original storage server.
- `visualizer/README.md` (start-up instructions), `FORMAT.md` (server home), `vscode/tasks.json`.

**Running it**
- The original ran `serve.py` on the storage server inside a Python venv (`.venv` in the home folder), from a
  VS Code Remote-SSH terminal. VS Code forwarded port 8765, so the laptop's browser opened
  `http://localhost:8765/viewer/`.
- `vscode/tasks.json` is a "start the server" task for that setup.
- Locally (data on your own machine) just run `python serve.py`.

**Not included**
- The original data and its desktops (`views/`).
- The frozen versions.
- The plotting library (DataSph).
- The AI workspace helpers (`lib.ai_functions`).

## Adapting it to GR (or any other) data

1. **Get your data into the format.** The fastest proof is a small converter in the spirit of
   `make_example_data.py` that writes one of your runs into `visualizer/data/` (a manifest plus arrays). Once
   that shows up, the viewer side is done.
2. **Then use the data manager properly:**
   - Write a reader for your outputs in place of `runs.open_run()`.
   - Declare your coordinates and axes in `axes.py`, e.g. your radius and θ, field-line or other labels.
   - Write one method per quantity, following `datamgr/README.md`.
   - Cache with `python -m datamgr cache <method> --runs …` or from the data manager page.
3. **Check the few viewer defaults** in the table above: the time unit label, the axis order, the example
   desktop. If your maps are not (θ, r) on a sphere, leave out `geometry.spherical` and they draw as plain x–y.
4. **Units and words:** a quantity's `kind` (its y-axis group: quantities that can share a y axis),
   `section` (where menus list it), `label` and `units` all come from the method / manifest. The viewer has
   no hard-coded physics names apart from the defaults above.

## Working on it with an AI

The original was built in many small rounds: a request, a change, tested in a browser, then a version bump.
Habits worth keeping:
- **Comments cite the request.** Each feature's comment quotes or paraphrases the request with a date, so the
  next reader knows why it exists. Keep doing that.
- **One version per change.** Bump the version in `viewer/index.html` (title and header) and add a note in
  `visualizer/README.md`. A frozen copy of `viewer/` per release makes going back easy.
- **Every number takes a variable** (`numRef` in vars.js, resolved when drawing). New number options should
  too.
- **The format is the contract.** Change `FORMAT.md` first, then the writer and the reader.
- **Check before trusting.** The data manager's `check` shows a method on a few outputs (a plot, the numbers,
  the cost) before caching a whole run.
- **Use version control.** The original lived in a git-ignored folder with frozen copies. Put yours in git from
  the start.

## Where to read more

- `visualizer/FORMAT.md`: the data format (short; read it first).
- `claude_work/datamgr/README.md`: methods, caching, the data manager page.
- `visualizer/README.md`: user guide and the version-by-version history with the reasons.
- The code comments: each feature's comment names the request it came from.
