"""phi_along: potential ∫E∥ dl (from N footpoint). Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("r_max", "s_norm"), label="potential ∫E∥ dl (from N footpoint)", quantity="potential")
def phi_along(data):
    """Potential gained from the north footpoint, int_0^s E_par dl along the 3D line (dl = ds |B|/|B_pol|); its value at s/s_max = 1 is the line voltage V (line_voltage). Lines: the full r_max axis (104 lines, 1.02-30; was 8 lines r_max (line) until 2026-10-13), Psi contours through the footpoint (draw_field_line),
    200 points uniform in arc length (datamgr.tools.fieldlines.along_profiles)."""
    from datamgr.tools.fieldlines import along_profiles
    return along_profiles(data)["phi"]
