"""Write a small made-up dataset in the viewer's data format (apt-vis/1, see FORMAT.md), so the viewer has something
to show before any real data is converted. Nothing here is physics: it is a test pattern with the right shape.

    python make_example_data.py            # -> ./data (next to this file): data/index.json + data/example-1/
    python make_example_data.py /some/store

It writes the three kinds of thing the viewer reads:
  wave     (time, theta, r)   a map per output     layout "per_step", float16 + per-step scale
  profile  (time, r)          a curve per output   layout "whole", float32
  energy   (time)             one number per output, layout "whole", float32
and a spherical geometry, so (theta, r) maps can also be drawn in the x–z plane ("meridional").
"""
import datetime
import json
import os
import sys

import numpy as np

STORE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
RUN = "example-1"
root = os.path.join(STORE, RUN)

times = np.linspace(0.0, 200.0, 41)                 # simulation time of each output
steps = list(range(len(times)))                     # output numbers (the viewer pairs steps with times)
r = np.geomspace(1.0, 30.0, 96)
theta = np.linspace(0.0, np.pi, 64)


def write(rel, values, dtype):
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    np.ascontiguousarray(values, dtype=dtype).tofile(path)        # raw little-endian, C order (last dim fastest)


def stats(per_step):
    """Per output: min, max and the smallest nonzero |value| (log colour scales use it)."""
    out = {"min": [], "max": [], "minpos": []}
    for v in per_step:
        v = np.asarray(v, dtype=float)
        nz = np.abs(v[np.isfinite(v) & (v != 0)])
        out["min"].append(float(np.nanmin(v))); out["max"].append(float(np.nanmax(v)))
        out["minpos"].append(float(nz.min()) if nz.size else None)
    return out


quantities = {}

# a map per output: float16, one file per step, stored = value / scale with scale = max|value| / 32768
TH, R = np.meshgrid(theta, r, indexing="ij")         # shape (theta, r): dims ["theta", "r"], r fastest
maps, scales = [], []
for i, t in enumerate(times):
    v = np.sin(TH) ** 2 / R * np.cos(2.0 * np.log(R) - 0.05 * t) * np.exp(-t / 120.0)
    s = float(np.nanmax(np.abs(v)) / 32768.0) or 1.0
    write(f"wave/{i:05d}.bin", v / s, np.float16)
    maps.append(v); scales.append(s)
quantities["wave"] = {"dims": ["time", "theta", "r"], "layout": "per_step", "dtype": "float16", "path": "wave/{step:05d}.bin",
                      "steps": steps, "scales": scales, "stats": stats(maps),
                      "label": "wave", "units": "", "kind": "wave", "section": "maps", "description": "made-up test pattern"}

# a curve per output, the whole run in one float32 file (time first)
prof = np.array([np.exp(-t / 80.0) * r ** -1.5 * (1 + 0.3 * np.sin(r - 0.1 * t)) for t in times])
write("profile/data.bin", prof, np.float32)
quantities["profile"] = {"dims": ["time", "r"], "layout": "whole", "dtype": "float32", "path": "profile/data.bin",
                         "steps": steps, "stats": stats(prof), "label": "profile", "units": "", "kind": "profile",
                         "section": "profiles", "description": "made-up radial profile"}

# one number per output
energy = 1000.0 * (times / 40.0) ** 2 * np.exp(-times / 40.0)
write("energy/data.bin", energy, np.float32)
quantities["energy"] = {"dims": ["time"], "layout": "whole", "dtype": "float32", "path": "energy/data.bin",
                        "steps": steps, "stats": stats(energy[:, None]), "label": "energy", "units": "", "kind": "energy",
                        "section": "time series", "description": "made-up rise and decay"}

manifest = {
    "format": "apt-vis/1", "run": RUN, "source": "made up by make_example_data.py",
    "updated": datetime.datetime.now().isoformat(timespec="seconds"),
    "conf": {"Bp": 1000.0}, "conf_all": {"Bp": 1000.0},
    "steps": steps, "times": [float(t) for t in times],
    "coords": {"r": {"values": r.tolist(), "label": "r", "units": "", "scale": "log"},
               "theta": {"values": theta.tolist(), "label": "θ", "units": "rad"}},
    "geometry": {"spherical": {"r": "r", "theta": "theta"}},
    "quantities": quantities,
    "expressions": {},
}
os.makedirs(root, exist_ok=True)
with open(os.path.join(root, "manifest.json"), "w", encoding="utf-8") as f:   # the manifest last (the format's rule)
    json.dump(manifest, f, ensure_ascii=False)
index = os.path.join(STORE, "index.json")
runs = json.load(open(index, encoding="utf-8")).get("runs", []) if os.path.exists(index) else []
with open(index, "w", encoding="utf-8") as f:
    json.dump({"format": "apt-vis/1", "runs": sorted(set(runs) | {RUN})}, f)
print(f"wrote {root} ({len(quantities)} quantities, {len(steps)} outputs) and {index}")
