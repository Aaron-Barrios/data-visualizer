"""untwist_time_line_voltage: τ_V = −Δφ / (∂V/∂Ψ) per line. Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("time", "r_max"), label="τ_V = −Δφ / (∂V/∂Ψ) per line", quantity="time")
def untwist_time_line_voltage(data, steps):
    """e-folding time of each line's twist predicted by its voltage gradient alone."""
    from datamgr.tools.twist_rates import twist_rates
    return twist_rates(data, steps)["tau_v"]
