"""store.py — writes the apt-vis/1 data store (see ../FORMAT.md). The only module that touches files.

    from store import RunStore
    rs = RunStore(root, data)              # root = .../visualizer/data, data = a DataSph
    rs.write_step("B3", step, array, meta) # per_step layout (one file per step)
    rs.write_whole("line_current", steps, array, dims, meta)
    rs.save()                              # manifest last (atomic), then data/index.json

Binaries are written before the manifest, and the manifest is replaced atomically, so the viewer
never sees an entry whose file is missing (safe while a run is being recorded).
"""
import datetime
import json
import os

import numpy as np

FORMAT = "apt-vis/1"
F16_TOP = 32768.0          # max|value| is scaled to 2^15 -> ~8.7 decades of normal float16 below it
CONF_KEYS = ["Bp", "dt", "fld_output_interval", "N", "size", "lower", "downsample",
             "twist_omega", "twist_time", "twist_rmax_1", "twist_rmax_2", "atm_time"]


def _atomic_write_bytes(path, payload):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(payload)
    os.replace(tmp, path)


def _atomic_write_json(path, obj):
    _atomic_write_bytes(path, json.dumps(obj, indent=1, allow_nan=False).encode())


def _stats(a):
    """min, max and smallest nonzero |value| (for log colour scales); None when all NaN."""
    finite = a[np.isfinite(a)]
    if finite.size == 0:
        return None, None, None
    nz = np.abs(finite[finite != 0])
    return float(finite.min()), float(finite.max()), (float(nz.min()) if nz.size else None)


def _clean(x):
    """JSON cannot hold NaN/inf: map them to None."""
    if isinstance(x, (list, tuple, np.ndarray)):
        return [_clean(v) for v in x]
    if isinstance(x, (float, np.floating)):
        return float(x) if np.isfinite(x) else None
    if isinstance(x, (np.integer,)):
        return int(x)
    return x


def run_name(data):
    return os.path.basename(os.path.normpath(data._path))


def step_time(data, step):
    """Simulation time of fld output `step` (same convention as ai_functions / common.output_times)."""
    c = data._conf
    return float(step) * c["dt"] * c["fld_output_interval"]


def grid_coords(data):
    """Exact cell positions from grid.h5 (axis 0 = theta, axis 1 = r), like claude_work RunData."""
    x1 = np.asarray(data.x1, dtype=np.float64)       # r sin(theta)
    x2 = np.asarray(data.x2, dtype=np.float64)       # r cos(theta)
    r = np.hypot(x1[0, :], x2[0, :])
    theta = np.arctan2(x1[:, 0], x2[:, 0])
    return r, theta


class RunStore:
    """One run's folder in the store: data/<run>/manifest.json + <quantity>/ binaries."""

    def __init__(self, root, data):
        self.root = root
        self.data = data
        self.run = run_name(data)
        self.dir = os.path.join(root, self.run)
        self.manifest_path = os.path.join(self.dir, "manifest.json")
        if os.path.exists(self.manifest_path):
            with open(self.manifest_path) as f:
                self.m = json.load(f)
        else:
            self.m = {"format": FORMAT, "run": self.run, "quantities": {}, "coords": {},
                      "geometry": {}, "expressions": {}, "steps": [], "times": []}
        self.m["source"] = os.path.abspath(data._path)
        self.m["conf"] = {k: data._conf[k] for k in CONF_KEYS if k in data._conf}
        if "r" not in self.m["coords"]:
            r, theta = grid_coords(data)
            self.set_coord("r", r, label="r", units="R_*", scale="log")
            self.set_coord("theta", theta, label="θ", units="rad")
            self.m["geometry"]["spherical"] = {"r": "r", "theta": "theta"}

    # ---- bookkeeping -------------------------------------------------------------------------

    def set_coord(self, name, values, label=None, units="", scale="linear", alt=None):
        c = {"values": _clean(np.asarray(values, dtype=float)), "label": label or name,
             "units": units, "scale": scale}
        if alt:
            c["alt"] = {k: {"values": _clean(np.asarray(v["values"], dtype=float)),
                            "label": v.get("label", k), "units": v.get("units", "")}
                        for k, v in alt.items()}
        self.m["coords"][name] = c

    def stored_steps(self, name):
        q = self.m["quantities"].get(name)
        return set(q["steps"]) if q else set()

    def version(self, name):
        q = self.m["quantities"].get(name)
        return q.get("version") if q else None

    def update_meta(self, name, meta):
        """Refresh label / section / kind / description of an already stored quantity (no data rewrite)."""
        q = self.m["quantities"].get(name)
        if q:
            for k in ("label", "units", "recipe", "version", "description", "section", "kind"):
                if k in meta:
                    q[k] = meta[k]

    def drop(self, name):
        """Forget a quantity (e.g. its recipe version changed); files are overwritten on re-record."""
        self.m["quantities"].pop(name, None)

    def _note_steps(self, steps):
        known = dict(zip(self.m["steps"], self.m["times"]))
        for s in steps:
            known[int(s)] = step_time(self.data, s)
        keys = sorted(known)
        self.m["steps"], self.m["times"] = keys, [known[k] for k in keys]

    def _entry(self, name, dims, layout, dtype, path, meta):
        q = self.m["quantities"].get(name)
        if q is None or q["dims"] != list(dims) or q["layout"] != layout:
            q = {"dims": list(dims), "layout": layout, "dtype": dtype, "path": path, "steps": [],
                 "scales": [], "stats": {"min": [], "max": [], "minpos": []}}
            self.m["quantities"][name] = q
        for k in ("label", "units", "recipe", "version", "description", "section", "kind"):
            if k in meta:
                q[k] = meta[k]
        return q

    # ---- writers -----------------------------------------------------------------------------

    def write_step(self, name, step, array, meta, dims=("theta", "r"), dtype="float16"):
        """One output of a per_step quantity. `dims` = the dims of `array` (time is prepended)."""
        a = np.asarray(array, dtype=np.float64)
        a = np.where(np.isfinite(a), a, np.nan)
        q = self._entry(name, ("time",) + tuple(dims), "per_step", dtype,
                        f"{name}/{{step:05d}}.bin", meta)
        if dtype == "float16":
            top = np.nanmax(np.abs(a)) if np.isfinite(a).any() else 0.0
            scale = top / F16_TOP if top > 0 else 1.0
            payload = (a / scale).astype("<f2").tobytes()
        else:
            scale = 1.0
            payload = a.astype("<f4").tobytes()
        _atomic_write_bytes(os.path.join(self.dir, name, f"{int(step):05d}.bin"), payload)

        lo, hi, mp = _stats(a)
        steps = q["steps"]
        if int(step) in steps:                       # re-written step: replace in place
            i = steps.index(int(step))
            q["scales"][i] = scale
            for k, v in zip(("min", "max", "minpos"), (lo, hi, mp)):
                q["stats"][k][i] = v
        else:                                        # keep everything sorted by step
            i = int(np.searchsorted(steps, int(step)))
            steps.insert(i, int(step))
            q["scales"].insert(i, scale)
            for k, v in zip(("min", "max", "minpos"), (lo, hi, mp)):
                q["stats"][k].insert(i, v)
        self._note_steps([step])

    def write_whole(self, name, steps, array, dims, meta):
        """A whole quantity at once (layout `whole` if it has a time dim, else `static`)."""
        a = np.asarray(array, dtype=np.float64)
        a = np.where(np.isfinite(a), a, np.nan)
        has_time = "time" in dims
        layout = "whole" if has_time else "static"
        q = self._entry(name, dims, layout, "float32", f"{name}/data.bin", meta)
        _atomic_write_bytes(os.path.join(self.dir, name, "data.bin"), a.astype("<f4").tobytes())
        if has_time:
            q["steps"] = [int(s) for s in steps]
            per = [_stats(a[i]) for i in range(a.shape[0])]
            q["stats"] = {k: [p[j] for p in per] for j, k in enumerate(("min", "max", "minpos"))}
            self._note_steps(steps)
        else:
            q["steps"] = []
            lo, hi, mp = _stats(a)
            q["stats"] = {"min": [lo], "max": [hi], "minpos": [mp]}
        q.pop("scales", None)

    def set_expression(self, name, expr, label=None, section="maps", kind=None):
        self.m["expressions"][name] = {"expr": expr, "label": label or name, "section": section, "kind": kind or label or name}

    def save(self):
        self.m["updated"] = datetime.datetime.now().isoformat(timespec="seconds")
        for q in self.m["quantities"].values():
            for k in ("scales",):
                if k in q:
                    q[k] = _clean(q[k])
            q["stats"] = {k: _clean(v) for k, v in q["stats"].items()}
        _atomic_write_json(self.manifest_path, self.m)
        index_path = os.path.join(self.root, "index.json")
        runs = []
        if os.path.exists(index_path):
            with open(index_path) as f:
                runs = json.load(f).get("runs", [])
        if self.run not in runs:
            runs = sorted(runs + [self.run])
        _atomic_write_json(index_path, {"format": FORMAT, "runs": runs})
