"""twist_rate: dΔφ/dt (measured). Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("time", "r_max"), label="dΔφ/dt (measured)", quantity="twist rate", units="rad / t")
def twist_rate(data, steps):
    """Time derivative of twist_angle per line, averaged over 5 time units."""
    from datamgr.tools.twist_rates import twist_rates
    return twist_rates(data, steps)["meas"]
