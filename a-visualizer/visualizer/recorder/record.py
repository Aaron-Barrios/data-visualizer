"""record.py — fill the visualizer data store from the runs and quantities in record.yml.

    cd /data/personal/Nicholas_Rackers/visualizer
    /data/personal/Nicholas_Rackers/.venv/bin/python recorder/record.py                  # everything in record.yml
    /data/personal/Nicholas_Rackers/.venv/bin/python recorder/record.py --runs baseline-19 --quantities B3 Psi
    /data/personal/Nicholas_Rackers/.venv/bin/python recorder/record.py --list-fields baseline-19
    /data/personal/Nicholas_Rackers/.venv/bin/python recorder/record.py --list-recipes

Only steps not stored yet are computed (append), so re-running on a running simulation adds its new
outputs. --rewrite re-records stored steps. Writes only under visualizer/data/ (store.py).
"""
import argparse
import os
import sys
import time

import yaml

HERE = os.path.dirname(os.path.abspath(__file__))
VIS_ROOT = os.environ.get("APT_VIS_ROOT", os.path.dirname(HERE))
sys.path.insert(0, HERE)

import quantities as Q  # noqa: E402  (puts Aperture_plotting + claude_work on sys.path)
from store import RunStore  # noqa: E402

FRESH_SECONDS = 60     # a dump modified more recently than this may still be being written: skip it


def open_run(run, data_root):
    from datalib_logsph import DataSph
    return DataSph(run if run.startswith("/") else os.path.join(data_root, run))


def select_steps(all_steps, spec):
    """spec None -> all; 'a:b:c' -> python slice over step numbers; list -> those steps."""
    if spec is None:
        return list(all_steps)
    if isinstance(spec, str):
        a, b, c = (spec.split(":") + ["", "", ""])[:3]
        rng = range(int(a or 0), int(b) if b else max(all_steps) + 1, int(c or 1))
        return [s for s in all_steps if s in rng]
    return [s for s in all_steps if s in set(spec)]


def settled(data, step):
    path = os.path.join(data._path, f"fld.{step:05d}.h5")
    return time.time() - os.path.getmtime(path) > FRESH_SECONDS


def record_run(run, cfg, names, steps_spec=None, rewrite=False):
    data = open_run(run, cfg["data_root"])
    rs = RunStore(os.path.join(VIS_ROOT, "data"), data)
    field_keys = set(data._original_fld_keys)
    recipes = [Q.get(n, field_keys) for n in names]
    for rec in recipes:                                   # changed recipe -> record again
        if rs.version(rec.name) not in (None, rec.version):
            print(f"  {rec.name}: recipe version changed, re-recording")
            rs.drop(rec.name)
        else:
            rs.update_meta(rec.name, rec.meta())          # names / sections / kinds may have changed
    steps = [s for s in select_steps(data.fld_steps, steps_spec) if settled(data, s)]

    per_step = [r for r in recipes if r.kind in ("per_step", "field")]
    todo = {s: [r for r in per_step if rewrite or s not in rs.stored_steps(r.name)] for s in steps}
    todo = {s: rs_ for s, rs_ in todo.items() if rs_}
    t0 = time.time()
    for i, (s, recs) in enumerate(sorted(todo.items())):
        try:
            data.load_fld(s)
            for rec in recs:
                rs.write_step(rec.name, s, rec.fn(data), rec.meta(), dims=rec.dims, dtype=rec.dtype)
        except (OSError, KeyError) as e:              # unreadable dump (e.g. still being written)
            print(f"  step {s}: skipped ({type(e).__name__}: {e})")
            continue
        if (i + 1) % 10 == 0:
            rs.save()                                 # viewer sees progress during long recordings
            print(f"  {run}: {i + 1}/{len(todo)} steps ({time.time() - t0:.0f} s)", flush=True)

    for rec in (r for r in recipes if r.kind == "series"):
        if rewrite or not set(steps) <= rs.stored_steps(rec.name):
            out = rec.fn(data, steps)
            for cname, c in out.get("coords", {}).items():
                rs.set_coord(cname, c["values"], c.get("label"), c.get("units", ""),
                             c.get("scale", "linear"), c.get("alt"))
            rs.write_whole(rec.name, steps, out["values"], out["dims"], rec.meta())
            print(f"  {run}: {rec.name} {tuple(out['dims'])} written")

    for name, e in (cfg.get("expressions") or {}).items():
        rs.set_expression(name, e["expr"], e.get("label"), e.get("section", "maps"), e.get("kind"))
    rs.save()
    print(f"{run}: {len(todo)} new steps, {time.time() - t0:.0f} s -> {rs.dir}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", default=os.path.join(VIS_ROOT, "record.yml"))
    ap.add_argument("--runs", nargs="*", help="override record.yml runs")
    ap.add_argument("--quantities", nargs="*", help="override record.yml fields + quantities")
    ap.add_argument("--steps", help="step selection a:b:c (default: record.yml steps, else all)")
    ap.add_argument("--rewrite", action="store_true", help="re-record steps already stored")
    ap.add_argument("--list-fields", metavar="RUN", help="print the datasets in a run's dumps")
    ap.add_argument("--list-recipes", action="store_true")
    a = ap.parse_args()

    with open(a.config) as f:
        cfg = yaml.safe_load(f)
    if a.list_recipes:
        for n, r in sorted(Q.RECIPES.items()):
            print(f"{n:16s} {r.kind:9s} {r.label}")
        return
    if a.list_fields:
        data = open_run(a.list_fields, cfg["data_root"])
        print(" ".join(sorted(data._original_fld_keys)))
        return
    names = a.quantities or (list(cfg.get("fields") or []) + list(cfg.get("quantities") or []))
    for run in a.runs or cfg["runs"]:
        record_run(run, cfg, names, a.steps or cfg.get("steps"), a.rewrite)


if __name__ == "__main__":
    main()
