"""@dm.register: a method = a function that computes data for the visualizer, plus what its numbers are.

    @dm.register(axes=("theta", "r"), label="E∥/B", quantity="E∥/B")
    def Epar_over_B(data):                  # one output loaded (the object your fld_val lambdas get)
        return data.Epar / data.B           # -> array shaped like the axes; NaN = no data

    @dm.register(axes=("time", "r_max"), label="d(twist)/dt", quantity="twist rate", units="rad/(R_*/c)")
    def twist_rate(data, steps):            # time listed in axes: you get the steps, return time first
        ...

label     the name in the viewer's menus ("twist angle (drive)")
yaxis     the y-axis group: quantities in one group share a y axis and can be drawn together ("twist angle"
          for both the measured and the drive twist). Defaults to the label. (Older methods say quantity=,
          which means the same; the page can move a quantity to another group without touching the code.)
units     units of the quantity (empty: the y-axis group's units, set on the page)
axes      catalogue names (dm.AXES) or dm.Axis(...) objects; "time" only if the method needs several
          times at once (otherwise the cacher walks through time: only new outputs, resumable)
section   where the viewer lists it (default from the axes: maps, along field lines, ...)
name      default: the function's name (the name it is stored under)

The version is a fingerprint of the computation: the function's body (without its decorator and docstring) and
its axes. Change what it computes and its cached data is out of date; change its label, quantity, units or group
and nothing needs recomputing. Groups live in groups.json (editable on the data manager page).
"""
import ast
import hashlib
import importlib.util
import inspect
import os
import textwrap

from . import axes as A
from . import config

METHODS = {}
LOAD_ERRORS = {}

_SECTIONS = [("s_norm", "along one field line"), ("r_max_line", "along one field line"), ("r_max", "along field lines"),
             ("surface_theta", "along the surface"), ("r_out", "volume integrals")]

FIELD_LABELS = {"B1": "B_r", "B2": "B_θ", "B3": "B_φ", "E1": "E_r", "E2": "E_θ", "E3": "E_φ",
                "J1": "J_r", "J2": "J_θ", "J3": "J_φ", "Rho_e": "ρ_e", "Rho_p": "ρ_p",
                "Rho_total": "ρ", "num_e": "n_e", "num_p": "n_p"}


class Method:
    def __init__(self, fn, axes, label, quantity=None, units="", section=None, name=None, dtype=None,
                 description=None, fingerprint=None):
        self.fn, self.name = fn, name or fn.__name__
        if isinstance(axes, (str, A.Axis)):
            axes = (axes,)
        self.axes = tuple(A.get(a) for a in axes)
        names = [a if a == A.TIME else a.name for a in self.axes]
        if A.TIME in names[1:]:
            raise ValueError(f"{self.name}: 'time' must be the first axis")
        self.time_in_axes = bool(names) and names[0] == A.TIME
        self.space = tuple(a for a in self.axes if a != A.TIME)          # the axes of one output
        self.label, self.quantity, self.units = label, quantity or label, units
        sn = [a.name for a in self.space]
        self.section = section or ("maps" if tuple(sn) == A.GRID else
                                   next((s for ax, s in _SECTIONS if ax in sn), "other"))
        self.dtype = dtype
        self.description = description or inspect.getdoc(fn) or ""
        self.source = _source(fn)
        self.fingerprint = fingerprint or _fingerprint(self)
        self.path = None                     # the saved file, when it comes from datamgr/methods/

    @property
    def axis_names(self):
        return tuple(a if a == A.TIME else a.name for a in self.axes)

    @property
    def display_label(self):
        """The name shown in the viewer and on the page: an edited one (groups.json "labels") or the code's label."""
        from .groups import label_of
        return label_of(self.name, self.label)

    @property
    def is_raw(self):
        return self.fingerprint == "raw:1"

    @property
    def yaxis(self):
        """The y-axis group it is drawn in: groups.json "yaxis" if set on the page, else the code's quantity=."""
        from .groups import yaxis_of
        return yaxis_of(self.name, self.quantity)

    @property
    def units_shown(self):
        """Its units, or its y-axis group's units (groups.json "yunits") when the code gives none."""
        from .groups import yunits_of
        return self.units or yunits_of(self.yaxis, "")

    @property
    def group(self):
        """The group it is listed under: groups.json if set there, else the default from its axes."""
        from .groups import group_of
        return group_of(self.name, self.section)

    def meta(self):
        """What the store records about the quantity (the viewer shows label / section / kind)."""
        return {"label": self.display_label, "units": self.units_shown, "version": self.fingerprint, "section": self.group,
                "kind": self.yaxis, "recipe": f"datamgr:{self.name}", "description": self.description}

    def __call__(self, *a, **kw):
        return self.fn(*a, **kw)

    def __repr__(self):
        return f"<method {self.name}: {self.label} over {self.axis_names}>"


def register(axes, label, quantity=None, units="", section=None, name=None, dtype=None, description=None, yaxis=None):
    """Decorator: register a method (in this session; dm.save makes it permanent). Returns the function.
    yaxis= and quantity= are the same thing (the y-axis group); yaxis= is the name used on the page."""
    def deco(fn):
        m = Method(fn, axes, label, yaxis or quantity, units, section, name, dtype, description)
        METHODS[m.name] = m
        fn.dm = m
        return fn
    return deco


def raw_field(key):
    """A dump dataset (B1, E2, num_e, stress_e00, ...) copied as it is: not a computation. Version "raw:1"."""
    lab = FIELD_LABELS.get(key, key)
    return Method(lambda data: getattr(data, key), ("theta", "r"), lab, lab, section="raw fields", name=key,
                  description=f"fld.*.h5 dataset {key}", fingerprint="raw:1")


def method(m, raw_ok=False):
    """A Method from a name, a registered function, or a Method. raw_ok: any other name is taken as a dump field
    (the cacher then checks the run's dumps have it)."""
    if isinstance(m, Method):
        return m
    if callable(m) and hasattr(m, "dm"):
        return m.dm
    if isinstance(m, str):
        if m in METHODS:
            return METHODS[m]
        if m in FIELD_LABELS or raw_ok:
            return raw_field(m)
        raise KeyError(f"no method '{m}' (saved methods: {', '.join(sorted(METHODS)) or 'none'})")
    raise TypeError("pass a method name or a function decorated with @dm.register")


def _source(fn):
    try:
        return textwrap.dedent(inspect.getsource(fn))
    except (OSError, TypeError):
        return None


def _computation(src):
    """The function as code, without decorators, docstring, comments or layout (ast round trip)."""
    try:
        fn = next(n for n in ast.parse(src).body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)))
    except (SyntaxError, StopIteration):
        return src
    fn.decorator_list = []
    if fn.body and isinstance(fn.body[0], ast.Expr) and isinstance(getattr(fn.body[0], "value", None), ast.Constant) \
            and isinstance(fn.body[0].value.value, str):
        fn.body = fn.body[1:] or [ast.Pass()]
    return ast.unparse(fn)


def _fingerprint(m):
    code = _computation(m.source) if m.source else m.name
    axes = ";".join(a if a == A.TIME else a.key() for a in m.axes)
    return "dm:" + hashlib.sha1(f"{code}\n{axes}\n{m.dtype}".encode()).hexdigest()[:10]


def load_saved(directory=None):
    """Import every saved method file (datamgr/methods/*.py). A broken file is skipped and noted in LOAD_ERRORS."""
    d = directory or config.METHODS_DIR
    if not os.path.isdir(d):
        return
    for f in sorted(os.listdir(d)):
        if not f.endswith(".py") or f.startswith("_"):
            continue
        path = os.path.join(d, f)
        try:
            spec = importlib.util.spec_from_file_location(f"datamgr.methods.{f[:-3]}", path)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            LOAD_ERRORS.pop(f, None)
        except Exception as e:                        # one broken method must not stop the others
            LOAD_ERRORS[f] = f"{type(e).__name__}: {e}"
            continue
        for obj in vars(mod).values():
            if callable(obj) and isinstance(getattr(obj, "dm", None), Method):
                obj.dm.path = path
