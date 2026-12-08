"""Opening runs and listing their outputs."""
import os
import time

import numpy as np

from . import config


def open_run(run):
    """A DataSph for a dataset name ("baseline-19"), a run folder path, or a DataSph you already have."""
    if not isinstance(run, str):
        return run
    from datalib_logsph import DataSph
    if run.startswith("/"):
        return DataSph(run)
    from .catalog import path_of
    p = path_of(run)
    if p is None:
        raise ValueError(f"{run} is not a simulation dataset (derived data, or unknown): there is no run to open")
    return DataSph(p)


def run_name(data):
    return os.path.basename(os.path.normpath(data._path))


def step_time(data, step):
    """Simulation time of output `step` (the visualizer's convention)."""
    c = data._conf
    return float(step) * c["dt"] * c["fld_output_interval"]


def settled_steps(data):
    """Outputs that exist and are not still being written (picks up new outputs of a running run)."""
    if hasattr(data, "gather_fld_steps"):
        try:
            data.gather_fld_steps()
        except Exception:                          # older DataSph: keep its list
            pass
    out = []
    for s in data.fld_steps:
        p = os.path.join(data._path, f"fld.{s:05d}.h5")
        try:
            if time.time() - os.path.getmtime(p) > config.FRESH_SECONDS:
                out.append(int(s))
        except OSError:
            continue
    return out


def select_steps(steps, spec):
    """None -> all; "a:b:c" -> a python slice over step numbers; a list -> those steps."""
    if spec is None:
        return list(steps)
    if isinstance(spec, str):
        a, b, c = (spec.split(":") + ["", "", ""])[:3]
        rng = range(int(a or 0), int(b) if b else max(steps) + 1, int(c or 1))
        return [s for s in steps if s in rng]
    want = {int(s) for s in spec}
    return [s for s in steps if s in want]


def grid_coords(data):
    """Exact cell positions from the grid (axis 0 = theta, axis 1 = r)."""
    x1 = np.asarray(data.x1, dtype=np.float64)       # r sin(theta)
    x2 = np.asarray(data.x2, dtype=np.float64)       # r cos(theta)
    return np.hypot(x1[0, :], x2[0, :]), np.arctan2(x1[:, 0], x2[:, 0])


def available_runs():
    """Run folders under DATA_ROOT (folders with a config.toml or fld.*.h5 outputs)."""
    try:
        names = sorted(os.listdir(config.DATA_ROOT))
    except OSError:
        return []
    out = []
    for n in names:
        p = os.path.join(config.DATA_ROOT, n)
        if os.path.isdir(p) and (os.path.exists(os.path.join(p, "config.toml")) or os.path.exists(os.path.join(p, "fld.00000.h5"))):
            out.append(n)
    return out


def n_outputs(run):
    """Number of fld.*.h5 outputs of a dataset (cheap: a directory listing), None if it has no run folder."""
    from .catalog import n_outputs as count, path_of
    return count(path_of(run))
