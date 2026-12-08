"""Where the ray-tracing project lives, for the gr/ scripts.

RT_PROJECT  the project's root (it holds pipeline/, fluid_out/, .venv/ and .venv-ehtim/)
RT_RUN      the run's folder under RT_PROJECT/fluid_out/ (export_rt.py)

Each is taken from the environment, else from gr/local.env (KEY=VALUE lines, git-ignored: one per machine).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def _local():
    out = {}
    try:
        with open(os.path.join(HERE, "local.env")) as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    out[k.strip()] = v.strip().strip('"').strip("'")
    except FileNotFoundError:
        pass
    return out


def get(key):
    v = os.environ.get(key) or _local().get(key)
    if not v:
        sys.exit(f"{key} is not set: export it or put {key}=... in {os.path.join(HERE, 'local.env')}")
    return os.path.expanduser(v)
