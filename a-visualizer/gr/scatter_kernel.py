#!/usr/bin/env python3
"""
scatter_kernel.py -- the Sgr A* interstellar-scattering kernels for the RT page's "Sgr A* scattering" option.

The kernel is ehtim's ensemble-average scattering kernel (ScatteringModel(), the dipole model of Johnson et al.
2018 for Sgr A*: 1.380 x 0.703 mas at 1 cm, PA 81.9 deg, lambda^2 scaling; 23.4 x 11.9 uas at 230 GHz).  It is
written as the FFT multiplier the browser applies (rt.js, ProcSource): one float32 array [ky][kx] in numpy's
fftfreq order for an image stored [y = beta][x = alpha], one per (pixel size, frequency) of the exported datasets.

Sky orientation: position angle 0 with north up and east to the left, as ehtim shows them:
x_east = -alpha, y_north = beta, so a grid frequency
k_alpha (cycles per pixel) is the baseline u_east = -k_alpha / psize and k_beta is v_north = k_beta / psize.

Only frequencies >= 10 GHz are considered (at MHz the lambda^2 kernel is degrees wide), and a kernel about as wide
as the field (86 GHz: ~150 x 85 uas in a ~300 uas field) is listed with the reason but not written: the periodic
FFT would wrap it round the image.
Each kernel is checked against ehtim's own Ensemble_Average_Blur on an off-center, elongated test image laid out
as ehtim wants it (flipud of the viewer's array; ehtim's result is moved back by the one pixel its convolution
displaces it on an even grid); the script stops if they differ by more than 1e-6 of the peak or the centroid moves
by 0.01 pixel or more.

Usage (a Python with ehtim, e.g. $RT_PROJECT/.venv-ehtim; reads ../visualizer/data/rt_index.json; seconds):
    python scatter_kernel.py
Writes ../visualizer/data/rt_scatter/{index.json, <freq>_n<npix>_p<psize>.bin}.  Rerun after export_rt.py adds
a camera or frequency.
"""
import json
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "visualizer", "data")
OUT = os.path.join(DATA, "rt_scatter")
C_CM = 2.99792458e10
UAS = math.pi / 180 / 3600e6
F_MIN = 10e9


def multiplier(sm, n, psize_rad, hz):
    k = np.fft.fftfreq(n)                                    # cycles per pixel
    ka, kb = np.meshgrid(k, k)                               # [ky][kx]: kb along rows (beta), ka along columns (alpha)
    u, v = -ka / psize_rad, kb / psize_rad                   # baselines in wavelengths, east and north
    return np.asarray(sm.Ensemble_Average_Kernel_Visibility(u, v, C_CM / hz), dtype=np.float64)


def apply(a, m):
    return np.real(np.fft.ifft2(np.fft.fft2(a) * m))


def check(eh, sm, n, psize_rad, hz, m):
    """Our multiplier on the viewer's [beta][alpha] array against ehtim's blur of the same image."""
    y, x = np.mgrid[0:n, 0:n]
    a = np.exp(-0.5 * (((x - 0.62 * n) / (0.02 * n)) ** 2 + ((y - 0.41 * n) / (0.006 * n)) ** 2))   # alpha > 0, beta < 0
    a += 0.5 * np.exp(-0.5 * (((x - 0.45 * n) / (0.004 * n)) ** 2 + ((y - 0.55 * n) / (0.015 * n)) ** 2))
    ours = apply(a, m)
    E = np.flipud(a)                                         # ehtim: row 0 = north (beta max), column 0 = east (alpha min)
    im = eh.image.Image(E, psize_rad, 17.761122472, -29.007810556, rf=hz, source="SgrA", mjd=57849)
    theirs = np.flipud(sm.Ensemble_Average_Blur(im).imvec.reshape(n, n))
    # ehtim's Wrapped_Convolve displaces its result by one pixel on an even grid (one row toward south, one column
    # toward alpha > 0, in the viewer's layout): undo that.  Our multiplier is real and even, so it keeps the centroid.
    err = float(np.abs(ours - np.roll(theirs, (1, -1), (0, 1))).max() / ours.max())
    cen = lambda z: np.array([(z * x).sum(), (z * y).sum()]) / z.sum()
    shift = float(np.abs(cen(ours) - cen(a)).max())   # px; ~4e-3 from the kernel's wings wrapping round the grid
    return err, shift


def moments(m, n, psize_rad):
    """FWHM major, minor (uas) and the major axis' PA east of north of the kernel's image (a point source)."""
    a = np.zeros((n, n)); a[n // 2, n // 2] = 1.0
    k = apply(a, m)
    k = np.clip(k, 0, None); k /= k.sum()
    c = (np.arange(n) - n // 2) * psize_rad
    E, N = np.meshgrid(-c, c)                                # east = -alpha (columns), north = beta (rows)
    cov = np.array([[(k * E * E).sum(), (k * E * N).sum()], [(k * E * N).sum(), (k * N * N).sum()]])
    ev, vec = np.linalg.eigh(cov)
    f = 2 * math.sqrt(2 * math.log(2)) / UAS
    pa = math.degrees(math.atan2(vec[0, 1], vec[1, 1])) % 180
    return f * math.sqrt(ev[1]), f * math.sqrt(ev[0]), pa


def main():
    import ehtim as eh
    idx = json.load(open(os.path.join(DATA, "rt_index.json")))
    want = {}
    for d in idx["datasets"]:
        cam = d.get("camera")
        if not cam:
            continue
        m = json.load(open(os.path.join(DATA, d["name"], "manifest.json")))
        psize_uas = 2 * cam["fov_rg"] * m["rt"]["rg_uas"] / cam["npix"]
        for fk, f in d["freqs"].items():
            if f["hz"] >= F_MIN:
                want[(fk, cam["npix"], round(psize_uas, 6))] = f["hz"]
    os.makedirs(OUT, exist_ok=True)
    sm = eh.scattering.ScatteringModel()
    out = []
    for (fk, n, ps), hz in sorted(want.items()):
        prad = ps * UAS
        m = multiplier(sm, n, prad, hz)
        err, shift = check(eh, sm, n, prad, hz, m)
        if err > 1e-6:
            sys.exit(f"{fk} n{n} p{ps}: our multiplier differs from ehtim's blur by {err:.2e} of the peak")
        maj, mn, pa = moments(m, n, prad)
        if shift > 1e-2:                         # the kernel about as wide as the field: it wraps round the grid
            out.append({"freq": fk, "hz": hz, "npix": n, "psize_uas": ps, "file": None, "maj_uas": round(maj, 1),
                        "min_uas": round(mn, 1), "pa_deg": round(pa, 1), "centroid_px": shift,
                        "why": f"the kernel (~{maj:.0f} x {mn:.0f} µas) is about as wide as the field "
                               f"({n * ps:.0f} µas): it would wrap round the image"})
            print(f"{fk} n{n} p{ps}: not written, kernel ~{maj:.0f} x {mn:.0f} uas against a {n * ps:.0f} uas field "
                  f"(centroid of the test image moved {shift:.1f} px by the wrap)")
            continue
        name = f"{fk}_n{n}_p{ps:.6f}.bin"
        data, path = m.astype("<f4").tobytes(), os.path.join(OUT, name)
        if not (os.path.exists(path) and open(path, "rb").read() == data):   # unchanged kernels are left alone
            with open(path + ".tmp", "wb") as f:
                f.write(data)
            os.replace(path + ".tmp", path)
        out.append({"freq": fk, "hz": hz, "npix": n, "psize_uas": ps, "file": name, "maj_uas": round(maj, 2),
                    "min_uas": round(mn, 2), "pa_deg": round(pa, 1), "check": err, "centroid_px": shift})
        print(f"{name}: {maj:.1f} x {mn:.1f} uas, PA {pa:.1f} deg; against ehtim's blur {err:.1e} of the peak, "
              f"centroid moved {shift:.1e} px")
    ip = os.path.join(OUT, "index.json")                  # atomically: the page may be reading it
    with open(ip + ".tmp", "w") as f:
        json.dump({"model": "ehtim ScatteringModel() ensemble average (dipole; Johnson et al. 2018)",
                   "orientation": "PA 0: north up (beta), east left (-alpha)", "kernels": out}, f, indent=1)
    os.replace(ip + ".tmp", ip)


if __name__ == "__main__":
    sys.exit(main())
