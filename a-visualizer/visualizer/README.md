# Aperture4 visualizer (v8.10, 2026-10-16)

A general interactive plotter for simulation output. The recorder stores the frame data (quantities
as arrays with named dims), and the browser viewer slices, colours and animates it live.
- Data contract: `FORMAT.md`.
- Requirements and design: wiki pages `aperture4/visualizer` and `aperture4/visualizer-concepts`.

## Open the viewer (one command, nothing copied off the server)

In a VS Code terminal connected to the storage server (Remote-SSH):

    cd /data/personal/Nicholas_Rackers/visualizer && /data/personal/Nicholas_Rackers/.venv/bin/python serve.py

VS Code forwards the port. Open **http://localhost:8765/viewer/** in your browser and stop the server
with Ctrl+C.
- `serve.py` replaces `python -m http.server`. It serves the same files, and it is what lets the
  viewer's save buttons write into `views/`. It writes nowhere else, and listens on 127.0.0.1 only.
- If 8765 is taken, use `serve.py 8770` (any free port).
- **After an update, restart serve.py** (Ctrl+C, run it again; or "Tasks: Restart Running Task"). The
  viewer only downloads zoomed bands (v5.1) when the running serve.py offers them; an old one still
  works, with whole frames.
- Old versions: http://localhost:8765/versions/v4.3/viewer/?data=/data/ (also v1 … v4.2)
- **Blank page?**
  - After a computer restart, reload the VS Code window (Ctrl+Shift+P → "Developer: Reload Window") so
    its connection and port forward to the storage server come back.
  - If the viewer itself fails it shows a red box. `http://localhost:8765/viewer/?fresh=1` starts from the
    example layout and keeps the old one as a backup.

### Start it automatically in VS Code (optional)

1. Once, in a terminal on the storage server:
   `cp /data/personal/Nicholas_Rackers/visualizer/vscode/tasks.json /data/personal/Nicholas_Rackers/.vscode/tasks.json`.
   This adds a task "visualizer" that starts `serve.py` whenever the workspace opens. If the viewer is
   already running, a second start just prints a note and exits.
2. Allow automatic tasks once: Ctrl+Shift+P → "Tasks: Manage Automatic Tasks" → allow.
3. Optional shortcut: Ctrl+Shift+P → "Preferences: Open Keyboard Shortcuts (JSON)", then paste the
   entry from `vscode/keybindings.json`. **Ctrl+Alt+V** then opens the viewer in VS Code's built-in
   browser, starting the server if needed.
   - Without the shortcut: Ctrl+Shift+P → "Simple Browser: Show" → `http://localhost:8765/viewer/`.

## Record data

    cd /data/personal/Nicholas_Rackers/visualizer && /data/personal/Nicholas_Rackers/.venv/bin/python recorder/record.py

- What gets recorded is set in `record.yml`: runs, raw dump fields, recipes, default expressions.
- Only steps that aren't stored yet are computed, so re-running on a running simulation appends its
  new outputs. In the viewer, press "⟳ refresh data" or tick auto-refresh.
- Options:
  - `--list-fields baseline-19` lists the datasets in a run's dumps;
  - `--list-recipes` lists the recipes;
  - `--runs …` and `--quantities …` override `record.yml`;
  - `--steps 0:201:2` records a subset.
- **New computed quantity:** add a `@per_step` recipe (a function of `data`, like a `fld_val`) or a
  `@series` recipe to `recorder/quantities.py`, then list it in `record.yml`.
- **From a notebook:**
  `import sys; sys.path.insert(0, '/data/personal/Nicholas_Rackers/visualizer/recorder'); import vis`
  then `vis.record(baseline19, "name", fld_val=lambda d: ...)`.

**Store what you view often** (2026-10-05): an expression downloads all its inputs for every frame
(B_φ/B from B1 + B2 + B3 = 3 files), a stored quantity one. B_φ/B is therefore also recorded
(`Bphi_over_B`, 43–56 s per run, 101 MB); a stored quantity wins over an expression of the same name.

**Model datasets (not simulations; 2026-10-06).** `data/<run>_carlqvist-planar/` and
`data/<run>_carlqvist-rescaled/` (baseline-19, no-pair-1) are Carlqvist double-layer models shaped exactly like
their run's along-the-line quantities: `phi_along`, `epar_along`, `jpar_over_B_along`, `B_along`, same lines,
s/s_max grid, frames and code units, so "⧉ dataset" and the dataset chips swap a run for its model. Each frame
and line carries the run's measured line voltage (its `phi_along` at s/s_max = 1). Written by
`wiki/projects/plasma-double-layer/carlqvist_fieldline.py runlike <run_dir> <out_root>` (wiki repo) through
`recorder/store.py`; the recorder never touches them (not in `record.yml`), so to rebuild or add a run, rerun
that script on the run's folder and upload. `data/double_layer/` is the first, superseded version (normalised,
Γ dimension, no time axis). Physics: wiki page `projects/plasma-double-layer/synthesis`.

Cost, measured on baseline-19 (2026-10-01): B1 + B2 + B3 + Ψ for 201 outputs took 66 s and uses
403 MB. Maps are stored as scaled float16, 0.5 MB per map per step, with relative error ≤ 5e-4.

## Using the viewer

- **Variables** (v5; left sidebar, ‹ hides it). Named values that plots point at. Links share how plots
  *look*; variables share *which data* they show, across any panels.
  - **Datasets** (A = baseline-19 …): every dataset menu (panel header, line editor, "+ line") lists
    the variables first. Change a variable in the sidebar and every plot using it switches.
    "+ dataset variable" can take over every plot that now shows a run (the quick way to switch an
    existing desktop). A menu's "＋ new variable for this…" makes one for just that place.
  - **Numbers** (rmax = 3 …): type the name instead of a number in a number field: a line's r_max (or
    θ_foot …), a fixed time, a line tool's position, contour levels ("2, 4, rmax"). For 2D slices and
    fixed times use the "= name" menu next to the slider. − / + step it by 1.
  - **Measured** (read off a 1D line at every frame): max, min, x at max, x at min, or the value at an
    x (empty = the slider's time). Make one with "measure → variable" in a line's legend editor, or
    "+ measured variable". Example: a vertical line tool at "m1" = x at max of a twist curve.
  - Hover a variable to outline the plots that use it; click its name to rename it (everything
    follows); × deletes it (what used it keeps the current value).
  - Saved with the desktop and in undo; a panel setup carries the dataset/number variables it uses.
- **Copy with another dataset** (v5): **⧉ dataset** in a figure's header, in a settings box, or in the
  🔗 pop-up.
  - Pick the copy's dataset (e.g. baseline-19 → no-pair-1). By default the copies become **new rows of
    the same figure** (rows = datasets, columns = quantities), so colour map, zoom and colour limits stay
    shared; or a separate figure / independent panel, placed right below.
  - With "use dataset variables" the original follows one variable and the copy another, so a whole
    row's dataset can be swapped later in one click.
- **1D datasets in one click** (v5): the 1D header shows one chip per dataset of its lines. Click a chip
  to swap all those lines to another dataset (or a variable) or remove them. **+ dataset** copies the
  lines for another dataset: one new colour with the same line styles (e.g. measured solid / drive
  dashed), or the same colours with a new line style.

- **Desktop.** The page is a desktop of panels.
  - **💾 save** saves it; **desktops…** opens, saves-as or deletes saved desktops; **panel setups…**
    inserts saved panels.
  - Names are asked in an in-page box, and a failed save says why.
  - A desktop *references* its panel setups, so editing a setup changes it everywhere it is used.
- **Panels float freely** (v4).
  - Drag the ⠿ grip anywhere; the drop snaps to a 10 px grid.
  - **Pushing aside** (v4.3): drag with the pointer over another panel, and the nearest edge of that
    panel decides where yours goes.
    - Left or right edge: yours goes beside it, and that panel and the rest of its row cascade along.
    - Top or bottom edge: yours goes above or below it, and the column below cascades down.
    - While you drag, the others slide to where they will end up and a dashed outline shows where yours
      lands. **Esc** cancels.
  - **Empty space:** with the pointer over empty space, your panel goes to the nearest free spot and
    nothing else moves.
  - **No blank space** (v4.2). After every move, removal or resize, every panel slides up and then
    left until it meets another, with 12 px spacing. Dragging sets the arrangement (which panel is
    beside or below which); the spacing takes care of itself.
  - Drag the bottom-right corner to resize. **🔒** (or a double-click on the corner) locks exactly the
    current shape.
- **Figures = linked panels docked together** (like `apt_fig` subplots).
  - While you drag a panel, round **dock tabs** (◀ ▶ ▲ ▼) appear on the edges of panels of the same
    type. Drop on one to dock there.
  - Both panels end up in one tight figure and are linked:
    - 2D: dataset + datatype stay each panel's own;
    - 1D: lines + y axis stay own, while the x axis and zoom are shared.
  - Docking left/right adds a column; top/bottom adds a row.
  - The figure header's ⠿ moves the whole figure; its corner resizes all plots together.
    **PNG** saves the whole figure.
  - Drag a plot out of a figure to make it a loose panel (still linked). A figure left with one plot
    becomes a normal panel again.
  - **🔗⧉** (in the settings box) makes a linked copy docked to the right.
  - **Shared axes** (default; v4.1).
    - A plot drops its y labels when its left neighbour has the same y axis (same axis quantity,
      scale and zoom), and its x labels when the plot below has the same x axis.
    - All plot areas keep the same size, so rows and columns line up.
    - Toggles are in the settings box → **Sharing (figure)**.
  - **Spacing:** one value for the whole figure. Drag the thin gap between two plots (↔ / ↕ cursor),
    or set it in **Sharing (figure)**.
  - **Colour bars** go on top when plots sit side by side (Colour → colour bar: auto / right / top).
    A docked panel with a different datatype keeps its own colour scale.
- **Settings** (⚙) open in a floating box joined to its panel by a line, so they never move other
  panels.
  - Drag the box by its title bar; Esc or × closes it.
  - The box also holds 💾 save setup, PNG, ⧉ copy, 🔗⧉ linked copy and 🗑 remove.
  - In a linked panel each row shows 🔗 (shared, tinted) or "own"; click it to switch.
- **Desktop zoom** (footer: − 100% + fit) scales everything on the desktop. It is kept per browser, so
  set it once per screen. "fit" fills the window width; clicking the percentage goes back to 100%.
- **2D panel** (colour map):
  - x/y axes come from the quantity's dims. A (θ, r) pair can be drawn in the meridional plane,
    optionally mirrored. Dims that aren't on an axis get a slider, and time follows the global slider
    (or is fixed);
  - colour: cmap, linear / log / symlog, limits (auto this frame / visible area / whole run, or
    manual), symmetric ±, |value|.
- **1D panel** (lines; v3.1).
  - **Axes:** click the x-axis label to choose the x axis (time, r_max, θ_foot, r, …) and edit its text
    in the same place. Click the y-axis label to choose the y axis, which is a *kind* of value
    (twist angle, current, energy, B_φ, …).
  - **"+ line"** (header) picks a dataset and a datatype that has both axes, plus the value of every
    other dim (e.g. r_max = 3). Give the value in any of its coordinates (r_max or θ_foot); several
    comma-separated values make several lines.
  - **Click a legend entry** to change that line's dataset, datatype, values, colour, style, label,
    shown/hidden, or to duplicate or remove it. Changes apply live.
- **Datatypes** (readable names, grouped by section):
  - *maps*: B_φ/B, E∥/B, number density, Ψ;
  - *along field lines*: twist angle (measured), twist angle (drive), current;
  - *along the surface*: B_φ on surface;
  - *volume integrals*: twist energy (r_out = 2…20 or the whole grid);
  - *raw fields*: B_r, B_θ, B_φ.
- **Settings sections** collapse by clicking their title; open/closed is remembered.
- **Tools** (⚙ → Tools):
  - "now" line (default on time axes);
  - vertical / horizontal line, at a value or following time (with an offset);
  - contour, whose "field lines" preset draws Ψ contours through each listed r_max footpoint.
- **Text and legend** apply **live** while you edit; there is no "set" button.
  - Click a title, axis label, colour-bar label or legend entry to edit it.
  - A legend entry also sets colour (presets, colours in use, or the full picker), style and width.
  - For a series curve it can remove that value or add more.
  - "↺ automatic" restores the default.
- **Undo / redo.** Ctrl+Z, and Ctrl+Shift+Z or Ctrl+Y (↶ ↷ in the header).
- **Log colour scales:** values ≤ 0 (e.g. zero density where the plasma hasn't arrived) get the lowest
  colour. Only cells with no data (inside the star, outside the grid) are grey.
- **v8.10 (2026-10-16): fit variables — a number of a fit, one value per dataset.** A fit tool's **→ variable** (or
  sidebar → fits → + fit variable) keeps one of its numbers: k, τ = −1/k or A of an exponential, p or A of a power law,
  a coefficient of a polynomial, or R². The viewer runs the same fit (the line's quantity and picks, its averaging,
  |value| and scale, the fit's model and x range) on every dataset that has the quantity; the sidebar card lists the
  values per dataset. It follows later changes of the fit (and keeps its last recipe if the plot is removed).
  - In a plot its name (a number box, a tool position, a y range…) and `{name}` in a text are the value for that plot's
    dataset. Where no plot says which (the sidebar), the card's "default" dataset is used.
  - In an analytic function, a parameter bound to it gets a dataset menu (like quantities and config numbers).
  - The exponential fit's formula label can show k (`e^(kt)`) or the decay time τ (`e^(−t/τ)`).
- **v8.9.9 (2026-10-15): switching desktops saves the one you leave.** Opening another desktop, a new empty one, the
  example or "restore previous desktop" first writes a named desktop back to views/desktops if it changed since it was
  opened or saved ("saved … before switching"); one only looked at isn't rewritten (the automatic things its first
  draws fill in don't count). An unnamed desktop with panels asks for a name (cancel = switch without saving; it stays
  under "restore previous desktop"). If the save fails it asks before switching.
- **v8.9.8 (2026-10-15): smooth left / right resizing.** A plot's canvas filled its box (CSS width 100 %), so while
  the box changed width the old picture was stretched or squeezed until the redraw came (2D maps by 25–33 % during a
  drag): that was the jitter. Up / down never did it, because the height is set by the redraw. Now a canvas is shown
  at the size it was drawn (cut at the box edge until redrawn), a new width asks for a redraw at once (not only through
  the browser's resize notice), and the snap to whole columns is 8 px (was 14).
- **v8.9.7 (2026-10-15): figure cells fill the figure.** Plots in a figure keep equal plot areas, so a cell that shares
  its neighbour's y axis or has its colour bar on top is narrower; the cell width was chosen as if nothing were saved,
  so that space stayed blank at the right of the frame (with three maps side by side about a third of it, and the maps
  — which keep their aspect — got short too). The cell width is now chosen so the widest row fills the frame.
- **v8.9.6 (2026-10-15): text sizes per plot, where you click the text.** Every box a click on a plot's text opens has
  an **Aa** size (px; a number or a variable; empty = the desktop's size from 🎨 style): the title; an axis's numbers
  (numbers + axis-label sizes); ✎ axis label (x and y labels together); the colour bar (its numbers + label); a legend
  entry's line box (legend text). The settings box has them all on one "text" line (Layout) and the legend line. Stored
  as `fonts` in the axis labels & legend family (shared like the labels); margins grow with the text.
- **v8.9.5 (2026-10-15): drag per axis (1D).** The x and y lines (settings box, and the box a click on an axis's
  numbers opens) have a drag switch: ⇆ = a drag inside the plot moves x (on by default, as before), ⇅ = it moves y (off
  by default; makes the y range manual; not with ±). Both on = the plot drags like a map. They share like the rest of
  pan & zoom (the row's tag).
- **v8.9.4 (2026-10-15): the corner's width is smooth.** Left / right used to jump a whole board column (≈ 310 px, ×
  the scale in focus mode); now the width follows the pointer and snaps to whole columns only within 14 px of one. A
  block's left edge stays on a column and it takes the columns it reaches (a part-column width leaves a gap at its
  right). In focus mode the block grows on both sides, so the corner stays under the pointer.
- **v8.9.3 (2026-10-15): fixes.** A double-click on a 1D plot (its legend: back to the corner; the plot: whole view)
  threw an error every time (a name clash in panel1d.js) — fixed. Dark mode: a switched-on toggle (|y|, log, ±, ✎ …)
  had dark-blue text on the dark-blue "on" colour and looked empty — now light text; dock tabs and the drag label get
  dark colours too. An error after the viewer has started now says so ("your layout is saved"; reload or close and keep
  working) instead of the start-up screen that offered a fresh layout.
- **v8.9.2 (2026-10-15): focus mode works like the grid; legends without a box.**
  - Focus is only another way of showing the desktop: the same moves work there. ⠿ on the focused panel / figure /
    figure cell drags as on the grid: onto a dock tab ◀ ▶ ▲ ▼ of a focused plot = link (rearranges a figure), into the
    strip = it goes there in the desktop's order (a cell dragged out of its figure becomes a plot of its own, still
    linked; the focus stays with the plots left). A thumbnail dragged in the strip moves there; onto a dock tab it
    links (v8.9). A press on a thumbnail without a move still focuses it.
  - The corner does what it does on the grid (columns left / right, shape up / down); the focused block keeps the size
    it got when focused, and is shown smaller only when it would leave the screen (never bigger). The gaps of a
    focused figure drag in grid pixels too. A new / copied panel is focused.
  - **Legends:** no box any more; a soft halo of the page colour sits behind the letters only, so the curves stay
    visible around the words.
- **v8.9.1 (2026-10-15): the focused panel's corner resizes it like a window** (replaced by v8.9.2: the corner works as
  on the grid).
- **v8.9 (2026-10-15): equations edited in place; focus mode keeps its size; drag to link in focus; layout backup.**
  - The function / expression box shows the formula as an **equation you edit in place** (MathLive, vendored in
    `viewer/vendor/mathlive`, loaded the first time a box opens). Type `/` for a fraction, `^` for a power, `sqrt`;
    "insert a name…" puts in a quantity, config number or coordinate. What the equation says is read back into the
    formula text; "⌨ text" switches to the text (remembered). An equation it can't read is shown and not saved.
  - **Focus mode:** the focused panel is sized to fill the screen once, when it is focused; changing its aspect ratio
    after that keeps the size (no refit). Its header, hover buttons and status line stay at their normal size (one line)
    when it is scaled up.
  - **Focus mode: drag a thumbnail onto the focused plot** — dock tabs ◀ ▶ ▲ ▼ appear on it, as on the grid, and the
    drop links the two into a figure (same type only: 1D with 1D, 2D with 2D). A press without a move still focuses.
  - Analytic lines have no line-level dataset any more: each quantity / config parameter picks its own.
  - **Layout backup:** "start with a fresh layout" (error screen) and `?fresh=1` keep the old layout as a backup and
    ask before replacing an earlier one. ☰ → "↺ restore the layout backup" (and the error screen) swap the backup and
    the current layout, so neither is lost. The harmless browser notice "ResizeObserver loop …" no longer opens the
    error screen.
- **v8.8 (2026-10-15): "+ line" data | analytic; a dataset per parameter; legend values.**
  - "+ line" starts with **data | analytic** (data by default; the last choice is remembered). Analytic: pick the
    function and set every {parameter} right there (x axis, number / variable, quantity, config number, slider's time).
  - A quantity or config parameter has **its own dataset** (default: the line's), so one function can take data from
    several runs. New lines start with the panel's dataset (it used to be the last line's).
  - Legend: lines of one function that differ only in typed values say so ("parabola · a = 2"); a parameter's
    description (Functions box) is the hover box of its name in "+ line".
- **v8.7 (2026-10-15): focus mode = the grid, scaled.** Every panel / figure is drawn exactly as on the grid (its grid
  width, fonts, margins) and then scaled: the focused one as large as fits the main area and the screen's height, the
  others down to the strip. Canvases are drawn at their scale, so they stay sharp. The focused panel's corner changes its
  aspect ratio (it is scaled to fit again after).
- **v8.6 (2026-10-15): focus mode fits the screen.** The focused panel or figure gets the width at which its whole height
  fits between the header and the footer (no scrolling; centred); a new window size fits again. Thumbnails are drawn
  without legends.
- **v8.5 (2026-10-15): focus mode; notes and parameters in the equation box.**
  - **Grid | Focus** (header): in Focus one panel or figure is large on the left; every other one is a thumbnail with its
    name in a strip on the right (dimmed; hover = bigger, in place; click = focus it; Tab / Shift+Tab = next / previous).
    A figure's thumbnail is the whole figure shrunk. While playing, thumbnails redraw every 4th frame. Grid brings the
    board back as it was. Kept per browser.
  - **Equation box:** a notes field (functions: in the shared library; expressions: in the desktop), shown in the name's
    hover box too; the parameters ({…}) the formula uses are listed as it is typed, each with how it is filled by default
    (quantity / config / variable / the slider's time / the x axis / a typed number) and a short description of its own.
- **v8.4 (2026-10-15): compact settings, hover help, function lists, sidebar width.**
  - **Settings:** one line per axis — axis · from – to · ± · log (· |y|) · ✎ label · ↺; colour on two lines (map ⇄
    scale ✎ / limits ± |v|); data on one line; aspect and colour-bar place under More → Layout; tools are one summary
    line each (click: an editor with all of their settings); 1D "all lines" (scale + average) and "legend" one line
    each; the Sharing section keeps "rows are datasets", "all shared", shared axes and gaps (the rest: the row tags).
  - **Hover help everywhere:** every tooltip shows at once, styled; help paragraphs are gone — the words are in the hover
    box of the thing they explain (a pop-up's own help: its title, marked ⓘ). Number boxes: the variable menu ▾ shows
    inside the box on hover.
  - **Functions / Expressions tabs:** the names as a list; hover = the equation (typeset); click = a box to change the
    name, formula, label, y-axis group and LaTeX (live preview; save / delete; renaming updates the plots that use it);
    ＋ = a new one; "edit as text" (folded) keeps the old text box.
  - **Sidebar width:** drag its right edge (kept per browser).
- **v8.3 (2026-10-15): sharing tags.** In a linked panel every settings row ends with a tag: **ALL** (shared by every
  linked plot), **COL** / **ROW** (per figure column / row), **OWN** (this plot only), **PART** (partly). Click it: this
  plot shared or its own, and (in a figure) how every plot shares that family of settings — the Sharing table's line.
- **v8.2 (2026-10-15): ⚙ back in the panel header; the Functions tab lists its functions as equations.**
  - **⚙ settings** is one click in every panel header again (and figure cell); ⋯ holds PNG, movie, copies, template,
    remove; the bar over the plot keeps ⟲ and PNG. (v8.1.1 the same day: the ⚙ part alone.)
  - **Functions tab:** under the box, one card per analytic function: its equation typeset with KaTeX (made from the
    formula: fractions, roots, powers, r_max → r_{max}, Bp → B_p, Greek names, line_current → I …), its y-axis group,
    parameters, and where it can be drawn. **✎ LaTeX** writes your own LaTeX for it (live preview; kept in the shared
    library with the functions, so every desktop shows it); "↺ from the formula" goes back. Only the display changes:
    the formula in the box is what is computed. The help text folds away under "how to write one".
  - KaTeX 0.16.11 (MIT) is part of the viewer (`viewer/vendor/katex/`): no internet needed.
- **v8.1 (2026-10-14): the rest of the UI review** (human: "make all the changes").
  - **Templates** (header → templates…; a panel's ⋯ → ☆ save as template…): a panel saved on purpose, its type filled
    in ("1D · twist angle vs t", "2D map · B_φ/B"), a tag, a preview; the picker groups by type and searches. Insert =
    an independent copy, or "keep in sync" (the panel's ⋯ can then reload or update the template).
  - **Desktops hold their panels** (💾 no longer writes panel setup files, so two desktops can't change each other's
    panels; "save current as…" is a real copy). Desktops saved before still open (their setup files are read; save once
    to keep the panels inside). Templates… → **old panel setups** lists those files: insert, make a template, delete.
  - **Panel header** = ⠿ · type · name · data · 🔗 · **⋯** (the menu: settings, PNG, movie, copies, template, remove — the
    same ⋯ is in the settings box). Hover a plot for **⚙ ⟲ PNG** in its corner.
  - **Settings box:** a search box ("limit", "legend", "log" …); Data / Axes / Colour / Lines open on top, the rest
    under **More**. On a narrow window it is a drawer on the right edge; otherwise it is kept on screen.
  - **One look:** linked = tinted rows; bound to a variable = a dashed blue underline; editing outline grey; the group
    colour only on the frame and the 🔗 badge. The group pop-up no longer has its own pan & zoom menu (Sharing table).
  - **Header ☰:** style, auto-refresh. **Footer** wraps on narrow windows; the cache text has a fixed width.
  - **Keys:** Ctrl+0 / Ctrl+= / Ctrl+− = panel size (like Ctrl + wheel).
  - **1D y range:** Shift + wheel sets the y range (as typing it); double-click / ⟲ goes back to automatic.
  - The x-axis menu has a fixed order; the 2D quantity menu follows the data manager's group order; the now-line tool
    only where an axis is time; "not cached" messages link to the data manager on that cell.
  - Config variables reach every config.toml number (after the data manager stored them: `python -m datamgr conf`).
    Dataset menus show the datasets' tags (notes as the tooltip).
  - **Data manager:** tabs Data · Methods · y-axis groups; a cell shows its health (outputs, missing, NaN fraction, size,
    when written, version); a column's ⋯ → **card** (notes, tags, config) and **↻ follow** (compute new outputs of a
    running simulation automatically, every 5 min); Methods: y-axis group per quantity, "→ code" for a renamed label;
    y-axis groups with units. Same words everywhere: dataset, quantity, y-axis group, group. **Restart serve.py** (templates,
    follow, the new data manager calls).
  - Removed: v2/v3 saved-state reading, the subpanel / layer migrations, the unused legend editor, the corner's
    double-click (🔒 and the setting stay), PNG / 🎬 / copy buttons in two places.
- **v8.0 (2026-10-14): board layout, click-to-set, link highlight, sidebar tabs, dark mode, naming** (UI review,
  wiki aperture4/reports/2026-10-14_ui-review; human decisions that day).
  - **Board:** the desktop is a grid of columns. Each panel or figure takes whole columns (drag its corner: the
    width snaps to columns) and stacks under what is above it in its columns, so a narrow panel fits a gap without
    pushing a wide one sideways. Drag a panel by ⠿ into any column; the others make room. **Ctrl + wheel / pinch =
    panel size** (the column width; "panel size − 100% +" in the footer); buttons and text keep their size. Placed
    columns hold for that number of columns; on another screen or panel size the panels flow to the free spots and
    get their places back when you return. Old desktops are converted from their pixel places once.
  - **Wheel zoom on a plot** follows how far the wheel moved (a mouse notch ≈ 25 %, trackpads zoom smoothly);
    sideways swipes do nothing; Shift + wheel = y zoom in 1D (mouse too).
  - **Click to set:** click a colour bar (map, reverse, norm, limits incl. manual / ± symmetric, |value|, label) or an
    axis's numbers or label (axis, range, ± symmetric, log, label). Changes apply at once; "all settings…" opens the
    box, which keeps every row too.
  - **Linked settings:** shared rows are tinted (blue bar); own rows are plain; "partly shared" / "per figure
    column / row" in a small tag. Hover a row for its switch (make own / share). The chain buttons are gone.
  - **Sidebar tabs:** Variables · Functions (analytic functions) · Expressions. The header is one row now.
  - **Theme:** ☀ ◐ ● in the header: light · dark page · dark page and dark plots. Saved PNGs, figure PNGs and movies
    are always drawn light.
  - **Naming:** what a plot shows is a **quantity** everywhere (was datatype / measurement); "window" → **view**; ±
    checkboxes say "± symmetric"; colour limits "auto: all times".
  - Data manager (same day, fix): one job per dataset at a time (a second one waits, "waiting"); a stored file that
    doesn't match its entry is recomputed; the jobs list keeps finished jobs as one line (gone after 10 min) with
    "clear N finished" and "earlier jobs". **Restart serve.py** for the "waiting" state. Bug page: wiki
    debugging/datamgr-concurrent-jobs.
- **v7.6 (2026-10-14): fix — docking 1D panels with different x axes.** The docked panel took the other's x axis
  (it was a shared setting), so a list over its own x axis (e.g. r_max values on a time plot) collapsed. Now a
  panel with another x axis keeps its own x axis, x window, labels and tools. Panels linked before: click 🔗 on the
  x axis row of the docked panel (→ own) and pick its x axis again. Bug page: wiki
  debugging/visualizer-dock-shared-x-axis.
- **v7.5 (2026-10-14): analytic functions shared by every desktop.** The analytic functions box is one library
  (`views/library/analytics.json`, written by serve.py), the same in every desktop and every browser; desktops no
  longer save their own. A desktop saved before still carries its functions: opening it adds them to the library
  (new names only; a name the library already has with another formula keeps the library's, with a note). If two
  tabs / browsers edit it, "apply" keeps functions added elsewhere meanwhile. **Restart serve.py once** (it offers the
  "library" now); until then the functions are kept in this browser (every desktop here) and move to the server at
  the first start with the new serve.py. Expressions stay per desktop.
- **v7.4 (2026-10-14): config variables.** Sidebar → configs → **+ config variable**: numbers from a dataset's
  config (as recorded: Bp, dt, fld_output_interval, downsample, twist_omega, twist_time, twist_rmax_1, twist_rmax_2,
  atm_time), from a dataset or a dataset variable (A …; it then follows A). One number, or several = a list: e.g.
  `band` = twist_rmax_1, twist_rmax_2 → a vertical line tool at `band` draws both band edges (list colours). Usable
  wherever a number variable is: number fields (typed or var ▾), picks, function lines and analytic functions,
  titles ({band}). Edit it in the sidebar: dataset, × a number, "+ number…".
- **v7.3 (2026-10-14): "fit" on small screens.** "fit" did nothing when the desktop was wider than the window (a
  laptop screen): it measured the desktop against itself. It now fits the desktop to the window, and keeps fitting
  (window resized, sidebar shown / hidden, moved to another screen) until you zoom by hand (−, +, 100 %); the fit
  button stays highlighted while it does. Plots are redrawn sharp when the window moves to a screen with another
  pixel ratio. Bug page: wiki debugging/visualizer-fit-zoom-laptop.
- **v7.2 (2026-10-13): sharing per figure column / row.** A figure's settings box → **Sharing (figure)** has one
  line per family of settings — dataset · datatype (2D) / lines (1D) · axes & slices · colour map · colour limits ·
  pan & zoom · tools · axis labels & legend · size, scale, averaging — each shared by **every plot**, **per
  column**, **per row**, or **each plot its own**. **rows are datasets** sets: dataset per row; datatype / lines,
  axes, colours, limits, pan & zoom, tools, labels per column; size etc. shared. Then a change in one plot goes to
  its column (or row): a new colour map or zoom in the top-left map also changes the bottom-left one; a new dataset
  in a row (2D: its dataset menu; 1D: a dataset chip) changes the whole row. 1D lines shared per column keep each
  row's dataset (a line added top-left appears bottom-left for the bottom row's dataset). A plot can still make a
  setting its own: its rows show 🔗 col / 🔗 row (click → own; click again → takes the column's / row's value).
  A plot docked into such a figure takes its column's and row's settings. The old "pan & zoom per figure column /
  row" is now this table's pan & zoom line (old desktops are converted). Titles can name dataset variables:
  "voltage vs r_max {B}" shows B's dataset.
- **v7.1 (2026-10-13): fixes.** The analytic line editor says at the top when nothing can be drawn yet (a
  {parameter} without a value, e.g. {r_max} on a time axis) and marks that row. Pop-up editors no longer show stray
  "null" text.
- **v7.0 (2026-10-13): analytic functions.** Header → **analytic functions**: one per line,
  `name = formula with {parameters}  # label [y axis quantity]`, e.g.
  `twist_an = 2 * {line_current} * {r_max}^2 * sqrt(1 - 1/{r_max}) / {Bp}  # twist angle (analytic) [twist angle]`
  (same grammar as the expressions; bare names only pi, e and functions). **apply** checks them.
  - **1D panels:** "+ line" → analytic → + add. The editor shows one row per {parameter}: the **x axis**, a **number
    or variable** (var ▾; a list draws one curve per value, several lists every combination with colours by the
    first), a **datatype** of the line's dataset, a **config number** (Bp …), or the **slider's time**. Each row starts
    "automatic" from the name: the x axis if it is the panel's x axis (t / time on a time axis), a datatype or config
    number of that name, a variable of that name, the slider's time for t / time; ↺ goes back to automatic.
  - **Datatypes are read where the curve is:** along the x axis (on a time axis: the whole history), at the slider's
    time (or at {t} when that is a value), and at the value of the parameter named like their other dims ({r_max}
    for line_current's r_max; the formula then uses the stored field line's r_max). A datatype without the x axis
    gives one number. With datatypes the curve has their points; without, 400 points across the window.
  - **2D maps:** each function is also a datatype "ƒ …" (menu section "analytic functions") wherever its {names}
    can be read by name: stored quantities (same output), coordinates (r, theta, r_max …), t, config numbers,
    number variables. E.g. twist_an is a map over t and r_max. The box says where each function works as a map.
  - A line keeps a copy of its formula, so a panel setup copied to another desktop still draws; it follows the
    definition wherever the definition exists. Desktops save the box.
- **v6.4 (2026-10-13): fix + variable menus.**
  - **Fix:** the new 1D panel form started with one dataset ticked, so clicking that dataset to pick it unticked it
    and the panel came out without lines. Now nothing starts ticked, the form lists the lines it will add (and
    pairs that don't exist), and the button says "create with N lines" or "create empty".
  - **var ▾** beside every box that takes a number or a variable (settings, tools, "+ line" values such as r_max,
    the line editor): pick a number or measured variable and its name goes into the box. Only shown when there are
    such variables.
- **v6.3 (2026-10-13): new panels start from their axes; legend you can move; ± for manual colour limits.**
  - **+ 1D panel / + 2D panel** open a small form with what defines the panel. 1D: x axis, y axis, and the first
    lines (tick datatypes and datasets: one line per pair that exists; the first datatype ticked sets the y axis).
    2D: dataset, datatype, x / y axes (meridional plane for r, θ). "create" makes it, "more settings…" also opens
    the settings box, cancel makes nothing.
  - **1D legend:** drag it anywhere on the plot; it snaps to the corners, edge middles and centre; dragged to the
    right of the plot it goes outside (the plot narrows to make room). Settings → Labels → "position" has the same
    places as a menu. Double-click the legend: back to the top right. Clicking an entry still edits its line.
  - **2D manual colour limits** have a **±** like the axis windows: type one value (40 → −40 to 40).
  - **Data manager:** the total stored (every dataset) is in the grid's top-left cell.
- **v6.2 (2026-10-07): the data manager works like a file browser.** Drag ⠿ a measurement onto a group heading to
  move it (ticked rows move together; drop on the dashed line at the bottom for a new group), drag group headings to
  reorder them, drag a dataset's column heading to reorder the columns. Click a name to rename it, as in the
  visualizer: a dataset (its stored data moves with it), a group, or a measurement's shown name (↺ goes back to
  the method's own label; only the shown name changes, nothing is recomputed). ⋯ or right-click opens the actions.
  A dataset's ⋯ → **raw fields from its dumps…** lists the 2D fields in its `fld.*.h5` files (B1–3, E1–3, J,
  num_e/p, stress_…); ticked ones are copied into the store as they are (float16 per output, not computed; no
  downsampling yet). serve.py now keeps its token in `.serve_token` across restarts, so a browser needs it once.
- **v6.1 (2026-10-07): data manager, round 2.** Datasets are the columns: **+ dataset** lists the runs in a folder you
  paste and adds the ones you tick (named as you like); columns can be hidden, moved, renamed or removed (removing
  deletes their stored data, after asking). Rows can be ticked to compute or delete them in every dataset at once.
  Groups are editable (rename, reorder, move rows) and only change how things are listed — here and in the
  visualizer's datatype menus (sections follow the data manager's order). In notebooks: `dm.dataset("no-pair-1")`
  gives each cached measurement as a labelled array (`ds.twist_angle.sel(r_max=3)`, `ds.B1.at(t=40)`). A missing
  datatype in a plot now says "not cached for <dataset>: compute it in the data manager". Restart serve.py once.
- **v6.0 (2026-10-07): the data manager.** Header → **🗂 data** opens `viewer/datamgr.html` (a new tab; it links
  back): a grid of stored quantities × runs (outputs stored, MB, up to date / kept / out of date), the saved methods
  with their code, and cache jobs with progress and cancel. Click a cell to cache the missing outputs, recompute, or
  drop it; "cache for…" on a method picks runs. The methods and the Python side are the `datamgr` package
  (`claude_work/datamgr/README.md`; planned home `Aperture_plotting/datamgr/`): `@dm.register` a function in a
  notebook, `dm.check` it on a few outputs, `dm.save` it, `dm.cache` it. The recorder's 19 recipes are its first
  methods (numbers checked against the store). **Restart serve.py once**; it prints the data manager link with a
  token: starting or deleting data needs it (other users of the server can reach 127.0.0.1 too).
- **v5.18 (2026-10-06): movies.** 🎬 next to every PNG button (panel and figure): name, fps (default the
  viewer's), times (default the ⏱ range), every N-th step, size (% of the plot as drawn). Each step is drawn as in
  the PNG and sent to serve.py, which runs ffmpeg like Aperture_plotting does (libx264, yuv420p) into
  `movies/<name>.mp4` (a free name: -2, -3 … if taken); the movie then downloads. Progress + cancel at the bottom
  right; the slider comes back afterwards. **Needs the new serve.py: restart it once.** Frames are sent as PNG
  (~0.4 MB for a two-map figure), so a long movie takes a while through the port forward; "size" makes it smaller.
- **v5.17 (2026-10-06):** fix — after dragging a panel whose settings box is open, the orange outline and connector
  stayed at the old place until the panel was moved again (they were measured while the panel was still gliding).
- **v5.16 (2026-10-06): measured means along any axis.** A measured variable "mean along …" picks the axis: the
  plot's x axis (as before; a time average on a time axis), or any other axis of the line — e.g. j∥/B along
  s/s_max: the line averaged over s/s_max (from – to optional), read at the slider's time (or at x = a value; on a
  non-time x axis an empty "at x" also averages over x). One value per curve for a list line; averaging along the
  list's own axis gives one value. Set it in "+ measured variable", the sidebar, or the mean tool's "→ variable"
  (now also for a tool along another axis).
- **v5.15 (2026-10-06):**
  - **Each tool is shared or own** in linked panels (settings → Tools: 🔗 / own on every tool). Own = this panel
    gets its own copy and the other panels keep theirs; 🔗 again = back to the shared one. New tools are shared, a
    mean or a fit starts as the panel's own. × on a shared tool removes it from every panel that shares it.
  - **Means as variables:** the mean tool (along x) has "→ variable"; measured variables of a line that follows a
    list hold one value per curve (e.g. `jm` = 0.039, 0.039, 0.014 for r_max_line = 2, 4, 8), and a line tool set
    to that variable draws one line per value in the list's colours — e.g. a horizontal / vertical line on another
    plot at each field line's mean. "mean" variables have the tool's range options (whole curve with from / to,
    or the plot's window).
- **v5.14 (2026-10-06): means along any axis.**
  - **In a line** (legend editor or "+ line"): every dim other than x has "=" (one value) or **"mean over"** with
    optional from – to in the shown coordinate (empty = all), e.g. j∥/B vs t with s/s_max = mean over → the
    line-averaged j∥/B. Time has "mean over" too (profiles: the time average; empty = the ⏱ time range). The
    line then works with everything else (scale, fit, mean tool, lists).
  - **Mean tool "along"**: x (one horizontal line per curve, as before) or another dim of the line (e.g.
    s/s_max, r_max (line), time): each curve averaged over it, drawn dashed in the curve's colour, with a legend
    entry "mean over …".
  - Means are trapezoid-weighted in the coordinate (right for uneven spacing); points without data are skipped.
- **v5.13 (2026-10-06):**
  - **Function lines** ("+ line" → "+ function y = f(x)"): type a formula, e.g. `a*x^2 + b*x + c`. Names: `x`, `t`
    (the slider's time), `pi`, `e`, number / measured variables (a list variable draws one curve per value, in the
    list's colours), and — if a dataset is chosen under "config of" — that run's config numbers (e.g.
    `twist_omega * min(x, twist_time)` is the drive ramp). Functions: sqrt abs exp log ln log10 sin cos tan asin
    acos atan atan2 sign min max pow. Dashed by default; the automatic y range follows the data and grows to show a
    function up to one data height beyond it.
  - **Fit tool** (settings → Tools → "fit"): polynomial (degree 0–8), power law A x^p or exponential A e^(kx), of
    one line or every line (one fit per curve, e.g. per r_max), over the shown window or the whole curve (from /
    to optional). Draws the fit and writes the formula and R² in the upper-left corner. Power law and exponential
    are straight-line fits of ln|y|.
  - **Mean tool** (Tools → "mean"): a horizontal line at each curve's mean, in its colour (one per r_max of a list
    line); over the whole curve — inside the time range on a time axis, from / to optional — or the shown window.
    The mean is the trapezoid average over x (the time average on a time axis). Label: `{v}` = the mean.
  - **Scale "÷ its own mean"** (settings → Lines → scale, or a line's legend editor): deviation from the mean
    shows as the distance from 1. Measured variables have a "mean" too.
  - **Average ±N frames** (settings → Lines → average, a line's own in its legend editor): a profile that follows
    the slider is the mean of the frames t−N … t+N; a time series gets a running mean over ±N points. Legend part
    "±2-frame mean". Line plots only.
  - **Fix:** a settings row that was only partly shared (1D y window) said "own" while editing it still changed
    the linked panels; it now says "🔗 part" and one click makes it own.
- **v5.12 (2026-10-06):**
  - **Time range** (the ⏱ button beside the time slider): "from" / "to" boxes (numbers or variables; empty = the
    data's own start / end) and "only times every run here has" (ends where the shortest run ends, e.g. pairs-1 at
    t = 72). The slider, ▶ and precaching stay inside the range, so only its frames are loaded ahead; plots with a
    time axis show only the range unless they have their own window (can be switched off). Saved with the desktop.
  - **Runs that end early** keep their last frame, with a note on the plot ("pairs-1 ends at t = 72: its last frame
    is shown").
  - **± on every window row** (x and y, 1D and 2D): the axis is centred on 0; type one value (40 -> -40 to 40), or a
    variable. Automatic ranges and zooms stay centred.
  - **Pan & zoom per figure column / per row** (linked panels → 🔗 badge, or settings → Sharing): e.g. rows =
    datasets, columns = datatypes, and each column zooms together. The typed x / y windows and ± follow the same
    rule. Options: shared by all, per figure column, per figure row, each plot its own.
  - A datatype recorded after the page loaded now says "not recorded for … (⟳ refresh data)" instead of "has no time
    axis".
- **v5.11 (2026-10-05): LaTeX in labels.** Put math between `$...$` in any title, axis label, colour-bar label,
  legend label or tool label: `$B_\phi/B$`, `$E_\parallel$`, `$r_{\rm max}$`, `$\Delta\phi$`, `$10^{-3}$`,
  `$\partial_t B_\phi$`, `$t$ [$R_\star/c$]`. Supported: Greek letters, common symbols (`\parallel \perp \partial
  \nabla \int \propto \approx \sim \le \times \cdot \star \odot \infty \to`), `_x` / `_{..}` / `^{..}`,
  `\rm` / `\mathrm{}` / `\text{}` (upright), `\mathbf{}` (bold), `\frac{a}{b}` (drawn inline as a/b), spaces
  `\, \; \quad`. Like matplotlib's mathtext, not full LaTeX (no stacked fractions, no matrices); an unknown command
  is shown as typed. `\$` is a literal dollar. `{name}` variables work inside and outside the math.
  **Scaling note moved to the y-axis label** ("|twist angle| ÷ max twist angle (drive)"); legend labels only tell
  the curves apart. When lines of one panel are scaled differently the axis says "(scaled)" and each legend entry
  carries its own note.
- **v5.10 (2026-10-05):** a line's own label is used **as typed**; `{v}` puts this curve's list value in it
  ("twist at {v}" -> "twist at 3"). A single list line shows its values as legend entries under its label; the value
  is appended only where curves could not be told apart otherwise (lines on different lists, or legend "full").
- **v5.9 (2026-10-05): compact legends** (settings → Labels → legend: compact / full / hidden). Compact shows
  only what differs between curves ("measured · baseline-19"), with what they share as a grey heading; lines that
  follow one list with list colours get a two-part legend: one colour entry per value, one style entry per line.
  A line's own label (legend editor) still wins.
- **v5.8 (2026-10-05): desktop style** (header "🎨 style"): font sizes for titles, axis labels, tick numbers,
  legends, colour-bar label and numbers; the font (sans / serif / LaTeX-like if installed / mono); a multiplier for
  all line widths; axis-frame width; tick length. One style for the whole desktop, saved with it; empty boxes
  use the defaults; each box also takes a number variable. Margins grow with the text, plot areas keep their size.
- **v5.7 (2026-10-05): variables everywhere** (human: "pretty much anything physically possible to be altered by
  variables"). Every number box takes a number variable's name: tool and line widths, tool offsets, colour
  limits, log decades, symlog threshold, aspect, window and y-window boxes (as well as picks, fixed times, tool
  positions, scale values, contour levels). Text takes `{name}`: titles, axis and colour-bar labels, legend and
  tool labels show the variable's value (lists as "3, 5, 8", datasets as the run, measured values live).
- **v5.6 (2026-10-05):** tools have a **width** box (every tool) and vertical / horizontal lines a **label**
  drawn beside the line (e.g. "drive off"; `{v}` = the line's value, handy for list-valued lines).
- **v5.5 (2026-10-05):**
  - **Fixed time at a list** draws one curve per time (snapshots, e.g. twist vs r_max at t = 20, 40, 60), in
    the list's colours. One list expands per line (a pick list first, else the time list).
  - **Scaling lines:** settings → Lines → "scale" for every line of the panel, or a line's own in its legend
    editor: ÷ its own max |y|, ÷ max |y| of another datatype on the same line (e.g. twist angle ÷ max |drive
    twist| of that field line, to compare shapes), ÷ its value at an x, ÷ a number / variable. Scaled curves
    say so in the legend and the y label; a curve whose scale is 0 (no drive on that line) is left as it is.
- **v5.4 (2026-10-05):**
  - **List colours:** each value of a list variable has a colour (default series colours; click a swatch under
    the list in the sidebar to change it). Every line and every line tool following the list uses those
    colours, so r_max = 3 is the same colour everywhere; lines differ by line style (a second line with the
    same style gets the next one automatically). A line's legend editor / a tool's row can opt out (shades of
    its own colour / the tool colour).
  - **Typed window:** settings box → Axes → "window": x/y from-to boxes (grey = what is drawn now), "full";
    maps also have r < 3 / 6 / 12 / 20 presets (the meridional plane keeps its shape, so the box is widened to
    fit). 1D: x window + y window ("auto" refits y).
  - **Pan & zoom linking:** "pan & zoom shared" (settings → Sharing (figure), or the 🔗 pop-up) unlinks zoom
    and pan while every other setting stays linked; per plot, the window row's 🔗 / own does the same.
- **v5.3 (2026-10-05):** **list variables**: a number variable can be a list (sidebar: "3, 5, 8"). A line whose
  r_max (or other value) is that variable draws one curve per value, in shades of the line's colour; a line tool
  at it draws one rule per value; contour levels take all values; elsewhere the first value is used. Fixes:
  the play button shows ▶ again after pausing; pop-ups (e.g. "+ line") open above the settings box.
- **v5.2 (2026-10-05, from the audit `AUDIT-2026-10-05.md`):**
  - **Downloads run in parallel** (up to 4 for read-ahead, 6 with the frame on screen first) and a figure's maps
    and field lines are fetched together. serve.py keeps connections open (HTTP/1.1). Restart serve.py.
  - **Maps paint ~3-5x faster** (one colour per stored value instead of per pixel; identical pixels).
  - **Settings clicks redraw** the panel instead of rebuilding it; refresh with nothing new does nothing.
  - **Loading is visible:** a panel waiting for data dims after 0.25 s ("loading t = …"), the time label
    says "· loading…", the footer reads "ready ahead N/M steps · ↓ downloads · MB/s". If serve.py or the
    port forward drops, one banner appears, playback pauses, and it retries every 5 s.
  - **Safer layouts:** undo works after "⧉ dataset" and docking; the layout lives under its own browser key
    (older frozen versions can't overwrite it); "desktops… → restore previous desktop" brings back the one
    replaced by new / example / open; panels of a run that can't be read right now are kept.
  - **New datatype:** voltage (∫E∥ dl) along field lines, V(t, r_max) — the notebook's
    `fieldline_time(q="voltage")` (full line, dl = ds |B|/|B_pol|).
- **Download speed** (v5.1). The network is the bottleneck: frames travel from the server to your
  browser through the port forward, measured at 0.6–1.4 MB/s (0.4–0.9 s per 0.52 MB map), while the
  browser's own work is about 25 ms per step.
  - **Only the zoomed r band is downloaded.** A θ × r map comes in bands of 64 r cells, and only the
    bands a panel's view reaches are fetched: r < 3 ≈ 38% of a frame, r < 12 ≈ 75%. Zooming out
    fetches just the missing bands; zooming in fetches nothing new.
  - The read-ahead goes time first: every quantity of the next frame, then the frame after.
  - Auto colour limits "this frame" use the recorded whole-frame statistics, so they don't depend on
    the zoom. "visible area" is unchanged.
  - `?bands=off` in the address switches band downloads off (whole frames, as before v5.1).
- **Memory.** The footer's "cache n/1200 MB" is the browser memory (RAM) holding loaded frames; it is
  not disk. The box sets the limit: a smaller limit means a shorter precached window during
  playback.
- **Time.** Slider, ◀ ▶ (arrow keys), play (space), fps, loop.
  - Frames are **precached in idle time** (footer: "precached n/N"), and playback waits for each
    frame rather than skipping any.
  - "cache MB" sets the memory limit.
  - **⏸ precache / ▶ precache** pauses or resumes the read-ahead (remembered per browser). While it is
    paused, frames load only when they are shown.
- **Expressions** (header ▸ expressions): `name = expr  # label`, e.g. `Bphi_r = B3 * r^1.5`. Inputs
  are quantities of the same run with the same dims, plus coordinates, pi, Bp and config numbers.
  Results are computed in the browser and cached.
- **PNG** saves a panel, with all its subpanels side by side.

## Files

| path | what |
|---|---|
| `FORMAT.md` | data contract (`apt-vis/1`) |
| `record.yml`, `recorder/` | what to record + the recorder (`store.py` is the only writer of `data/`) |
| `serve.py` | the server command (static files + the views/ save API + movies through ffmpeg + the data manager API) |
| `viewer/` | `index.html`, `style.css`, `js/`: `data.js` (store, cache, expressions), `render.js` (drawing), `model.js` (desktop/panel/link group/line/tool/variables), `panel2d.js`, `panel1d.js`, `lines.js` (+ line, legend editor, dataset chips), `newpanel.js` (the new-panel form), `settings.js`, `vars.js` (sidebar, variable inputs), `measure.js` (measured variables), `views.js` (saving), `ui.js`, `app.js` |
| `views/desktops/`, `views/panels/` | saved desktops and panel setups (JSON, written by serve.py) |
| `views/library/` | shared by every desktop: `analytics.json` = the analytic functions (v7.5) |
| `movies/` | movies made with 🎬 (mp4, written by serve.py; `movies/.frames/` holds frames while one is being made) |
| `datamgr_jobs/` | progress files and logs of data manager cache jobs; `.serve_token` = this serve.py's token |
| `data/<run>/` | manifest.json + one folder per quantity |
| `versions/vN/` | frozen copies of released versions (no git: developed on the server) |

Local edit mirror: research_wiki repo-root `visualizer/` (gitignored). The data lives only on the server.
