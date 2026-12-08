"""twist_rate_drive: drive rate (footpoint rotation). Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("time", "r_max"), label="drive rate (footpoint rotation)", quantity="twist rate", units="rad / t")
def twist_rate_drive(data, steps):
    """Rate the surface drive adds twist (minus the time derivative of drive_twist, signed like the measured
    twist). Faraday: twist_rate = twist_rate_drive + twist_rate_voltage."""
    from datamgr.tools.twist_rates import twist_rates
    return twist_rates(data, steps)["drive"]
