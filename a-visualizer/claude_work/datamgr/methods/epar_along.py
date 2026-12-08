"""epar_along: E∥ along the line. Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("r_max", "s_norm"), label="E∥ along the line", quantity="E∥")
def epar_along(data):
    """E_par = E.B/|B| sampled along the line (signed; north footpoint at s/s_max = 0). Lines: the full r_max axis (104 lines, 1.02-30; was 8 lines r_max (line) until 2026-10-13), Psi contours through the footpoint (draw_field_line),
    200 points uniform in arc length (datamgr.tools.fieldlines.along_profiles)."""
    from datamgr.tools.fieldlines import along_profiles
    return along_profiles(data)["epar"]
