"""Profiles along individual field lines, at one output.

Lines are traced as Psi contours through their footpoint (Useful_functions.compute_vertices, the same as
draw_field_line), oriented north -> south footpoint, resampled to N points uniform in arc length (s_norm =
s/s_max). One pass gives E_par, the potential phi(s) = int E_par dl, j_par/B, r sin(theta) B_phi and |B|; it is
memoised per output, so methods asking for different profiles of the same output share it.
(Ported from visualizer/recorder/quantities.py _along_all, 2026-10-06, which did all outputs at once.)
"""
import numpy as np

from ..axes import AXES

_MEMO = {}


def along_profiles(data, rmax=None, n=None):
    """{epar, phi, jpar_over_B, I_enc, Bmag}: arrays (len(rmax), n) at data's loaded output; NaN where a line
    is not closed (both ends on the star) or could not be traced."""
    from scipy.interpolate import RegularGridInterpolator
    from Useful_functions import compute_vertices, r_max_to_th_foot
    from lib.ai_functions import _view

    rmax = tuple(AXES["r_max"].values_for() if rmax is None else rmax)   # all 104 lines (2026-10-13; was r_max_line)
    n = int(n or len(AXES["s_norm"].values_for()))
    step = data._current_fld_step
    key = (data._path, step, rmax, n)
    if key in _MEMO:
        return _MEMO[key]
    v = _view(data)                                     # private data object, exact cell positions
    v.load_fld(step)
    th_grid, r_grid = v._theta, v._r
    names = ("epar", "phi", "jpar_over_B", "I_enc", "Bmag")
    out = {k: np.full((len(rmax), n), np.nan) for k in names}
    B1, B2, B3, E1, E2, E3, J1, J2, J3 = v.B1, v.B2, v.B3, v.E1, v.E2, v.E3, v.J1, v.J2, v.J3
    Bmag = np.sqrt(B1**2 + B2**2 + B3**2) + 1e-30
    fields = {"epar": (E1 * B1 + E2 * B2 + E3 * B3) / Bmag,
              "jpar_over_B": (J1 * B1 + J2 * B2 + J3 * B3) / Bmag**2,
              "I_enc": v._rv * np.sin(v._thetav) * B3,
              "Bmag": Bmag,
              "Bpol": np.hypot(B1, B2) + 1e-30}
    interp = {k: RegularGridInterpolator((th_grid, r_grid), f, bounds_error=False, fill_value=np.nan)
              for k, f in fields.items()}
    for j, vt in enumerate(compute_vertices(v, r_max_to_th_foot(np.array(rmax)))):
        if vt is None or len(vt) < 3:
            continue
        x, z = vt[:, 0], vt[:, 1]
        r, th = np.hypot(x, z), np.arctan2(x, z)
        if th[0] > th[-1]:                              # orient north -> south
            r, th = r[::-1], th[::-1]
        if r[0] > 1.1 or r[-1] > 1.1:                   # not a closed line
            continue
        seg = np.hypot(np.diff(r * np.sin(th)), np.diff(r * np.cos(th)))
        sa = np.concatenate(([0.0], np.cumsum(seg)))
        st = np.linspace(0.0, sa[-1], n)
        rr, tt = np.interp(st, sa, r), np.interp(st, sa, th)
        # footpoints sit at r = 1, just below the first grid point (r = 1.002): clamp to the grid
        pts = np.column_stack((np.clip(tt, th_grid[0], th_grid[-1]), np.clip(rr, r_grid[0], r_grid[-1])))
        vals = {k: f(pts) for k, f in interp.items()}
        g = vals["epar"] * vals["Bmag"] / vals["Bpol"]  # E_par per unit poloidal length (dl = ds |B|/|B_pol|)
        phi = np.concatenate(([0.0], np.cumsum(0.5 * (g[1:] + g[:-1]) * np.diff(st))))
        out["epar"][j], out["phi"][j] = vals["epar"], phi
        out["jpar_over_B"][j], out["I_enc"][j], out["Bmag"][j] = vals["jpar_over_B"], vals["I_enc"], vals["Bmag"]
    _MEMO.clear()
    _MEMO[key] = out
    return out
