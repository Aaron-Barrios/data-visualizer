#!/bin/bash
# auto_update.sh -- keep the RT page's data current; meant for cron (e.g. every 30 min):
#   1. export_rt.py: exports every new or changed production-tag store (resumable: an unchanged store is skipped
#      after reading its attributes, so a run with nothing new takes seconds);
#   2. scatter_kernel.py: the Sgr A* scattering kernels for any new camera or frequency (seconds).
# One run at a time (flock), nice'd, numpy on one thread.  Log: gr/auto_update.log (the last ~2000 lines kept).
# Paths: RT_PROJECT (and RT_RUN, for export_rt.py) from the environment or gr/local.env (see rtpaths.py); the
# Pythons are $RT_PROJECT/.venv (h5py) and $RT_PROJECT/.venv-ehtim (ehtim).
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG=$HERE/auto_update.log
if [ -z "${RT_PROJECT:-}" ] && [ -f "$HERE/local.env" ]; then
  RT_PROJECT=$(sed -n 's/^RT_PROJECT=//p' "$HERE/local.env" | tail -n 1)
fi
: "${RT_PROJECT:?set RT_PROJECT (environment or gr/local.env)}"
exec 9>"$HERE/.auto_update.lock"
flock -n 9 || exit 0
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
cd "$HERE" || exit 1
{
  echo "=== $(date '+%m/%d/%y %I:%M %p') start"
  nice -n 15 "$RT_PROJECT/.venv/bin/python" -u export_rt.py 2>&1 | grep -v ' current$'
  echo "export exit ${PIPESTATUS[0]}"
  nice -n 15 "$RT_PROJECT/.venv-ehtim/bin/python" -u scatter_kernel.py 2>&1 | grep -v -i -e welcome -e warn -e nfft -e kzeta -e 'release notes' -e loadtxt
  echo "kernels exit ${PIPESTATUS[0]}"
  echo "=== $(date '+%m/%d/%y %I:%M %p') end"
} >> "$LOG" 2>&1
tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
