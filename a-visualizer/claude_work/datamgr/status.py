"""dm.status: what is stored for the visualizer, per run and quantity, and whether it is up to date."""
import json
import os

from . import config
from .registry import FIELD_LABELS, LOAD_ERRORS, METHODS, method
from .catalog import n_outputs as count_outputs
from .catalog import registry
from .groups import read as read_groups
from .store import quantity_bytes, read_manifest


def store_runs():
    p = os.path.join(config.STORE, "index.json")
    try:
        with open(p) as f:
            return json.load(f).get("runs", [])
    except OSError:
        return []


def _state(name, q):
    v = q.get("version")
    if v == "raw:1" or str(q.get("recipe", "")).startswith("field:"):
        return "raw field (copied from the dumps)"
    try:
        m = method(name)
    except KeyError:
        return "no method (notebook / old recorder)" if name not in FIELD_LABELS else "raw field"
    if v == m.fingerprint:
        return "up to date"
    if not str(v).startswith("dm:"):
        return "made before the data manager (kept)"
    return "out of date (method changed)"


def rows(runs=None):
    out = []
    reg = registry()
    for run in runs or store_runs():
        man = read_manifest(config.STORE, run)
        if not man:
            continue
        avail = count_outputs((reg.get(run) or {}).get("path"))
        derived = (reg.get(run) or {}).get("kind") == "derived"
        for name, q in sorted(man["quantities"].items()):
            raw = q.get("version") == "raw:1" or str(q.get("recipe", "")).startswith("field:")
            nanf = [x for x in (q.get("nanf") or []) if x is not None]
            nan = q.get("nan_frac", round(sum(nanf) / len(nanf), 4) if nanf else None)
            out.append({"run": run, "quantity": name, "label": q.get("label", name), "kind": q.get("kind"), "raw": raw,
                        "dims": q["dims"], "layout": q["layout"], "steps": len(q.get("steps") or []),
                        "outputs": avail, "MB": round(quantity_bytes(config.STORE, run, q) / 1e6, 2),
                        "state": "derived data (stored only)" if derived else _state(name, q), "version": q.get("version"),
                        # v8.1 health (UI review §4.7): when it was last written, NaN fraction, steps it lacks
                        "made": q.get("made"), "nan": nan,
                        "first": (q.get("steps") or [None])[0], "last": (q.get("steps") or [None])[-1]})
    return out


def methods_info():
    return [{"name": m.name, "label": m.display_label, "code_label": m.label, "quantity": m.yaxis, "yaxis": m.yaxis, "code_yaxis": m.quantity,
             "units": m.units_shown, "code_units": m.units, "axes": list(m.axis_names),
             "section": m.section, "group": m.group, "version": m.fingerprint, "path": m.path, "description": m.description,
             "source": m.source} for m in sorted(METHODS.values(), key=lambda m: (m.section, m.name))]


def status(runs=None, as_json=False):
    """A table of stored quantities (a pandas DataFrame in a notebook when pandas is there)."""
    r = rows(runs)
    if as_json:
        if os.path.isdir(config.STORE) and not os.path.exists(os.path.join(config.STORE, "groups.json")):
            from .groups import _write_store_order           # the viewer reads the group order from the store
            _write_store_order(read_groups()["order"])
        reg = registry()
        def conf(n):                                         # the card's config summary (the recorded numbers)
            m = read_manifest(config.STORE, n) if n in store_runs() else None
            return (m or {}).get("conf") or {}
        datasets = [{"name": n, "path": d.get("path"), "kind": d.get("kind"), "note": d.get("note", ""), "added": d.get("added"),
                     "outputs": count_outputs(d.get("path")), "stored": n in store_runs(),
                     "notes": d.get("notes", ""), "tags": d.get("tags") or [], "follow": d.get("follow"), "conf": conf(n)}
                    for n, d in sorted(reg.items())]
        return {"store": config.STORE, "data_root": config.DATA_ROOT, "runs": runs or store_runs(), "datasets": datasets,
                "groups": read_groups(), "rows": r, "methods": methods_info(), "load_errors": dict(LOAD_ERRORS)}
    try:
        import pandas as pd
        return pd.DataFrame(r, columns=["run", "quantity", "label", "steps", "outputs", "MB", "state", "layout", "dims"])
    except ImportError:
        for x in r:
            print(f"{x['run']:24s} {x['quantity']:22s} {x['steps']:>4}/{x['outputs'] or '?':<4} {x['MB']:>8.1f} MB  {x['state']}")
        return r
