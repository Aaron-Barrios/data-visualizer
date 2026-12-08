"""twist_energy_rate: dE_tw/dt (measured). Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("time",), label="dE_tw/dt (measured)", quantity="power", section="volume integrals")
def twist_energy_rate(data, steps):
    """Time derivative of twist_energy_lines (centred differences over all outputs): the measured rate."""
    from datamgr.tools.energetics import energetics
    return energetics(data, steps)["dEdt"]
