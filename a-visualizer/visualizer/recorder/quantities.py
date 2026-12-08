"""quantities.py — recipes: what the recorder can store. Add a quantity here, then list it in record.yml.

Every quantity has (human 2026-10-01: easy, readable names to find a datatype by):
    label    readable name shown in the viewer ("B_φ/B", "twist angle (measured)", ...)
    section  where the viewer lists it: maps · along field lines · along the surface · volume integrals · raw fields
    kind     what its values are, i.e. which y axis it can share ("twist angle", "current", "energy", ...)

Two kinds of recipe (see ../FORMAT.md):

    @per_step("Psi", label="Ψ (flux function)", section="maps")
    def psi(data):                  # data = DataSph already loaded at the step (like a fld_val lambda)
        return data.flux            # -> array with the declared dims

    @series("line_current", label="current", section="along field lines")
    def line_current(data, steps):  # whole run at once (reuses claude_work caches)
        return dict(dims=("time", "r_max"), values=I, coords={"r_max": RMAX_COORD})

Raw dump fields (B1, E2, num_e, ... any dataset in fld.*.h5) need no recipe: name them in record.yml.
Bump `version` when a recipe's output changes; the recorder then re-records that quantity.
"""
import os
import sys

import h5py
import numpy as np

CLAUDE_WORK = "/data/personal/Nicholas_Rackers/claude_work"
APERTURE_PLOTTING = "/data/personal/Nicholas_Rackers/Aperture_plotting"
SHARED_ENERGY_CACHE = os.path.join(CLAUDE_WORK, "scratch", "_shared", "energy_cache")
for p in (APERTURE_PLOTTING, CLAUDE_WORK):
    if p not in sys.path:
        sys.path.insert(0, p)


class Recipe:
    def __init__(self, name, kind, fn, dims=None, label=None, units="", dtype="float16", version=1,
                 section="", vkind=None, description=""):
        self.name, self.kind, self.fn = name, kind, fn
        self.dims = tuple(dims) if dims else None
        self.label, self.units, self.dtype = label or name, units, dtype
        self.version, self.section, self.vkind = version, section, vkind or (label or name)
        self.description = description or (fn.__doc__ or "").strip()

    def meta(self):
        return {"label": self.label, "units": self.units, "version": self.version, "section": self.section,
                "kind": self.vkind, "recipe": f"{self.kind}:{self.name}", "description": self.description}


RECIPES = {}


def per_step(name, dims=("theta", "r"), label=None, units="", dtype="float16", version=1, section="maps", kind=None):
    def deco(fn):
        RECIPES[name] = Recipe(name, "per_step", fn, dims, label, units, dtype, version, section, kind)
        return fn
    return deco


def series(name, label=None, units="", version=1, section="", kind=None):
    def deco(fn):
        RECIPES[name] = Recipe(name, "series", fn, None, label, units, "float32", version, section, kind)
        return fn
    return deco


# ---------------------------------------------------------------------------------------------
# raw dump fields (no recipe needed)
# ---------------------------------------------------------------------------------------------

FIELD_LABELS = {"B1": "B_r", "B2": "B_θ", "B3": "B_φ", "E1": "E_r", "E2": "E_θ", "E3": "E_φ",
                "J1": "J_r", "J2": "J_θ", "J3": "J_φ", "Rho_e": "ρ_e", "Rho_p": "ρ_p",
                "Rho_total": "ρ", "num_e": "n_e", "num_p": "n_p"}


def raw_field(key):
    """Recipe for a dataset read straight from fld.*.h5 (any 2D key)."""
    lab = FIELD_LABELS.get(key, key)
    return Recipe(key, "field", lambda data: getattr(data, key), ("theta", "r"), lab, "", "float16", 1,
                  "raw fields", lab, f"fld.*.h5 dataset {key}")


def get(name, field_keys=()):
    if name in RECIPES:
        return RECIPES[name]
    if name in field_keys:
        return raw_field(name)
    raise KeyError(f"'{name}' is neither a recipe ({sorted(RECIPES)}) nor a dump field")


# ---------------------------------------------------------------------------------------------
# maps (per step)
# ---------------------------------------------------------------------------------------------

@per_step("Psi", label="Ψ (flux function)", kind="Ψ")
def psi(data):
    """Flux function Psi = cumsum_theta(B_r r^2 sin(theta) dtheta) from the north pole, the same array
    draw_field_line contours (DataSph `flux`). Field line with apex r_max: Psi = Psi(theta_foot, r=1)."""
    return data.flux


@per_step("Epar_over_B", label="E∥/B", kind="E∥/B")
def epar_over_b(data):
    """E_par / B = (E.B) / (|B| B), exactly the notebook's Epar_B (no_pair_analysis.ipynb cell 4)."""
    B2 = data.B1**2 + data.B2**2 + data.B3**2
    return (data.E1 * data.B1 + data.E2 * data.B2 + data.E3 * data.B3) / (np.sqrt(B2 + 1e-10) * np.sqrt(B2))


@per_step("Bphi_over_B", label="B_φ/B", kind="B_φ/B")
def bphi_over_b(data):
    """B_phi / |B|, the same as the viewer expression "B3 / sqrt(B1^2 + B2^2 + B3^2)". Stored (2026-10-05)
    because as an expression the browser downloads B1, B2 and B3 for every frame: 3x the bytes over the
    port forward. The stored quantity wins over the expression of the same name, so desktops are unchanged."""
    return data.B3 / np.sqrt(data.B1**2 + data.B2**2 + data.B3**2)


@per_step("number_density", label="number density", kind="number density")
def number_density(data):
    """e± number density as plotted in the notebook: (-Rho_e + Rho_p) r^3 sin(theta) + 1e-10
    (no_pair_analysis.ipynb cell 4 `number_density`; r^3 sin(theta) scaling and the 1e-10 offset kept)."""
    return (-data.Rho_e + data.Rho_p) * data._rv**3 * np.sin(data._thetav) + 1e-10


# ---------------------------------------------------------------------------------------------
# along field lines (whole run, reuse claude_work caches)
# ---------------------------------------------------------------------------------------------

def _rmax_coord():
    from lib.ai_functions import _L_GRID
    return {"values": _L_GRID, "label": "r_max", "units": "R_*", "scale": "log",
            "alt": {"theta_foot": {"values": np.degrees(np.arcsin(np.sqrt(1.0 / _L_GRID))),
                                   "label": "θ_foot", "units": "deg"}}}


@series("line_current", label="current (r sinθ B_φ)", section="along field lines", kind="current")
def line_current(data, steps):
    """Line-averaged r sin(theta) B_phi (= I_enc/2pi) per field line (ai_functions.line_currents, the
    current_time / current_vs_rmax plotters; cached in claude_work/cache/line_current/), r_max 1.02-30."""
    from lib.ai_functions import _L_GRID, line_currents
    _, I = line_currents(data, r_max=_L_GRID, steps=steps, progress=False)
    return dict(dims=("time", "r_max"), values=I, coords={"r_max": _rmax_coord()})


@series("twist_angle", label="twist angle (measured)", units="rad", section="along field lines", kind="twist angle")
def twist_angle(data, steps):
    """Field-line twist angle, full north->south line, signed (ai_functions.twist_angles = the solid
    lines of twist_time; coarea method, cached in claude_work/cache/twist_angle/)."""
    from lib.ai_functions import _L_GRID, twist_angles
    _, dphi = twist_angles(data, r_max=_L_GRID, steps=steps, progress=False)
    return dict(dims=("time", "r_max"), values=dphi, coords={"r_max": _rmax_coord()})


@series("line_voltage", label="voltage (∫E∥ dl)", section="along field lines", kind="voltage")
def line_voltage(data, steps):
    """Field-line voltage V = int E_par dl along the full north->south line, signed, with the true line
    element dl = ds |B|/|B_pol| — the no_pair_analysis notebook's fieldline_time(q="voltage") (cell 11) and
    the 2026-10-05 no-pair-1 check (ai_functions.line_values "voltage", cached in claude_work/cache/fieldline/).
    Not the notebook's older cell-13 loop, which integrated over the poloidal arc length (todo: compute_voltages bug)."""
    from lib.ai_functions import _L_GRID, line_values
    _, V, _, _ = line_values(data, "voltage", _L_GRID, steps=steps, progress=False)
    return dict(dims=("time", "r_max"), values=V, coords={"r_max": _rmax_coord()})


@series("drive_twist", label="twist angle (drive)", units="rad", section="along field lines", kind="twist angle")
def drive_twist(data, steps):
    """Twist the surface drive imposes by time t (ai_functions.analytic_twist = the dashed lines of
    twist_time; band and ramps from the run's config, full N-S factor 2)."""
    from lib.ai_functions import _L_GRID, _step_times, analytic_twist
    return dict(dims=("time", "r_max"), values=analytic_twist(data, _step_times(data, steps), _L_GRID, full=True),
                coords={"r_max": _rmax_coord()})


# per-line twist rates (2026-10-07): Faraday per flux tube, d(twist)/dt = drive + dV/dPsi
# (wiki derivations/twist-evolution-faraday; Beloborodov 2009 Eq. 28). Psi = Bp / r_max. The measured rate
# and dV/dPsi are both averaged over RATE_WINDOW in time (two-stream noise in V). The drive enters with the
# sign opposite to analytic_twist: the measured north->south twist is negative for positive twist_omega.
# V starts at the first cell row, so a footpoint layer inside the first cell is not in dV/dPsi.
RATE_WINDOW = 5.0
_RATES_MEMO = {}


def _boxcar(a, t, W):
    out = np.full_like(a, np.nan)
    for k in range(len(t)):
        with np.errstate(all="ignore"):
            out[k] = np.nanmean(a[np.abs(t - t[k]) <= W / 2], axis=0)
    return out


def _rates(data, steps):
    key = (data._path, tuple(steps))
    if key in _RATES_MEMO:
        return _RATES_MEMO[key]
    from lib.ai_functions import _L_GRID, analytic_twist, line_values
    t, dphi, _, _ = line_values(data, "twist", _L_GRID, steps=steps, progress=False)
    _, V, _, _ = line_values(data, "voltage", _L_GRID, steps=steps, progress=False)
    t = np.asarray(t, dtype=float)
    psi = float(data._conf["Bp"]) / _L_GRID
    meas = _boxcar(np.gradient(dphi, t, axis=0), t, RATE_WINDOW)
    volt = _boxcar(np.gradient(V, psi, axis=1), t, RATE_WINDOW)
    drive = -np.gradient(analytic_twist(data, t, _L_GRID, full=True), t, axis=0)
    with np.errstate(divide="ignore", invalid="ignore"):
        tau_m, tau_v = -dphi / meas, -dphi / volt
    out = {k: v.astype(np.float32) for k, v in
           dict(meas=meas, volt=volt, drive=drive, tau_m=tau_m, tau_v=tau_v).items()}
    _RATES_MEMO.clear()
    _RATES_MEMO[key] = out
    return out


def _rate_series(name, doc):
    def fn(data, steps):
        return dict(dims=("time", "r_max"), values=_rates(data, steps)[name], coords={"r_max": _rmax_coord()})
    fn.__doc__ = doc
    return fn


series("twist_rate", label="dΔφ/dt (measured)", units="rad / t", section="along field lines",
       kind="twist rate")(_rate_series(
           "meas", f"Time derivative of twist_angle per line, averaged over {RATE_WINDOW} time units."))
series("twist_rate_voltage", label="∂V/∂Ψ (voltage-predicted dΔφ/dt)", units="rad / t",
       section="along field lines", kind="twist rate")(_rate_series(
           "volt", f"Gradient of line_voltage across lines, dV/dPsi with Psi = Bp/r_max, averaged over "
                   f"{RATE_WINDOW} time units. With the drive off, Faraday says this equals twist_rate "
                   "if V holds all of E_par along the line."))
series("twist_rate_drive", label="drive rate (footpoint rotation)", units="rad / t", section="along field lines",
       kind="twist rate")(_rate_series(
           "drive", "Rate the surface drive adds twist (minus the time derivative of drive_twist, signed like "
                    "the measured twist). Faraday: twist_rate = twist_rate_drive + twist_rate_voltage."))
series("untwist_time_line", label="τ = −Δφ / (dΔφ/dt) per line (measured)", section="along field lines",
       kind="time")(_rate_series(
           "tau_m", "Measured e-folding time of each line's twist (negative = twist growing)."))
series("untwist_time_line_voltage", label="τ_V = −Δφ / (∂V/∂Ψ) per line", section="along field lines",
       kind="time")(_rate_series(
           "tau_v", "e-folding time of each line's twist predicted by its voltage gradient alone."))


# ---------------------------------------------------------------------------------------------
# profiles ALONG individual field lines (2026-10-06): dims (time, r_max_line, s_norm)
# ---------------------------------------------------------------------------------------------
# For the double-layer comparison on no-pair-physics.md: E_par, the potential phi(s) = int E_par dl,
# j_par/B (B06: constant along a line if j follows B; Carlqvist: j constant instead), the enclosed
# current r sin(theta) B_phi, and |B| (to form Carlqvist-style E_par/B shapes in the viewer).
# Lines are traced as Psi contours through their footpoint (Useful_functions.compute_vertices, the
# same as draw_field_line), oriented north -> south footpoint, resampled to ALONG_NS points uniform in
# arc length; s_norm = s/s_max. One pass computes all five; the recipes share it (_ALONG_MEMO).

ALONG_RMAX = (1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 8.0)
ALONG_NS = 200
_ALONG_MEMO = {}


def _along_coords():
    rm = np.array(ALONG_RMAX)
    line = {"values": rm, "label": "r_max (line)", "units": "R_*",
            "alt": {"theta_foot": {"values": np.degrees(np.arcsin(np.sqrt(1.0 / rm))),
                                   "label": "θ_foot", "units": "deg"}}}
    s = {"values": np.linspace(0.0, 1.0, ALONG_NS), "label": "s/s_max (N→S)", "units": ""}
    return {"r_max_line": line, "s_norm": s}


def _along_all(data, steps):
    key = (data._path, tuple(steps))
    if key in _ALONG_MEMO:
        return _ALONG_MEMO[key]
    from scipy.interpolate import RegularGridInterpolator
    from Useful_functions import compute_vertices, r_max_to_th_foot
    from lib.ai_functions import _view
    v = _view(data)                                   # private data object, exact cell positions
    th_grid, r_grid = v._theta, v._r
    th_foots = r_max_to_th_foot(np.array(ALONG_RMAX))
    names = ("epar", "phi", "jpar_over_B", "I_enc", "Bmag")
    out = {n: np.full((len(steps), len(ALONG_RMAX), ALONG_NS), np.nan, dtype=np.float32) for n in names}
    for k, s in enumerate(steps):
        v.load_fld(s)
        B1, B2, B3 = v.B1, v.B2, v.B3
        E1, E2, E3 = v.E1, v.E2, v.E3
        J1, J2, J3 = v.J1, v.J2, v.J3
        Bmag = np.sqrt(B1**2 + B2**2 + B3**2) + 1e-30
        fields = {"epar": (E1 * B1 + E2 * B2 + E3 * B3) / Bmag,
                  "jpar_over_B": (J1 * B1 + J2 * B2 + J3 * B3) / Bmag**2,
                  "I_enc": v._rv * np.sin(v._thetav) * B3,
                  "Bmag": Bmag,
                  "Bpol": np.hypot(B1, B2) + 1e-30}
        interp = {n: RegularGridInterpolator((th_grid, r_grid), f, bounds_error=False, fill_value=np.nan)
                  for n, f in fields.items()}
        verts = compute_vertices(v, th_foots)
        for j, vt in enumerate(verts):
            if vt is None or len(vt) < 3:
                continue
            x, z = vt[:, 0], vt[:, 1]
            r = np.hypot(x, z)
            th = np.arctan2(x, z)
            if th[0] > th[-1]:                        # orient north -> south
                r, th = r[::-1], th[::-1]
            if r[0] > 1.1 or r[-1] > 1.1:             # not a closed line (both ends on the star)
                continue
            seg = np.hypot(np.diff(r * np.sin(th)), np.diff(r * np.cos(th)))
            sa = np.concatenate(([0.0], np.cumsum(seg)))
            st = np.linspace(0.0, sa[-1], ALONG_NS)
            rr, tt = np.interp(st, sa, r), np.interp(st, sa, th)
            # footpoints sit at r = 1, just below the first grid point (r = 1.002): clamp to the grid
            pts = np.column_stack((np.clip(tt, th_grid[0], th_grid[-1]), np.clip(rr, r_grid[0], r_grid[-1])))
            vals = {n: f(pts) for n, f in interp.items()}
            dl = vals["Bmag"] / vals["Bpol"]          # 3D length per unit poloidal length
            g = vals["epar"] * dl
            phi = np.concatenate(([0.0], np.cumsum(0.5 * (g[1:] + g[:-1]) * np.diff(st))))
            out["epar"][k, j], out["phi"][k, j] = vals["epar"], phi
            out["jpar_over_B"][k, j], out["I_enc"][k, j] = vals["jpar_over_B"], vals["I_enc"]
            out["Bmag"][k, j] = vals["Bmag"]
    _ALONG_MEMO.clear()
    _ALONG_MEMO[key] = out
    return out


_ALONG_DOC = {
    "epar": "E_par = E.B/|B| sampled along the line (signed; north footpoint at s/s_max = 0).",
    "phi": "Potential gained from the north footpoint, int_0^s E_par dl along the 3D line "
           "(dl = ds |B|/|B_pol|); its value at s/s_max = 1 is the line voltage V (line_voltage).",
    "jpar_over_B": "j_par/B = (J.B)/|B|^2 along the line: constant along the line if j follows B (B06); "
                   "Carlqvist's flat double layer has constant j instead.",
    "I_enc": "r sin(theta) B_phi along the line = enclosed poloidal current / 2pi (constant along the line "
             "where the current is field-aligned).",
    "Bmag": "|B| along the line (to rescale profiles by B in the viewer, e.g. E_par/B).",
}


def _along(name):
    def fn(data, steps):
        return dict(dims=("time", "r_max_line", "s_norm"), values=_along_all(data, steps)[name],
                    coords=_along_coords())
    fn.__doc__ = _ALONG_DOC[name] + (f" Lines r_max = {ALONG_RMAX}, {ALONG_NS} points, Psi contours "
                                     "through the footpoint (draw_field_line).")
    return fn


series("epar_along", label="E∥ along the line", section="along one field line", kind="E∥")(
    _along("epar"))
series("phi_along", label="potential ∫E∥ dl (from N footpoint)", section="along one field line",
       kind="potential")(_along("phi"))
series("jpar_over_B_along", label="j∥/B along the line", section="along one field line",
       kind="j∥/B")(_along("jpar_over_B"))
series("I_along", label="r sinθ B_φ along the line (I_enc/2π)", section="along one field line",
       kind="current")(_along("I_enc"))
series("B_along", label="|B| along the line", section="along one field line", kind="|B|")(
    _along("Bmag"))


# ---------------------------------------------------------------------------------------------
# untwisting energetics from the field-line quantities (2026-10-07): dims (time,)
# ---------------------------------------------------------------------------------------------
# Beloborodov 2009 Eqs. 19-21 in code units (Heaviside-Lorentz, c = 1), tube by tube: a thin flux tube
# between Psi and Psi + dPsi carries current dI_enc (I_enc = 2 pi r sin(th) B_phi) across its voltage V
# (= int E_par dl footpoint to footpoint), so it dissipates V dI_enc.
#   E_tw  = int B_phi^2/2 dV = pi int I_line dphi dPsi       (I_line = r sin(th) B_phi, constant along a line)
#   P_ohm = -int V dI_enc = -2 pi int V (dI_line/dPsi) dPsi   (predicted dE_tw/dt from the voltage alone)
#   tau   = E_tw / (-P_ohm)                                    (untwisting time implied by the voltage)
# Lines: ai_functions._L_GRID (r_max 1.02-30), Psi = Bp / r_max. NaN lines (open / off-grid) dropped.
# The line voltage starts at the first cell row (r = 1.002): a footpoint sheath inside the first cell
# is not in V (2026-10-01 budget: b19's post-drive untwisting went through that layer).

_ENERGETICS_MEMO = {}


def _energetics(data, steps):
    key = (data._path, tuple(steps))
    if key in _ENERGETICS_MEMO:
        return _ENERGETICS_MEMO[key]
    from lib.ai_functions import _L_GRID, _step_times, line_values
    Bp = float(data._conf["Bp"])
    t, I, _, _ = line_values(data, "current", _L_GRID, steps=steps, progress=False)
    _, dphi, _, _ = line_values(data, "twist", _L_GRID, steps=steps, progress=False)
    _, V, _, _ = line_values(data, "voltage", _L_GRID, steps=steps, progress=False)
    psi = Bp / _L_GRID                                   # decreasing with r_max
    order = np.argsort(psi)
    psi, I, dphi, V = psi[order], I[:, order], dphi[:, order], V[:, order]
    E, P = np.full(len(steps), np.nan), np.full(len(steps), np.nan)
    trap = getattr(np, "trapezoid", None) or np.trapz
    for k in range(len(steps)):
        ok = np.isfinite(I[k]) & np.isfinite(dphi[k]) & np.isfinite(V[k])
        if ok.sum() < 5:
            continue
        p, i_, d_, v_ = psi[ok], I[k, ok], dphi[k, ok], V[k, ok]
        E[k] = np.pi * trap(i_ * d_, p)
        P[k] = -2.0 * np.pi * trap(v_ * np.gradient(i_, p), p)
    dEdt = np.gradient(E, t)
    with np.errstate(divide="ignore", invalid="ignore"):
        tau = E / (-P)
    out = {"E": E.astype(np.float32), "P": P.astype(np.float32), "dEdt": dEdt.astype(np.float32),
           "tau": tau.astype(np.float32)}
    _ENERGETICS_MEMO.clear()
    _ENERGETICS_MEMO[key] = out
    return out


def _energetics_series(name, doc):
    def fn(data, steps):
        return dict(dims=("time",), values=_energetics(data, steps)[name], coords={})
    fn.__doc__ = doc
    return fn


series("twist_energy_lines", label="twist energy E_tw = π∫ I Δφ dΨ", section="volume integrals",
       kind="energy (B_φ²/2)")(_energetics_series(
           "E", "Twist energy int B_phi^2/2 dV built line by line (Beloborodov 2009 Eq. 19 in code units): "
                "pi int I_line dphi dPsi over r_max 1.02-30. Note: integrals.py's twist_energy uses B^2/8pi "
                "and (B^2 - B0^2); this one is B_phi only, HL units (x 1/4pi relative to B^2/8pi)."))
series("twist_energy_rate", label="dE_tw/dt (measured)", section="volume integrals",
       kind="power")(_energetics_series(
           "dEdt", "Time derivative of twist_energy_lines (centred differences): the measured rate."))
series("ohmic_power", label="−∫V dI (voltage-predicted dE_tw/dt)", section="volume integrals",
       kind="power")(_energetics_series(
           "P", "Ohmic power from the line voltages, -int V dI_enc = -2 pi int V dI_line (Beloborodov 2009 "
                "Eq. 21): the rate the measured voltage alone would drain E_tw. Compare with "
                "twist_energy_rate; during the drive the drive also pumps energy in. V misses any "
                "footpoint sheath inside the first cell."))
series("untwist_time", label="τ = E_tw / (−P_ohm)", section="volume integrals",
       kind="time")(_energetics_series(
           "tau", "Untwisting time implied by the line voltage: E_tw / (int V dI_enc). Negative = the "
                  "voltage term adds energy at that time."))


# ---------------------------------------------------------------------------------------------
# along the surface
# ---------------------------------------------------------------------------------------------

@series("Bphi_surface", label="B_φ on surface", section="along the surface", kind="B_φ")
def bphi_surface(data, steps):
    """B_phi at the grid point nearest r = R_* (r index 0, r = 1.002), northern hemisphere, vs footpoint
    colatitude — what surface_points samples (notebook cell 40: r = 1 by default). The surface colatitude
    also carries theta_foot [deg] and the apex radius r_max = 1/sin^2(theta) of the line through it."""
    x1, x2 = np.asarray(data.x1), np.asarray(data.x2)
    theta = np.arctan2(x1[:, 0], x2[:, 0])
    north = theta < np.pi / 2
    vals = []
    for s in steps:
        with h5py.File(os.path.join(data._path, f"fld.{s:05d}.h5"), "r") as f:
            vals.append(f["B3"][:, 0][north])
    th = theta[north]
    coord = {"values": th, "label": "θ (surface)", "units": "rad",
             "alt": {"theta_foot": {"values": np.degrees(th), "label": "θ_foot", "units": "deg"},
                     "r_max": {"values": 1.0 / np.sin(th) ** 2, "label": "r_max", "units": "R_*"}}}
    return dict(dims=("time", "surface_theta"), values=np.array(vals), coords={"surface_theta": coord})


# ---------------------------------------------------------------------------------------------
# volume integrals
# ---------------------------------------------------------------------------------------------

R_OUT = (2.0, 3.0, 5.0, 8.0, 12.0, 20.0, None)        # None = whole grid


@series("twist_energy", label="twist energy", section="volume integrals", kind="energy", version=2)
def twist_energy(data, steps):
    """Volume integral of (B^2 - B0^2)/8pi over R_* < r < r_out — the energy_series plotter's
    "twist_energy" (integrals.integrate_quantities, cached in claude_work/scratch/_shared/energy_cache/).
    r_out = 2, 3, 5, 8, 12, 20 and the whole grid (largest value)."""
    from integrals import integrate_quantities
    allsteps, cols = list(data.fld_steps), []
    r_edge = float(np.exp(data._conf["lower"][0] + data._conf["size"][0]))
    for rm in R_OUT:
        _, vals = integrate_quantities(data, "twist_energy", rmax=rm, cache_dir=SHARED_ENERGY_CACHE, progress=False)
        y = np.asarray(vals["twist_energy"], dtype=float)
        cols.append([y[allsteps.index(s)] for s in steps])
    r_out = [rm if rm is not None else r_edge for rm in R_OUT]
    coord = {"values": r_out, "label": "r_out", "units": "R_*", "scale": "log"}
    return dict(dims=("time", "r_out"), values=np.array(cols).T, coords={"r_out": coord})
