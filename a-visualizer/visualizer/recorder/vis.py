"""vis.py — record a quantity into the visualizer straight from a notebook (one-offs and tests).

    import sys; sys.path.insert(0, '/data/personal/Nicholas_Rackers/visualizer/recorder'); import vis
    vis.record(baseline19, "Bphi_over_B_test", fld_val=lambda d: d.B3 / d.B)          # every output
    vis.record(baseline19, "Epar", fld_val=Epar, steps=range(0, 201, 5), label="E∥")

fld_val is the same lambda you pass to afig.colorplot. Only steps not stored yet are computed
(overwrite=True redoes them). A notebook lambda can't be re-run by record.py, so for quantities that
should stay up to date on running runs, move the lambda into quantities.py as a @per_step recipe.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
VIS_ROOT = os.environ.get("APT_VIS_ROOT", os.path.dirname(HERE))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

from store import RunStore  # noqa: E402


def record(data, name, fld_val, steps=None, label=None, units="", dims=("theta", "r"),
           dtype="float16", overwrite=False):
    """Store fld_val(data) at each step as quantity `name` of this run; returns the steps written."""
    rs = RunStore(os.path.join(VIS_ROOT, "data"), data)
    meta = {"label": label or name, "units": units, "recipe": "notebook", "version": 1,
            "description": "recorded from a notebook with vis.record"}
    have = rs.stored_steps(name)
    todo = [s for s in (data.fld_steps if steps is None else steps) if overwrite or s not in have]
    previous = getattr(data, "_current_fld_step", None)
    try:
        for i, s in enumerate(todo):
            data.load_fld(s)
            rs.write_step(name, s, fld_val(data), meta, dims=dims, dtype=dtype)
            if (i + 1) % 20 == 0:
                rs.save()
                print(f"\r{name}: {i + 1}/{len(todo)}", end="")
    finally:
        rs.save()
        if previous is not None:
            data.load_fld(previous)
    print(f"\r{name}: {len(todo)} steps written to {rs.dir}")
    return todo
