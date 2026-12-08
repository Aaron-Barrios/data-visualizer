"""I_along: r sinθ B_φ along the line (I_enc/2π). Ported from visualizer/recorder/quantities.py (2026-10-07)."""
import numpy as np
import datamgr as dm

@dm.register(axes=("r_max", "s_norm"), label="r sinθ B_φ along the line (I_enc/2π)", quantity="current")
def I_along(data):
    """r sin(theta) B_phi along the line = enclosed poloidal current / 2pi (constant along the line where the current is field-aligned). Lines: the full r_max axis (104 lines, 1.02-30; was 8 lines r_max (line) until 2026-10-13), Psi contours through the footpoint (draw_field_line),
    200 points uniform in arc length (datamgr.tools.fieldlines.along_profiles)."""
    from datamgr.tools.fieldlines import along_profiles
    return along_profiles(data)["I_enc"]
