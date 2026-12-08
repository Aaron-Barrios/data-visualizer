#!/usr/bin/env python3
"""
export_rt.py -- ray-traced image stores (HDF5) into the visualizer's data format (apt-vis/1,
../visualizer/FORMAT.md), for the RT page (viewer/rt.html) and the general viewer.

Reads (never writes) the production-tag stores (512^2, any coarse-graining d) under
$RT_PROJECT/fluid_out/$RT_RUN*/raytrace*/ (SOURCES; paths from rtpaths.py).  For each (reading, inclination,
R_high, d) it keeps the store with the most frames.  One dataset each, e.g.
    relabeled_i<inc>_Rh<R>      relabeled24Jy_i<inc>_Rh<R>      pair_i<inc>      (+ _d<d> for d != 4)
with, per frequency <f> (e.g. 230GHz, 86GHz, 345GHz, 1p6MHz):
    Tb_<f>          brightness temperature T_b = c^2 I / (2 k nu^2) [K], per frame (float16, per_step)
    Tbblur_<f>      the same blurred with a circular Gaussian of FWHM 20 uas (the EHT beam at 230 GHz)
    F_<f>           flux density [Jy] per frame: (r_g/D)^2 w_pix^2 sum(I); D from the camera's mass (D_BY_MASS)
    Tbmean_<f>      the mean of Tb over T_MIN <= t < T_MAX r_g/c (static; full runs only)
    Tbmeanblur_<f>  the mean of Tbblur over the same window
Coordinates x = alpha, y = beta [r_g] (pixel centers); arrays are [y, x] (imshow(I.T, origin="lower")).
I < 0 is clipped to 0; NaN stays NaN.  A manifest's "rt" block records the reading, inclination, R_high,
frequencies and source stores; data/rt_index.json lists every dataset for the RT page's menus.

Usage (a Python with h5py and numpy):
    python export_rt.py [--only REGEX] [--force] [--list]
Resumable: a quantity whose source store (path, size, mtime) is unchanged and whose frames are all written
is skipped.  About 1 MB per frame and frequency on disk (T_b and its blur, 512^2 float16).
"""
import argparse
import datetime
import glob
import json
import math
import os
import re
import sys

import h5py
import numpy as np

import rtpaths

HERE = os.path.dirname(os.path.abspath(__file__))
VIS = os.path.join(os.path.dirname(HERE), "visualizer")
DATA = os.path.join(VIS, "data")
RUN = os.path.join(rtpaths.get("RT_PROJECT"), "fluid_out", rtpaths.get("RT_RUN"))
# (directory, reading): None = from the file name (pair, or relabeled when it has an R_high tag).  The flux-
# normalized relabeled runs (<RUN>_norm24Jy_Rh<R>, and <RUN>_d8n24_Rh<R>_i<inc> at d = 8) have the same store
# names as the plain relabeled stores, so their reading ("relabeled24") is given here.  Globbed: every such
# folder is taken.
SOURCES = ([(os.path.join(RUN, d), None) for d in ("raytrace", "raytrace_rlinc", "raytrace_pairinc")]
           + [(os.path.join(d, "raytrace"), "relabeled24") for d in sorted(glob.glob(f"{RUN}_norm24Jy_Rh*"))]
           + [(os.path.join(d, "raytrace"), "relabeled24") for d in sorted(glob.glob(f"{RUN}_d8n24_Rh*_i*"))])
TAG = re.compile(r"^inc(?P<inc>\d+)_a0p998_infinity_fov30_npix512_f(?P<f>[\dp.\-]+MHz(?:x\d)?)_d(?P<d>\d+)_"
                 r"(?:rlN1836_Rl1_Rh(?P<rh>\d+)_)?sp0p5_rm80(?:_n(?P<nup>\d+))?\.h5$")   # no _n: the default nup
FORMAT = "apt-vis/1"
F16_TOP = 32768.0
C, KB = 2.998e10, 1.380649e-16
G, MSUN, KPC = 6.674e-8, 1.989e33, 3.0857e21
D_KPC = 8.178                           # with M = 4.15e6 M_sun (the stores before the d = 8 retrace)
# EHT Sgr A* Paper V (M = 4.14e6 M_sun, D = 8.127 kpc) for
# the stores traced at that mass: the camera records M only, so D goes with it
D_BY_MASS = {4.14e6: 8.127, 4.15e6: 8.178}
BEAM_UAS = 20.0
T_MIN, T_MAX = 250.0, 2620.0            # the mean window [r_g/c]


def fkey(f):
    return f"{f / 1e9:g}GHz" if f >= 1e9 else f"{f / 1e6:g}MHz".replace(".", "p")


def flabel(f):
    return f"{f / 1e9:g} GHz" if f >= 1e9 else f"{f / 1e6:g} MHz"


def d_kpc(cam):
    m = cam["m_bh_msun"]
    for mm, d in D_BY_MASS.items():
        if abs(m - mm) < 1e3:
            return d
    return None                                   # main() skips such a dataset (add the mass to D_BY_MASS)


class store_lock:
    """A shared flock on the store's lock file, the one raytrace_q6.py's _store_flock takes (exclusive while it
    appends): HDF5 refuses to open a file another process has open for writing, so without it a cron export could
    make a local trace's append fail, or fail itself."""

    def __init__(self, h5path):
        self.path = os.path.join(os.path.dirname(RUN), os.pardir, ".q6s", "locks", os.path.basename(h5path) + ".lock")

    def __enter__(self):
        import fcntl
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        self._f = open(self.path, "a+")
        fcntl.flock(self._f, fcntl.LOCK_SH)
        return self

    def __exit__(self, *exc):
        import fcntl
        fcntl.flock(self._f, fcntl.LOCK_UN)
        self._f.close()
        return False


def rg_uas(cam):
    return G * cam["m_bh_msun"] * MSUN / C ** 2 / (d_kpc(cam) * KPC) * 180 / math.pi * 3600e6


def jy_per_sum(cam):
    rg = G * cam["m_bh_msun"] * MSUN / C ** 2
    w = 2.0 * cam["fov_rg"] / cam["npix"]
    return (rg / (d_kpc(cam) * KPC)) ** 2 * w ** 2 * 1e23


def blur_kernel(cam):
    """FFT multiplier of the 20 uas circular Gaussian on this camera's grid (periodic: the edges are dark)."""
    n = cam["npix"]
    pix_uas = 2 * cam["fov_rg"] * rg_uas(cam) / n
    sig = BEAM_UAS / (2 * math.sqrt(2 * math.log(2))) / pix_uas
    k = np.fft.fftfreq(n)
    kx, ky = np.meshgrid(k, k, indexing="ij")
    return np.exp(-2 * math.pi ** 2 * sig ** 2 * (kx ** 2 + ky ** 2))


def blur(a, g):
    nan = ~np.isfinite(a)
    b = np.real(np.fft.ifft2(np.fft.fft2(np.where(nan, 0.0, a)) * g))
    return np.where(nan, np.nan, np.clip(b, 0, None))


# --- the stores -------------------------------------------------------------------------------------------------
def scan():
    """{(reading, inc, rh, d): {freq tuple: info}} -- per frequency set the store with the most frames.  Every
    coarse-graining d with the production tag (sp0p5_rm80_n<N>) is taken (the RT page's d menu)."""
    best = {}
    for d, reading in SOURCES:
        for p in sorted(glob.glob(os.path.join(d, "*.h5"))):
            m = TAG.match(os.path.basename(p))
            if not m:
                continue                     # pre_*, .dump1450, other cameras, test runs
            with store_lock(p), h5py.File(p, "r") as f:
                cam = json.loads(f.attrs["camera"])
                n = len(f["steps"])
            fr = cam["freq_hz"]
            freqs = tuple(float(x) for x in (fr if isinstance(fr, list) else [fr]))
            rh = m.group("rh")
            key = (reading or ("relabeled" if rh else "pair"), int(m.group("inc")), int(rh) if rh else None, int(m.group("d")))
            info = {"path": p, "frames": n, "camera": cam, "freqs": freqs}
            cur = best.setdefault(key, {}).get(freqs)
            if cur is None or n > cur["frames"]:
                best[key][freqs] = info
    return best


def dname(reading, inc, rh, d=4):
    base = (f"relabeled_i{inc}_Rh{rh}" if reading == "relabeled" else f"relabeled24Jy_i{inc}_Rh{rh}"
            if reading == "relabeled24" else f"pair_i{inc}")
    return base if d == 4 else f"{base}_d{d}"          # d = 4 keeps its original names


# --- the writer (FORMAT.md; the same rules as claude_work/datamgr/store.py) -------------------------------------
def _atomic(path, payload):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(payload)
    os.replace(tmp, path)


def _json(path, obj):
    _atomic(path, json.dumps(obj, allow_nan=False).encode())


def _stats(a):
    fin = a[np.isfinite(a)]
    if not fin.size:
        return None, None, None
    nz = np.abs(fin[fin != 0])
    return float(fin.min()), float(fin.max()), (float(nz.min()) if nz.size else None)


def f16(a):
    top = np.nanmax(np.abs(a)) if np.isfinite(a).any() else 0.0
    scale = float(top / F16_TOP) if top > 0 else 1.0
    return (a / scale).astype("<f2").tobytes(), scale


class Dataset:
    def __init__(self, name):
        self.name, self.dir = name, os.path.join(DATA, name)
        p = os.path.join(self.dir, "manifest.json")
        self.m = json.load(open(p)) if os.path.exists(p) else {
            "format": FORMAT, "run": name, "quantities": {}, "coords": {}, "geometry": {}, "expressions": {},
            "steps": [], "times": [], "conf": {}, "rt": {"freqs": {}}}
        self.m["geometry"] = {"image": {"x": "x", "y": "y"}}      # FORMAT.md: the default 2D axes
        self.m["time_units"] = "r_g/c"

    def coords(self, cam):
        n, fov = cam["npix"], cam["fov_rg"]
        c = (-fov + (np.arange(n) + 0.5) * 2 * fov / n).tolist()     # grtrans's pixel centers
        for k, lab in (("x", "α"), ("y", "β")):
            self.m["coords"][k] = {"values": c, "label": lab, "units": "r_g", "scale": "linear"}

    def note_steps(self, steps, times):
        known = dict(zip(self.m["steps"], self.m["times"]))
        known.update({int(s): float(t) for s, t in zip(steps, times)})
        ks = sorted(known)
        self.m["steps"], self.m["times"] = ks, [known[k] for k in ks]

    def done(self, qn, src, steps):
        q = self.m["quantities"].get(qn)
        return bool(q) and q.get("src") == src and (not steps or q.get("steps") == [int(s) for s in steps])

    def entry(self, qn, dims, layout, dtype, meta, src):
        q = {"dims": dims, "layout": layout, "dtype": dtype,
             "path": f"{qn}/{{step:05d}}.bin" if layout == "per_step" else f"{qn}/data.bin",
             "steps": [], "stats": {"min": [], "max": [], "minpos": []}, "src": src,
             "made": datetime.datetime.now().isoformat(timespec="seconds"), **meta}
        if layout == "per_step":
            q["scales"] = []
        self.m["quantities"][qn] = q
        return q

    def save(self):
        """Write the manifest if its content changed (so "updated" says when the data last changed)."""
        mp = os.path.join(self.dir, "manifest.json")
        old = json.load(open(mp)) if os.path.exists(mp) else None
        strip = lambda m: {k: v for k, v in m.items() if k != "updated"}
        if old is None or strip(old) != strip(json.loads(json.dumps(self.m))):
            self.m["updated"] = datetime.datetime.now().isoformat(timespec="seconds")
            _json(mp, self.m)
        ip = os.path.join(DATA, "index.json")
        runs = json.load(open(ip)).get("runs", []) if os.path.exists(ip) else []
        if self.name not in runs:
            _json(ip, {"format": FORMAT, "runs": sorted(runs + [self.name])})


# --- export ---------------------------------------------------------------------------------------------------
def export(ds, info, force):
    p, cam, freqs = info["path"], info["camera"], info["freqs"]
    st = os.stat(p)
    src = f"{p}|{st.st_size}|{int(st.st_mtime)}"
    with store_lock(p), h5py.File(p, "r") as f:
        steps = [int(s) for s in f["steps"][:]]
        times = np.round(f["times"][:], 6)
        order = np.argsort(steps)
        steps, times = [steps[i] for i in order], times[order]
        names = [f"Tb_{fkey(fr)}" for fr in freqs]
        if not force and all(ds.done(n, src, steps) for n in names):
            print(f"  {ds.name}: {', '.join(names)} current", flush=True)
            return
        ds.coords(cam)
        g = blur_kernel(cam)
        jy = jy_per_sum(cam)
        multi = f["I"].ndim == 4                       # (frame, frequency, y, x)
        nf = len(freqs)
        Q = {}
        for k, fr in enumerate(freqs):
            fk, fl = fkey(fr), flabel(fr)
            tb_per_i = C ** 2 / (2 * KB * fr ** 2)
            Q[k] = {
                "tb": ds.entry(f"Tb_{fk}", ["time", "y", "x"], "per_step", "float16",
                               {"label": f"T_b ({fl})", "units": "K", "section": "images", "kind": "T_b",
                                "description": f"brightness temperature at {fl}"}, src),
                "tbb": ds.entry(f"Tbblur_{fk}", ["time", "y", "x"], "per_step", "float16",
                                {"label": f"T_b ({fl}, 20 µas blur)", "units": "K", "section": "images",
                                 "kind": "T_b", "description": f"brightness temperature at {fl}, convolved with "
                                 f"a circular Gaussian of FWHM {BEAM_UAS:g} µas"}, src),
                "tbpi": tb_per_i, "F": np.zeros(len(steps)),
                "sum": None, "sumb": None, "n": 0}
        for j, i in enumerate(order):
            raw = f["I"][i]
            for k in range(nf):
                I = (raw[k] if multi else raw).astype(np.float64)
                I = np.where(np.isfinite(I), np.clip(I, 0, None), np.nan)
                q = Q[k]
                q["F"][j] = np.nansum(I) * jy
                tb = (q["tbpi"] * I).T                    # [beta, alpha] = [y, x]
                tbb = blur(q["tbpi"] * I, g).T
                for key, arr in (("tb", tb), ("tbb", tbb)):
                    e = q[key]
                    payload, scale = f16(arr)
                    _atomic(os.path.join(ds.dir, e["path"].format(step=steps[j])), payload)
                    e["steps"].append(steps[j]); e["scales"].append(scale)
                    lo, hi, mp = _stats(arr)
                    for sk, v in zip(("min", "max", "minpos"), (lo, hi, mp)):
                        e["stats"][sk].append(v)
                if T_MIN <= times[j] < T_MAX:
                    q["sum"] = tb if q["sum"] is None else q["sum"] + np.nan_to_num(tb)
                    q["sumb"] = tbb if q["sumb"] is None else q["sumb"] + np.nan_to_num(tbb)
                    q["n"] += 1
            if j % 50 == 0:
                print(f"    {ds.name}: frame {j + 1}/{len(steps)} (dump {steps[j]})", flush=True)
    ds.note_steps(steps, times)
    for k, fr in enumerate(freqs):
        fk, fl, q = fkey(fr), flabel(fr), Q[k]
        e = ds.entry(f"F_{fk}", ["time"], "whole", "float32",
                     {"label": f"F_ν ({fl})", "units": "Jy", "section": "light curves", "kind": "F_ν",
                      "description": f"flux density at {fl}, D = {d_kpc(cam)} kpc"}, src)
        _atomic(os.path.join(ds.dir, e["path"]), q["F"].astype("<f4").tobytes())
        e["steps"] = steps
        e["stats"] = {"min": q["F"].tolist(), "max": q["F"].tolist(),
                      "minpos": [v if v > 0 else None for v in q["F"].tolist()]}
        for qn in (f"Tbmean_{fk}", f"Tbmeanblur_{fk}"):
            ds.m["quantities"].pop(qn, None)
        if q["n"] >= 2:
            for qn, s, lab in ((f"Tbmean_{fk}", q["sum"], ""), (f"Tbmeanblur_{fk}", q["sumb"], ", 20 µas blur")):
                mean = s / q["n"]
                e = ds.entry(qn, ["y", "x"], "static", "float32",
                             {"label": f"mean T_b ({fl}{lab})", "units": "K", "section": "mean images",
                              "kind": "T_b", "description": f"mean over {T_MIN:g} <= t < {T_MAX:g} r_g/c "
                              f"({q['n']} frames)", "window": [T_MIN, T_MAX], "nmean": q["n"]}, src)
                _atomic(os.path.join(ds.dir, e["path"]), mean.astype("<f4").tobytes())
                lo, hi, mp = _stats(mean)
                e["stats"] = {"min": [lo], "max": [hi], "minpos": [mp]}
        ds.m["rt"]["freqs"][fk] = {"hz": fr, "label": fl, "store": p, "frames": len(steps),
                                   "steps": [steps[0], steps[-1]], "nmean": q["n"]}
    print(f"  {ds.name}: {', '.join(f'Tb_{fkey(fr)}' for fr in freqs)} -> {len(steps)} frames", flush=True)


def write_index():
    out = []
    for p in sorted(glob.glob(os.path.join(DATA, "*", "manifest.json"))):
        m = json.load(open(p))
        if "rt" not in m:
            continue
        ds = m["rt"].get("ds") or (m["rt"].get("camera") or {}).get("ds") or 4
        out.append({"name": m["run"], **{k: m["rt"][k] for k in ("reading", "inc", "rhigh")}, "ds": int(ds),
                    "freqs": m["rt"]["freqs"], "camera": m["rt"].get("camera"),
                    "steps": [m["steps"][0], m["steps"][-1]], "frames": len(m["steps"])})
    ip = os.path.join(DATA, "rt_index.json")
    new = {"format": FORMAT, "datasets": out, "mean_window": [T_MIN, T_MAX], "beam_uas": BEAM_UAS}
    old = json.load(open(ip)) if os.path.exists(ip) else {}
    if {k: v for k, v in old.items() if k != "updated"} != json.loads(json.dumps(new)):
        _json(ip, {**new, "updated": datetime.datetime.now().isoformat(timespec="seconds")})
        print(f"rt_index.json: {len(out)} datasets")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="regex on the dataset name")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--list", action="store_true", help="list what would be exported and stop")
    a = ap.parse_args()
    best = scan()
    for (reading, inc, rh, d), sets in sorted(best.items(), key=lambda x: (x[0][0], x[0][1], x[0][2] or 0, x[0][3])):
        name = dname(reading, inc, rh, d)
        if a.only and not re.search(a.only, name):
            continue
        if a.list:
            print(name, {fkey(f[0]) + ("+" if len(f) > 1 else ""): v["frames"] for f, v in sets.items()})
            continue
        cam0 = next(iter(sets.values()))["camera"]
        if d_kpc(cam0) is None:
            print(f"  {name}: no distance for M = {cam0['m_bh_msun']:g} M_sun (add it to D_BY_MASS); skipped")
            continue
        ds = Dataset(name)
        ds.m["rt"].update({"reading": reading, "inc": inc, "rhigh": rh, "ds": d,
                           "camera": {k: cam0[k] for k in ("fov_rg", "npix", "m_bh_msun", "spin", "ds")},
                           "rg_uas": rg_uas(cam0), "d_kpc": d_kpc(cam0)})
        ds.m["conf"] = {"inc": inc, "rhigh": rh or 0}
        for freqs, info in sorted(sets.items()):
            export(ds, info, a.force)
            ds.save()                                   # binaries first, manifest last
    if not a.list:
        write_index()


if __name__ == "__main__":
    sys.exit(main())
