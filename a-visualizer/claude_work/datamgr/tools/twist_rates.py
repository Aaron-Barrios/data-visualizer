"""Per-line twist rates and e-folding times (Faraday per flux tube: d(twist)/dt = drive + dV/dPsi).

Wiki derivations/twist-evolution-faraday; Beloborodov 2009 Eq. 28. Psi = Bp / r_max on ai_functions._L_GRID.
    meas   = d(twist_angle)/dt                      boxcar-averaged over RATE_WINDOW in time
    volt   = dV/dPsi of line_voltage across lines   boxcar-averaged over RATE_WINDOW (two-stream noise in V)
    drive  = -d(drive_twist)/dt                     signed like the measured twist (negative for positive twist_omega)
    tau_m  = -twist / meas,  tau_v = -twist / volt
V starts at the first cell row, so a footpoint layer inside the first cell is not in dV/dPsi.
Computed over all settled outputs (so the derivative and the window are the same however the steps are asked
for) and memoised. (Ported from visualizer/recorder/quantities.py _rates, 2026-10-07.)
"""
import numpy as np

RATE_WINDOW = 5.0
_MEMO = {}


def _boxcar(a, t, W):
    out = np.full_like(a, np.nan)
    for k in range(len(t)):
        with np.errstate(all="ignore"):
            out[k] = np.nanmean(a[np.abs(t - t[k]) <= W / 2], axis=0)
    return out


def twist_rates(data, steps):
    """{meas, volt, drive, tau_m, tau_v}: arrays (len(steps), r_max) over `steps` (a subset of the settled outputs)."""
    from lib.ai_functions import _L_GRID, analytic_twist, line_values
    from ..runs import settled_steps

    allsteps = sorted(set(settled_steps(data)) | {int(s) for s in steps})
    key = (data._path, tuple(allsteps))
    if key not in _MEMO:
        t, dphi, _, _ = line_values(data, "twist", _L_GRID, steps=allsteps, progress=False)
        _, V, _, _ = line_values(data, "voltage", _L_GRID, steps=allsteps, progress=False)
        t = np.asarray(t, dtype=float)
        psi = float(data._conf["Bp"]) / _L_GRID
        meas = _boxcar(np.gradient(dphi, t, axis=0), t, RATE_WINDOW)
        volt = _boxcar(np.gradient(V, psi, axis=1), t, RATE_WINDOW)
        drive = -np.gradient(analytic_twist(data, t, _L_GRID, full=True), t, axis=0)
        with np.errstate(divide="ignore", invalid="ignore"):
            tau_m, tau_v = -dphi / meas, -dphi / volt
        _MEMO.clear()
        _MEMO[key] = {"steps": allsteps, "meas": meas, "volt": volt, "drive": drive, "tau_m": tau_m, "tau_v": tau_v}
    r = _MEMO[key]
    idx = [r["steps"].index(int(s)) for s in steps]
    return {k: r[k][idx] for k in ("meas", "volt", "drive", "tau_m", "tau_v")}
