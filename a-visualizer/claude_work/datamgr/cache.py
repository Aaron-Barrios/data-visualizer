"""dm.cache: compute methods for every output of runs and store them for the visualizer.

    dm.cache("Epar_over_B", runs=["baseline-19", "pairs-1"])
    dm.cache(["epar_along", "phi_along"], runs="no-pair-1", steps="0:100:2")

Only outputs not stored yet are computed (a running simulation just gets its new outputs), so a stopped
cache resumes where it stopped. Several methods in one call share each loaded output. Data the old
recorder made is kept (adopted) as long as the method is the same quantity; data made by an older version
of the method (its code changed) is computed again. rewrite=True recomputes everything asked for.
"""
import json
import os
import time
import traceback

import numpy as np

from . import config
from .check import layout_for
from .registry import method
from .catalog import name_of, path_of
from .runs import open_run, run_name, select_steps, settled_steps
from .store import RunStore, StoreError, dataset_lock, stored_size_ok


class _Job:
    """Progress file for the data manager page (visualizer/datamgr_jobs/<id>.json); a no-op without an id."""

    def __init__(self, job_id, methods, runs):
        self.path = os.path.join(config.JOBS, f"{job_id}.json") if job_id else None
        self.s = {"id": job_id, "state": "running", "methods": methods, "runs": runs, "run": None, "done": 0,
                  "total": 0, "started": time.time(), "updated": time.time(), "log": [], "error": None, "pid": os.getpid()}

    def update(self, **kw):
        self.s.update(kw, updated=time.time())
        if self.path:
            os.makedirs(config.JOBS, exist_ok=True)
            tmp = self.path + ".tmp"
            with open(tmp, "w") as f:
                json.dump(self.s, f)
            os.replace(tmp, self.path)

    def log(self, msg, quiet=False):
        if not quiet:
            print(msg, flush=True)
        self.s["log"] = (self.s["log"] + [msg])[-200:]
        self.update()


def _status_of(rs, m, rewrite):
    """Which stored outputs count for method m: (set of steps kept, note)."""
    q = rs.entry(m.name)
    if q is None:
        return set(), None
    if rewrite:
        rs.forget(m.name)
        return set(), "recomputing (rewrite)"
    if not stored_size_ok(rs.root, rs.run, rs.m, m.name):   # written by two jobs at once (before 2026-10-14)
        rs.forget(m.name)
        return set(), "its stored data did not match its manifest entry: computing it again"
    v = q.get("version")
    if v == m.fingerprint:
        return set(q["steps"]), None
    if not str(v).startswith("dm:"):                    # made by the old recorder / a notebook: keep it
        return set(q["steps"]), f"keeping {len(q['steps'])} outputs made before the data manager"
    rs.forget(m.name)
    return set(), "its code changed since it was cached: computing again"


def cache(names, runs, steps=None, rewrite=False, job=None, quiet=False):
    """Store methods `names` (one or a list) for `runs` (one or a list of names / DataSph). Returns a summary."""
    ms = [method(n, raw_ok=True) for n in ([names] if isinstance(names, (str,)) or callable(names) else names)]
    runs = [runs] if isinstance(runs, str) or not hasattr(runs, "__iter__") else list(runs)
    J = _Job(job, [m.name for m in ms], [r if isinstance(r, str) else run_name(r) for r in runs])
    summary, held = {}, None
    try:
        for run in runs:
            if isinstance(run, str) and not run.startswith("/") and path_of(run) is None:
                J.log(f"{run}: derived data (no run folder) — nothing to compute", quiet)
                continue
            data = open_run(run)
            rname = run if isinstance(run, str) and not run.startswith("/") else name_of(data._path)
            if held:
                held.__exit__(None, None, None)
            held = dataset_lock(rname, on_wait=lambda: (J.log(f"{rname}: another job is writing this dataset: waiting for it", quiet),
                                                         J.update(state="waiting", run=rname)))
            held.__enter__()                            # (released when the next dataset starts, or at the end)
            J.update(state="running", run=rname)
            rs = RunStore(config.STORE, data, name=rname)   # read the manifest only now: what the job before wrote
            want = select_steps(settled_steps(data), steps)
            todo = {}
            keys = set(getattr(data, "_original_fld_keys", []) or [])
            for m in [m for m in ms if m.is_raw and keys and m.name not in keys]:
                J.log(f"{rname} · {m.name}: not in this run's dumps — skipped", quiet)
            run_ms = [m for m in ms if not (m.is_raw and keys and m.name not in keys)]
            for m in run_ms:
                for a in m.space:                       # coordinates first: refuse a clash with stored data
                    if a.name not in ("theta", "r"):
                        rs.set_coord(a.name, a.coord(data), check=True)
                have, note = _status_of(rs, m, rewrite)
                if note:
                    J.log(f"{rname} · {m.name}: {note}", quiet)
                todo[m.name] = [s for s in want if s not in have]
            per = [m for m in run_ms if not m.time_in_axes and todo[m.name]]
            whole = [m for m in run_ms if m.time_in_axes and todo[m.name]]
            steps_needed = sorted({s for m in per for s in todo[m.name]})
            J.update(run=rname, done=0, total=len(steps_needed) + len(whole))
            summary[rname] = {m.name: len(todo[m.name]) for m in run_ms}
            if not steps_needed and not whole:
                J.log(f"{rname}: everything asked for is stored already", quiet)
                continue
            layouts = {m.name: layout_for(m, data) for m in per}
            buf = {m.name: {} for m in per if layouts[m.name][0] == "whole"}
            dims = {m.name: tuple(a.name for a in m.space) for m in run_ms}
            mobj = {m.name: m for m in run_ms}
            previous, t0 = getattr(data, "_current_fld_step", None), time.time()

            def flush():
                for n, b in buf.items():
                    if b:
                        ks = sorted(b)
                        rs.append_whole(n, ks, np.stack([b[k] for k in ks]), ("time",) + dims[n], mobj[n].meta())
                        b.clear()
                rs.save()

            try:
                for i, s in enumerate(steps_needed):
                    try:
                        data.load_fld(s)
                    except (OSError, KeyError) as e:     # unreadable dump (being written / damaged): skip it
                        J.log(f"{rname} step {s}: skipped ({type(e).__name__}: {e})", quiet)
                        continue
                    for m in per:
                        if s not in todo[m.name]:
                            continue
                        a = np.asarray(m.fn(data), dtype=float)
                        layout, dtype = layouts[m.name]
                        if layout == "per_step":
                            rs.write_step(m.name, s, a, m.meta(), dims[m.name], dtype)
                        else:
                            buf[m.name][s] = a
                    if (i + 1) % 10 == 0:
                        flush()
                    el = time.time() - t0
                    J.update(done=i + 1, eta_s=el / (i + 1) * (len(steps_needed) - i - 1))
                    if not quiet and ((i + 1) % 20 == 0 or i + 1 == len(steps_needed)):
                        print(f"\r{rname}: {i + 1}/{len(steps_needed)} outputs ({el:.0f} s)", end="", flush=True)
                flush()
                if steps_needed and not quiet:
                    print()
            finally:
                if previous is not None:
                    data.load_fld(previous)
            for m in whole:
                J.log(f"{rname} · {m.name}: {len(todo[m.name])} outputs (whole run at once)", quiet)
                a = np.asarray(m.fn(data, todo[m.name]), dtype=float)
                rs.append_whole(m.name, todo[m.name], a, ("time",) + dims[m.name], m.meta())
                rs.save()
                J.update(done=J.s["done"] + 1)
            gone = rs.prune_coords()                    # an axis nothing uses any more (a recomputed quantity moved off it)
            if gone:
                rs.save(); J.log(f"{rname}: removed unused axes {', '.join(gone)}", quiet)
            J.log(f"{rname}: done in {time.time() - t0:.0f} s -> {rs.dir}", quiet)
        J.update(state="done")
    except (StoreError, Exception) as e:
        J.update(state="failed", error=f"{type(e).__name__}: {e}", trace=traceback.format_exc()[-2000:])
        raise
    finally:
        if held:
            held.__exit__(None, None, None)
    return summary


def drop(name, run, confirm=False):
    """Delete a stored quantity of one run (files + entry). Needs confirm=True: it cannot be undone."""
    if not confirm:
        raise ValueError(f"dm.drop('{name}', '{run}', confirm=True) deletes it from the visualizer store for good")
    from .store import _atomic_write_json, prune_coords, read_manifest
    import shutil
    rname = run if isinstance(run, str) else name_of(run._path)
    with dataset_lock(rname, wait=False):                   # not while a job writes this dataset
        m = read_manifest(config.STORE, rname)              # no need to open the run: works for derived data too
        if not m or name not in m["quantities"]:
            print(f"{name} is not stored for {rname}")
            return False
        q = m["quantities"].pop(name)
        shutil.rmtree(os.path.join(config.STORE, rname, q["path"].split("/")[0]), ignore_errors=True)
        gone = prune_coords(m)                              # axes only it used
        _atomic_write_json(os.path.join(config.STORE, rname, "manifest.json"), m)
    print(f"dropped {name} from {rname}" + (f" (and the axes only it used: {', '.join(gone)})" if gone else ""))
    return True
