"""Datasets: the columns of the data manager — a name, and where its data comes from.

Registry: <STORE>/datasets.json
    {"format": "apt-vis-datasets/1", "datasets": {name: {"path", "kind", "added", "note", "notes", "tags", "follow"}}}
notes / tags: the dataset's card (v8.1, UI review §4.8); follow: quantities computed automatically when new outputs
of a running simulation appear (list of names, or "stored" = everything stored for it; §4.6).
kind "simulation" = an Aperture4 run folder (fld.*.h5): methods can compute from it.
kind "derived"    = data made another way (e.g. the Carlqvist model sets): stored only, nothing to compute.
A dataset's stored data is <STORE>/<name>/ whatever its folder is called on disk, so two runs with the same folder
name can live side by side under different names. Datasets already in the store are listed automatically (from
their manifest's "source"); the file is written only when one is added, renamed or removed.
"""
import datetime
import json
import os
import re
import shutil

from . import config

FORMAT = "apt-vis-datasets/1"
NAME = re.compile(r"^\w[\w.-]{0,80}$")


def _path():
    return os.path.join(config.STORE, "datasets.json")


def _atomic_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f, indent=1)
    os.replace(tmp, path)


def _read():
    try:
        with open(_path()) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"format": FORMAT, "datasets": {}}


def is_run(path):
    """An Aperture4 run folder: has fld.*.h5 outputs or a config.toml."""
    if not path or not os.path.isdir(path):
        return False
    if os.path.exists(os.path.join(path, "config.toml")) or os.path.exists(os.path.join(path, "fld.00000.h5")):
        return True
    try:
        return any(f.startswith("fld.") and f.endswith(".h5") for f in os.listdir(path))
    except OSError:
        return False


def n_outputs(path):
    try:
        return sum(1 for f in os.listdir(path) if f.startswith("fld.") and f.endswith(".h5"))
    except (OSError, TypeError):
        return None


def stored():
    """Dataset names with a folder in the store (data/index.json)."""
    try:
        with open(os.path.join(config.STORE, "index.json")) as f:
            return json.load(f).get("runs", [])
    except (OSError, ValueError):
        return []


def registry():
    """name -> {path, kind, added, note}: the file's entries plus datasets found in the store (not written)."""
    reg = dict(_read().get("datasets", {}))
    for name in stored():
        if name in reg:
            continue
        src = ""
        try:
            with open(os.path.join(config.STORE, name, "manifest.json")) as f:
                src = json.load(f).get("source", "") or ""
        except (OSError, ValueError):
            pass
        sim = bool(src) and os.path.isabs(src) and is_run(src)
        reg[name] = {"path": src if sim else None, "kind": "simulation" if sim else "derived",
                     "added": None, "note": "" if sim else src}
    return reg


def path_of(name):
    """The run folder of a dataset (None for derived data). Unknown names fall back to DATA_ROOT/<name>."""
    d = registry().get(name)
    if d:
        return d.get("path")
    p = os.path.join(config.DATA_ROOT, name)
    return p if is_run(p) else None


def name_of(path):
    """The registered name of a run folder (its folder name if it is not registered)."""
    p = os.path.normpath(path)
    for n, d in registry().items():
        if d.get("path") and os.path.normpath(d["path"]) == p:
            return n
    return os.path.basename(p)


def scan(path):
    """Runs at or directly under `path`: [{name, path, outputs, registered_as}]."""
    p = os.path.normpath(os.path.expanduser(path))
    if not os.path.isdir(p):
        raise FileNotFoundError(f"no folder {p}")
    found = [p] if is_run(p) else []
    try:
        found += [e.path for e in sorted(os.scandir(p), key=lambda e: e.name) if e.is_dir() and is_run(e.path)]
    except OSError as e:
        raise FileNotFoundError(f"cannot list {p}: {e}")
    reg = {os.path.normpath(d["path"]): n for n, d in registry().items() if d.get("path")}
    return [{"name": os.path.basename(f), "path": f, "outputs": n_outputs(f), "registered_as": reg.get(os.path.normpath(f))}
            for f in found]


def _save(reg):
    _atomic_json(_path(), {"format": FORMAT, "datasets": reg})


def add(name, path=None, kind="simulation", note=""):
    """Register a dataset (a column). A simulation needs a run folder; a derived one may have no path."""
    if not NAME.match(name or ""):
        raise ValueError(f"'{name}': a dataset name is letters, digits, _ . - (starting with a letter or digit)")
    reg = registry()
    if kind == "simulation":
        if not is_run(path):
            raise ValueError(f"{path} is not an Aperture4 run folder (no fld.*.h5 / config.toml)")
        path = os.path.normpath(path)
    if name in reg and (reg[name].get("path") or None) != (path or None):
        raise ValueError(f"there is already a dataset '{name}' ({reg[name].get('path') or reg[name].get('note')})")
    reg[name] = {"path": path, "kind": kind, "added": datetime.date.today().isoformat(), "note": note}
    _save(reg)
    return reg[name]


def rename(old, new):
    """Rename a dataset; its stored data moves with it."""
    reg = registry()
    if old not in reg:
        raise KeyError(f"no dataset '{old}'")
    if not NAME.match(new or "") or new in reg:
        raise ValueError(f"'{new}' is not a free dataset name")
    src, dst = os.path.join(config.STORE, old), os.path.join(config.STORE, new)
    from .store import dataset_lock
    with dataset_lock(old, wait=False):                 # not while a job writes it (2026-10-14)
        if os.path.isdir(src):
            os.rename(src, dst)
            mp = os.path.join(dst, "manifest.json")
            with open(mp) as f:
                m = json.load(f)
            m["run"] = new
            _atomic_json(mp, m)
            _index_replace(old, new)
    reg[new] = reg.pop(old)
    _save(reg)


def set_card(name, notes=None, tags=None):
    """A dataset's card: free notes and tags (e.g. no-pairs, cooling). None leaves a field as it is."""
    reg = registry()
    if name not in reg:
        raise KeyError(f"no dataset '{name}'")
    d = dict(reg[name])
    if notes is not None:
        if len(notes) > 2000:
            raise ValueError("notes of at most 2000 characters, please")
        d["notes"] = notes.strip()
    if tags is not None:
        tl = [t.strip() for t in (tags.split(",") if isinstance(tags, str) else tags) if t.strip()]
        if any(len(t) > 30 for t in tl) or len(tl) > 12:
            raise ValueError("at most 12 tags of at most 30 characters")
        d["tags"] = sorted(set(tl), key=tl.index)
    reg[name] = d
    _save(reg)
    return d


def set_follow(name, names):
    """Follow a running simulation: compute `names` (a list, "stored" = whatever is stored for it, or None = stop)
    for its new outputs as they appear (serve.py checks every few minutes)."""
    reg = registry()
    if name not in reg:
        raise KeyError(f"no dataset '{name}'")
    if names and reg[name].get("kind") != "simulation":
        raise ValueError(f"{name} is derived data: there are no new outputs to follow")
    d = dict(reg[name])
    if names:
        d["follow"] = "stored" if names == "stored" else sorted(set(names))
    else:
        d.pop("follow", None)
    reg[name] = d
    _save(reg)
    return d


def remove(name, drop_data=False):
    """Forget a dataset (a column). drop_data=True also deletes everything stored for it."""
    reg = registry()
    if name not in reg:
        raise KeyError(f"no dataset '{name}'")
    d = os.path.join(config.STORE, name)
    if os.path.isdir(d):
        if not drop_data:
            raise ValueError(f"'{name}' has stored data: remove it with drop_data=True (deletes {d})")
        from .store import dataset_lock
        with dataset_lock(name, wait=False):
            shutil.rmtree(d)
        _index_replace(name, None)
    reg.pop(name)
    _save(reg)


def _index_replace(old, new):
    from .store import manifest_lock
    with manifest_lock("_index"):
        _index_replace_locked(old, new)


def _index_replace_locked(old, new):
    p = os.path.join(config.STORE, "index.json")
    try:
        with open(p) as f:
            idx = json.load(f)
    except (OSError, ValueError):
        return
    runs = [r for r in idx.get("runs", []) if r != old] + ([new] if new else [])
    idx["runs"] = sorted(set(runs))
    _atomic_json(p, idx)


def fields(name):
    """The 2D datasets in a simulation's dumps: raw fields that can be copied into the store (not computed)."""
    p = path_of(name)
    if not p:
        return []
    import h5py
    files = sorted(f for f in os.listdir(p) if f.startswith("fld.") and f.endswith(".h5"))
    if not files:
        return []
    with h5py.File(os.path.join(p, files[0]), "r") as f:
        return sorted(k for k, v in f.items() if isinstance(v, h5py.Dataset) and v.ndim == 2)
