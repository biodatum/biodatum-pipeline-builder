#!/usr/bin/env bash
set -euo pipefail
inspector.py -c "$IN_ASSEMBLY" -r "$IN_READS" --datatype nanopore $ARGS -t "$THREADS" -o out
test -s out/summary_statistics
for f in summary_statistics structural_error.bed; do cp "out/$f" "${PREFIX}.inspector.$f"; done
for f in small_scale_error.bed Inspector.log; do [[ ! -e out/$f ]] || cp "out/$f" "${PREFIX}.inspector.$f"; done
