"""Where things are. Every path can be overridden with an environment variable (e.g. a test store)."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PERSONAL = "/data/personal/Nicholas_Rackers"

# Aperture4 run folders (fld.*.h5): the same data_root as the visualizer's record.yml
DATA_ROOT = os.environ.get("DATAMGR_DATA_ROOT", "/data/RIS/cyuran/Active/giantflares/Nicholas/Aperture4/data")
# the visualizer's data store (apt-vis/1, see visualizer/FORMAT.md)
STORE = os.environ.get("DATAMGR_STORE", os.path.join(PERSONAL, "visualizer", "data"))
# progress files of cache jobs (the data manager page reads them)
JOBS = os.environ.get("DATAMGR_JOBS", os.path.join(PERSONAL, "visualizer", "datamgr_jobs"))
# saved methods: one file per method
METHODS_DIR = os.environ.get("DATAMGR_METHODS", os.path.join(HERE, "methods"))
# the viewer, for links printed by show()
VIEWER_URL = os.environ.get("DATAMGR_VIEWER", "http://localhost:8765/viewer/")

# a dump written less than this many seconds ago may still be being written: not cached yet
FRESH_SECONDS = 60
# per-output data at least this big (values per step) is stored one file per step (float16, like the maps);
# smaller data is kept as one array for the whole run (float32), which the viewer reads in one request
PER_STEP_MIN_VALUES = 65536

# the plotting library (DataSph, Useful_functions, integrals) and the claude_work helpers (lib.ai_functions)
for _p in (os.path.join(PERSONAL, "Aperture_plotting"), os.path.join(PERSONAL, "claude_work")):
    if os.path.isdir(_p) and _p not in sys.path:
        sys.path.append(_p)
