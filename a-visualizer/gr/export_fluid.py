#!/usr/bin/env python3
"""
export_fluid.py -- the fluid fields of the ray-tracing project's split movies (pipeline/evolution_movie.py,
render_split) for the fluid page (viewer/fluid.html), so their look can be tuned in the browser.

The fields are exactly the movie's: evolution_movie.derived_fields(step, FIELDS, ds) (the coarse fluid file
of d = ds, the closure run on the block values), every --stride-th dump (default 20, the movie's frames).
Written to ../visualizer/data/fluid_d<ds>/:
    manifest.json        steps, times, the grid's cell centers r[nr] (r_g) and th[nth] (rad, from +z),
                         and per field its colormap, title, default scale, color limits and its largest
                         finite value in each dump ("frame_max", the page's offset base; --max-only adds it)
    <field>/<step>.f32   float32 [nth, nr] (row = theta), NaN where the movie leaves the cell blank for
                         invalid fluid (every field except J, a field quantity); <= 0 is kept (the page
                         draws it like the movie: blank on a log scale)
    psi/<step>.f32       the flux function (its contours are the poloidal field lines)
Theta_e_NR (the relabeled N Theta_e/R(beta_p) with the sigma cut) is not stored: the page computes it from
Theta_e, beta and sigma (relabel.theta_e's formula), so R_low, R_high and the cut can be changed live.
Default limits: the movie's (DEFAULT_LIMITS where it has one, else the 10-90th percentiles over all frames
from evolution_movie.field_limits).

Usage (one process; ~4 s per dump):
    $RT_PROJECT/.venv/bin/python export_fluid.py [--ds 8] [--stride 20] [--force]
Resumable: a dump whose files all exist is skipped (--force rewrites).  ~0.25 MB per field and dump at d = 8.
"""
import argparse
import json
import os
import sys
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "visualizer", "data")
sys.path.insert(0, HERE)
import rtpaths  # noqa: E402

CS = rtpaths.get("RT_PROJECT")
sys.path.insert(0, os.path.join(CS, "pipeline"))
import evolution_movie as em  # noqa: E402
import run_config  # noqa: E402
import constants as cst  # noqa: E402

FIELDS = ["rho", "beta", "Theta_e", "sigma", "J", "ne_np", "nup_nuB", "aniso", "Theta_eq"]
TITLES = {  # plain text for the canvas (evolution_movie.FIELDS has the LaTeX ones)
    "rho": "Comoving energy density ρ", "beta": "Plasma β_p = P/P_mag", "Theta_e": "Θ_e = P_e/n_e^rest",
    "sigma": "Magnetization σ = b²/2ρ₀", "J": "Current density |J|", "ne_np": "n_e/n_p",
    "nup_nuB": "ν_p/ν_B", "aniso": "Θ_e,⊥/Θ_e,∥", "Theta_eq": "Θ_eq = (P/2)/n_e",
    "Theta_e_NR": "NΘ_e/R(β_p)"}


def frame_max(out, steps):
    """Each stored field's largest finite value in every exported dump (the page's offset base: by default the
    median of these, one number for the run, so the offset does not flicker from frame to frame; the run's
    single largest value can be an outlier)."""
    mx = {}
    for k in FIELDS:
        row = []
        for s in steps:
            v = np.fromfile(os.path.join(out, k, f"{s:05d}.f32"), np.float32)
            v = v[np.isfinite(v)]
            row.append(float(v.max()) if v.size else None)
        mx[k] = row
    return mx


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ds", type=int, default=8)
    ap.add_argument("--stride", type=int, default=20)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--max-only", action="store_true",
                    help="only add each field's per-dump maxima to an existing manifest (from the written files)")
    a = ap.parse_args()
    out = os.path.join(DATA, f"fluid_d{a.ds}")
    if a.max_only:
        mp = os.path.join(out, "manifest.json")
        man = json.load(open(mp))
        for k, m in frame_max(out, man["steps"]).items():
            man["fields"][k]["frame_max"] = m
            man["fields"][k].pop("max", None)
        json.dump(man, open(mp, "w"), indent=1)
        print("per-dump maxima added to", mp)
        return
    for k in FIELDS + ["psi"]:
        os.makedirs(os.path.join(out, k), exist_ok=True)
    steps = list(range(0, run_config.last_dump() + 1, a.stride))
    steps = [s for s in steps if s in set(run_config.dump_steps())]
    times, grid, samples = {}, None, {k: [] for k in FIELDS}
    rng = np.random.default_rng(0)
    t0 = time.time()
    for n, s in enumerate(steps):
        d = em.derived_fields(s, FIELDS, ds=a.ds, field_lines=True)
        times[s] = float(d["t"])
        if grid is None:
            x1, x2 = d["x1"].astype(np.float64), d["x2"].astype(np.float64)
            grid = (np.hypot(x1, x2)[0], np.arctan2(x1, x2)[:, 0])     # r along axis 1, theta along axis 0
        valid = d["valid"]
        for k in FIELDS:
            v = np.asarray(d[k], np.float64)
            if k not in em._UNMASKED:
                v = np.where(valid, v, np.nan)
            keep = em._keep(k, valid, v)
            if keep.any():                                  # a sample for the default (percentile) limits
                vv = v[keep]
                samples[k].append(rng.choice(vv, min(vv.size, 4000), replace=False))
            p = os.path.join(out, k, f"{s:05d}.f32")
            if a.force or not os.path.exists(p):
                v.astype(np.float32).tofile(p)
        p = os.path.join(out, "psi", f"{s:05d}.f32")
        if a.force or not os.path.exists(p):
            np.asarray(d["psi"], np.float32).tofile(p)
        print(f"\r  {n + 1}/{len(steps)} (dump {s}, {time.time() - t0:.0f} s)", end="", flush=True)
    print()
    r, th = grid
    fields = {}
    for k in FIELDS + ["Theta_e_NR"]:
        cmap, _, centered = em.FIELDS[k]
        if k in em.DEFAULT_LIMITS:
            lims = list(em.DEFAULT_LIMITS[k])
        else:
            lims = list(em.field_limits(k, np.concatenate(samples[k]), (10, 90)))
        fields[k] = {"cmap": cmap, "title": TITLES[k], "centered": bool(centered), "log": True,
                     "lims": [float(x) for x in lims], "stored": k != "Theta_e_NR"}
    man = {"format": "fluid-vis/1", "run": os.path.basename(em.OUTDIR), "ds": a.ds,
           "steps": steps, "times": [times[s] for s in steps], "nth": int(th.size), "nr": int(r.size),
           "r": r.tolist(), "th": th.tolist(), "spin": float(run_config.spin()),
           "N_mp_me": float(cst.N_MP_ME), "r_low": float(em.R_LOW_DEFAULT), "r_high": float(em.R_HIGH_DEFAULT),
           "sigma_cut": em.SIGMA_CUT_DEFAULT, "fields": fields,
           "source": "RT_PROJECT pipeline/evolution_movie.derived_fields (coarse fluid files)",
           "written": time.strftime("%Y-%m-%d %H:%M")}
    for k, m in frame_max(out, steps).items():
        man["fields"][k]["frame_max"] = m
    json.dump(man, open(os.path.join(out, "manifest.json"), "w"), indent=1)
    print("wrote", out)


if __name__ == "__main__":
    main()
