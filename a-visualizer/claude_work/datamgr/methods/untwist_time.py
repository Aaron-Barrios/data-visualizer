"""untwist_time: τ = E_tw / (−P_ohm). Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("time",), label="τ = E_tw / (−P_ohm)", quantity="time", section="volume integrals")
def untwist_time(data, steps):
    """Untwisting time implied by the line voltage: E_tw / (int V dI_enc). Negative = the voltage term adds energy at that time."""
    from datamgr.tools.energetics import energetics
    return energetics(data, steps)["tau"]
