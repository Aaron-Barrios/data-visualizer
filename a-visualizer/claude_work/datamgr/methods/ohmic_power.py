"""ohmic_power: −∫V dI (voltage-predicted dE_tw/dt). Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("time",), label="−∫V dI (voltage-predicted dE_tw/dt)", quantity="power", section="volume integrals")
def ohmic_power(data, steps):
    """Ohmic power from the line voltages, -int V dI_enc = -2 pi int V dI_line (Beloborodov 2009 Eq. 21): the rate the measured voltage alone would drain E_tw. V misses any footpoint sheath inside the first cell."""
    from datamgr.tools.energetics import energetics
    return energetics(data, steps)["P"]
