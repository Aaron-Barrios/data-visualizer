# datamgr — the data manager

Compute data for the visualizer from Aperture4 runs with **saved, reusable methods**. You try a method in a
VS Code notebook, save it, and cache it for the visualizer; the data manager page shows what is stored.
(Designed with the human 2026-10-07. Built in `claude_work/datamgr/`; it is meant to live in
`Aperture_plotting/datamgr/` under git, see the bottom.)

## In a notebook (on the storage server)

```python
import sys; sys.path.insert(0, "/data/personal/Nicholas_Rackers/claude_work")   # while datamgr is in claude_work
import datamgr as dm

@dm.register(axes=("theta", "r"), label="E∥/B", quantity="E∥/B")
def my_Epar_over_B(data):                     # data = the run at one output (the object fld_val lambdas get)
    B2 = data.B1**2 + data.B2**2 + data.B3**2
    return (data.E1 * data.B1 + data.E2 * data.B2 + data.E3 * data.B3) / B2

dm.check(my_Epar_over_B, "baseline-19")       # 3 outputs: a small plot, the numbers, the cost of caching it all
dm.save(my_Epar_over_B)                       # -> datamgr/methods/my_Epar_over_B.py
dm.cache("my_Epar_over_B", runs=["baseline-19", "pairs-1"])
dm.status()                                   # what is stored, per run, and whether it is up to date

ds = dm.dataset("no-pair-1")                  # a dataset: its cached measurements are attributes
ds.twist_angle                                # labelled array over (time, r_max)
ds.twist_angle.sel(r_max=3)                   # -> over time          (nearest point; alternative axes work: theta_foot=30)
ds.twist_angle.sel(t=40)                      # -> over r_max        (t = the time axis)
ds.B1.at(t=40)                                # maps read one output at a time
ds.epar_along.sel(r_max=4, s_norm=slice(0.1, 0.9)).values
ds.list(); ds.cache("twist_angle"); ds.data   # what is stored; compute what is missing; the raw run (DataSph)
```

Reading never computes: a measurement that is not stored says so, and how to compute it. Computing happens only
here (notebook, terminal or the data manager page); the visualizer only reads.

## A method

```python
@dm.register(axes=(...), label="...", quantity="...", units="...")
def name(data):            # or name(data, steps) when "time" is one of the axes
    ...
    return values          # an array shaped like the axes; NaN = no data there
```

- **axes** — what the numbers are over. Catalogue names (`dm.AXES`: `theta`, `r`, `r_max`, `r_max_line`,
  `s_norm`, `surface_theta`, `r_out`) or an ad hoc axis:
  `dm.Axis("r_probe", [1.5, 2, 3], label="r_probe", units="R_*")`. The same name always means the same numbers:
  caching refuses an axis whose numbers differ from what stored data uses.
- **linked axes** (`alt=`): the data is stored once, over the axis; an alternative coordinate is a function of
  the axis values, and the viewer can show or pick in either:
  `dm.Axis("r_max", values, alt={"theta_foot": dm.Alt(lambda r: np.degrees(np.arcsin(r ** -0.5)), "θ_foot", "deg")})`.
  Keep it one-to-one (rising or falling).
- **label** — the name in the viewer's menus. **quantity** — what the numbers are: quantities with the same
  `quantity` share a y axis and can be drawn together (the measured and the drive twist are both "twist angle").
  **units** belong to the quantity. `section` (where the viewer lists it) follows from the axes unless given.
- **time** — leave it out: you get one output at a time, and the cacher walks through time (only new outputs,
  resumable, little memory). List `"time"` first only when the method needs several times at once (a time
  derivative, a time average, a whole-run cache): then it is `name(data, steps)` and returns time first.
- **self-contained** — a saved method may use imports (numpy, the plotting library, `lib.ai_functions`,
  `datamgr.tools`) but not variables or helpers that exist only in a notebook; `dm.save` names any it finds.
- **version** — a fingerprint of the computation: the function body (without decorator, docstring or comments)
  and its axes. Change what it computes and its cached data shows as out of date; caching computes it again. Change
  its label, quantity, units or group and nothing is recomputed. Only the latest version is kept (to keep an old
  one, save the new code under a new name, e.g. `twist_angle2`). Data made before the data manager (the old
  recorder, `vis.record`) is kept; `dm.adopt` turns it into the method's own data when the two agree (below).

## Datasets (the page's columns)

A dataset is a name and where its data comes from: a **simulation** (an Aperture4 run folder: methods can compute
from it) or **derived** data (made another way, e.g. the Carlqvist model sets: stored only). The registry is
`<store>/datasets.json`; datasets already in the store are listed automatically. Its stored data lives in
`<store>/<name>/`, so you can give a run any name (two runs with the same folder name can live side by side).

```python
dm.datasets()                                         # name -> {path, kind, added, note}
from datamgr.catalog import scan, add, rename, remove
scan("/data/RIS/cyuran/Active/giantflares/Nicholas/Aperture4/data")    # runs at / under a folder
add("pairs-2", "/data/.../pairs-2"); rename("pairs-2", "p2"); remove("p2", drop_data=True)
```

## Groups

How measurements are listed (the page's row sections and the visualizer's menu sections). Only that: they never
change data or versions. `dm.set_group(["twist_angle", "drive_twist"], "twist")`, `dm.rename_group(old, new)`;
stored in `datamgr/groups.json`, also on the page (drag rows onto a group heading, drag headings to reorder, click a
heading to rename). The same file keeps edited display names: `dm.set_label("Bphi_over_B", "B_φ/|B|")` (empty
text = the method's own label) changes what the page and the visualizer show, never the data or its version.

## Words, y-axis groups, cards, following (v8.1, 2026-10-14; UI review §4)

- **Words** (the same on the page, in the viewer and in FORMAT.md): a *dataset* is a simulation (or derived data); a
  *quantity* is what is stored and plotted; a *y-axis group* is what shares a y axis (`yaxis=` in `@dm.register`;
  older methods say `quantity=`, which means the same); a *group* is how quantities are listed. `--datasets` works
  wherever `--runs` does.
- **y-axis groups** (page → "y-axis groups" tab): move a quantity to another group without touching its code
  (`dm.set_yaxis(names, group)`; `""` = the code's), give a group units (`dm.set_yunits(group, units)`: used by its
  quantities whose code gives none). Both in `groups.json`; nothing is recomputed.
- **Shown names in one place:** a name renamed on the page can be written into the method's code ("→ code" on the
  Methods tab, `dm.push_label(name)`; only the `@dm.register` line changes). `dm.sync_labels()` writes names, groups,
  y-axis groups and units into every manifest (jobs also do it when they save).
- **Dataset cards** (a column's ⋯ → card): notes and tags (`dm.set_card(name, notes=, tags=)`, in `datasets.json`);
  the visualizer shows the tags in its dataset menus and the notes as the tooltip.
- **Follow a running simulation** (a column's ⋯ → follow): `serve.py` runs `python -m datamgr follow` every 5 minutes;
  it starts a job for each followed dataset with new outputs (`dm.set_follow(name, ["twist_angle", …] | "stored" |
  None)`).
- **Health** of each stored quantity (a cell's tooltip and menu): outputs stored / missing, NaN fraction, size, when it
  was written, the method version. `dm.health()` records the NaN fraction of whole-run quantities stored before.
- **The whole config** goes into each manifest (`conf_all`), so config variables in the visualizer reach every
  config.toml number; `dm.refresh_conf()` does it without computing.
- **Retiring an axis:** `dm.retire("r_max_line")` shows what it takes (quantities computed again on their new axis,
  ones still on it, scripts under `claude_work/` that name it); `apply=True` / `--yes` does it and removes the axis.
- **One job per dataset** at a time (2026-10-14 fix): a second job on the same dataset waits ("waiting" on the page).

## The other calls

| call | does |
|---|---|
| `dm.check(m, run, steps=None, plot=True)` | a few outputs (default 3): shape against the axes, min / max / NaN, seconds per output, size and time of caching every output; a small plot |
| `dm.save(m)` | writes `methods/<name>.py` (the code as written, plus the imports it needs) and loads it from there |
| `dm.cache(names, runs, steps=None, rewrite=False)` | every output (or `steps="a:b:c"`) into the visualizer store; several methods share each loaded output |
| `dm.status(runs=None)` | per run and quantity: outputs stored / existing, MB, up to date? |
| `dm.drop(name, run, confirm=True)` | deletes a stored quantity of one run |
| `dm.adopt(runs=None, names=None, n=3, apply=False)` | old data (recorder / notebook) that has a method of the same name: runs the method on n of its outputs and compares; with `apply=True` the matching ones get the method's version (shown up to date; an `adopted` record in the manifest says what was checked). The data is not touched; mismatches are reported and left as they are |
| `dm.methods()`, `dm.AXES`, `dm.method("name")` | what is there |

How it is stored: per-output data of ≥ 65 536 values (maps) one file per output as float16 (like the visualizer's
maps); smaller data one float32 array for the whole run (one download for the viewer). Raw dump fields (`B1`, `E2`,
`num_e`, `stress_e00`, …: any 2D dataset in the dumps) need no method: `dm.cache("B1", ...)` copies it as it is
(version `raw:1`; a run whose dumps lack it is skipped). `python -m datamgr fields RUN` lists them.

## The data manager page

Visualizer header → **🗂 data** (`viewer/datamgr.html`, served by `serve.py`): a grid of measurements (rows, in
groups) × datasets (columns) with outputs stored, MB and state; the methods with their code; jobs with progress.
It works like a file browser (v6.2): **drag** ⠿ rows onto a group heading (ticked rows move together; the dashed
line at the bottom makes a new group), group headings to reorder groups, column headings to reorder columns;
**click a name** to rename it (dataset, group, or a measurement's shown name); **⋯ or right-click** for actions.
- a **cell**: compute (or copy, for a raw field) the missing outputs, redo, delete, open the visualizer;
- a **row**: fill in every dataset, redo, delete it in every dataset, rename, move to a group; **tick rows** to do
  that for several at once (the bar above the grid);
- a **dataset (column)**: hide (shown again from the "hidden:" bar), rename, **raw fields from its dumps…** (tick
  fields to copy them in), compute every method's missing outputs, remove (deletes its stored data, after asking);
- **+ dataset**: paste a folder, list the runs in it, tick and name the ones to add (new columns).
Changes need the token `serve.py` prints (the link it prints carries it; also in `visualizer/.serve_token`). It is
kept across restarts, so a browser needs it once. It is there because other users of the storage server can reach
the port too.

## Terminal

```
python -m datamgr list | status [--json] | check NAME RUN [--steps 50,100] | source NAME
python -m datamgr cache NAME [NAME ...] --runs A [B ...] [--steps a:b:c] [--rewrite]
python -m datamgr drop NAME [NAME ...] --runs A [B ...] --yes
python -m datamgr scan PATH | datasets | add-dataset NAME PATH | rename-dataset OLD NEW | remove-dataset NAME [--drop-data --yes]
python -m datamgr group NAME [NAME ...] --to GROUP | rename-group OLD NEW | move-group GROUP INDEX
python -m datamgr label NAME [TEXT]        # shown name (no TEXT = the method's own)
python -m datamgr fields RUN [--json]      # raw fields in a dataset's dumps
python -m datamgr adopt [--runs A ...] [--names N ...] [--apply]   # old data -> its method, where they agree
python -m datamgr yaxis NAME [NAME ...] --to GROUP | yunits GROUP [UNITS] | push-label NAME | sync-labels
python -m datamgr card DATASET [--notes TEXT] [--tags a,b] | set-follow DATASET [NAME ...] [--stored | --off] | follow
python -m datamgr health | conf | prune DATASET ... | retire AXIS [--yes]     # (--datasets A ... limits them)
```
(from the folder that holds `datamgr/`; paths can be changed with `DATAMGR_STORE`, `DATAMGR_DATA_ROOT`, …, see `config.py`)

## Files

| | |
|---|---|
| `axes.py` | `Axis`, `Alt`, the catalogue |
| `registry.py` | `@register`, versions, loading `methods/` |
| `check.py`, `save.py`, `cache.py`, `status.py` | the calls above |
| `store.py` | the only writer of the visualizer store (apt-vis/1, `visualizer/FORMAT.md`) |
| `runs.py`, `config.py` | opening runs; paths |
| `catalog.py` | the dataset registry (`datasets.json`), scanning folders for runs |
| `data.py` | `dm.dataset(...)`, labelled arrays (`.sel`, `.at`, `.values`) |
| `groups.py` | groups, shown names, y-axis groups and their units (`groups.json`) |
| `manage.py` | follow, health, refresh_conf, retire, push_label, sync_labels |
| `methods/` | one file per saved method (the 19 recorder recipes were ported 2026-10-07; numbers checked against the store) |
| `tools/` | building blocks methods share (`fieldlines.along_profiles`, `energetics`) |

## Moving into Aperture_plotting (git)

Planned home: `Aperture_plotting/datamgr/` (git). Copy the folder there; `serve.py` and notebooks find it there
first (`import datamgr` with the library on the path). Until then it runs from `claude_work/datamgr/`.
