"""Axes: the named coordinates data is stored over. One catalogue, so the same name always means the same
numbers in every method and run (that is what lets the visualizer line quantities up).

    dm.Axis("r_out", [2, 3, 5, 8, 12, 20], label="r_out", units="R_*", scale="log")      # ad hoc axis
    dm.Axis("r_max", values, label="r_max", units="R_*",
            alt={"theta_foot": dm.Alt(lambda r: np.degrees(np.arcsin(r ** -0.5)), "θ_foot", "deg")})

`values` is a list / array, or a function of the run (data) -> array (e.g. read off the grid).
An alternative coordinate (Alt) is computed from the axis values: the data is stored once, over the axis,
and the viewer can show or pick it in either coordinate. Keep it one-to-one (rising or falling), so a
value typed in the alternative coordinate finds one point.

"time" is special: the outputs of the run (added by the cacher; list it in a method's axes only if the
method needs several times at once). "theta" and "r" come from the run's grid.
"""
import hashlib

import numpy as np

from .runs import grid_coords


class Alt:
    """An alternative coordinate of an axis: fn(axis values) -> values of the same length."""

    def __init__(self, fn, label=None, units=""):
        self.fn, self.label, self.units = fn, label, units


class Axis:
    def __init__(self, name, values, label=None, units="", scale="linear", alt=None, doc=""):
        self.name, self.values, self.label, self.units = name, values, label or name, units
        self.scale, self.alt, self.doc = scale, dict(alt or {}), doc

    def values_for(self, data=None):
        v = self.values(data) if callable(self.values) else self.values
        return np.asarray(v, dtype=float)

    def coord(self, data=None):
        """The store's coordinate entry: {values, label, units, scale, alt}."""
        v = self.values_for(data)
        alt = {k: {"values": np.asarray(a.fn(v), dtype=float), "label": a.label or k, "units": a.units}
               for k, a in self.alt.items()}
        return {"values": v, "label": self.label, "units": self.units, "scale": self.scale, "alt": alt or None}

    def key(self):
        """What the axis means (part of a method's version): name, labels, and its numbers when fixed."""
        vals = "run-dependent" if callable(self.values) else hashlib.sha1(np.asarray(self.values, dtype=float).tobytes()).hexdigest()[:12]
        return f"{self.name}|{self.label}|{self.units}|{self.scale}|{vals}|{sorted(self.alt)}"

    def __repr__(self):
        return f"Axis({self.name!r}, label={self.label!r}, units={self.units!r})"


TIME = "time"
GRID = ("theta", "r")
AXES = {}


def add(axis):
    """Put an axis in the catalogue (by its name)."""
    AXES[axis.name] = axis
    return axis


def get(a):
    """An Axis from a catalogue name or an Axis; "time" stays the string "time"."""
    if isinstance(a, Axis) or a == TIME:
        return a
    if a not in AXES:
        raise KeyError(f"no axis '{a}' in the catalogue ({', '.join(sorted(AXES))}); pass a dm.Axis(...) for a new one")
    return AXES[a]


def _theta_foot_deg(r_max):
    return np.degrees(np.arcsin(np.sqrt(1.0 / np.asarray(r_max, dtype=float))))


def _surface_theta(data):
    _, theta = grid_coords(data)
    return theta[theta < np.pi / 2]                     # northern hemisphere


def _r_out(data):
    c = data._conf
    return [2.0, 3.0, 5.0, 8.0, 12.0, 20.0, float(np.exp(c["lower"][0] + c["size"][0]))]   # last = whole grid


# ---- the catalogue (the same numbers the visualizer store already uses) -----------------------------------
add(Axis("theta", lambda d: grid_coords(d)[1], label="θ", units="rad", doc="grid colatitude"))
add(Axis("r", lambda d: grid_coords(d)[0], label="r", units="R_*", scale="log", doc="grid radius"))
add(Axis("r_max", np.geomspace(1.02, 30.0, 104), label="r_max", units="R_*", scale="log",
         alt={"theta_foot": Alt(_theta_foot_deg, "θ_foot", "deg")},
         doc="field lines by apex radius (ai_functions._L_GRID)"))
add(Axis("r_max_line", (1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 8.0), label="r_max (line)", units="R_*",
         alt={"theta_foot": Alt(_theta_foot_deg, "θ_foot", "deg")},
         doc="RETIRED 2026-10-13: the 8 lines the along-line profiles used before; they now use r_max (all 104 "
             "lines). Kept so data stored over it still reads."))
add(Axis("s_norm", np.linspace(0.0, 1.0, 200), label="s/s_max (N→S)",
         doc="arc length along a field line, north footpoint 0, south footpoint 1"))
add(Axis("surface_theta", _surface_theta, label="θ (surface)", units="rad",
         alt={"theta_foot": Alt(np.degrees, "θ_foot", "deg"),
              "r_max": Alt(lambda th: 1.0 / np.sin(th) ** 2, "r_max", "R_*")},
         doc="grid colatitudes of the northern hemisphere at the surface (r index 0)"))
add(Axis("r_out", _r_out, label="r_out", units="R_*", scale="log",
         doc="outer radius of a volume integral (last value = the whole grid)"))
