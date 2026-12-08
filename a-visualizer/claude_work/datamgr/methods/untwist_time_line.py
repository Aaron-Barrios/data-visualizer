"""untwist_time_line: τ = −Δφ / (dΔφ/dt) per line (measured). Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("time", "r_max"), label="τ = −Δφ / (dΔφ/dt) per line (measured)", quantity="time")
def untwist_time_line(data, steps):
    """Measured e-folding time of each line's twist (negative = twist growing)."""
    from datamgr.tools.twist_rates import twist_rates
    return twist_rates(data, steps)["tau_m"]
