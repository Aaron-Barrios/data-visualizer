"""twist_rate_voltage: ∂V/∂Ψ (voltage-predicted dΔφ/dt). Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("time", "r_max"), label="∂V/∂Ψ (voltage-predicted dΔφ/dt)", quantity="twist rate", units="rad / t")
def twist_rate_voltage(data, steps):
    """Gradient of line_voltage across lines, dV/dPsi with Psi = Bp/r_max, averaged over 5 time units. With the
    drive off, Faraday says this equals twist_rate if V holds all of E_par along the line."""
    from datamgr.tools.twist_rates import twist_rates
    return twist_rates(data, steps)["volt"]
