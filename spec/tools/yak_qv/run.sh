#!/usr/bin/env bash
set -euo pipefail
yak qv $ARGS -t "$THREADS" "$IN_YAK" "$IN_ASSEMBLY" > "${PREFIX}.qv.txt" 2> "${PREFIX}.qv.log" || { cat "${PREFIX}.qv.log" >&2; exit 1; }
grep -q '^QV' "${PREFIX}.qv.txt"
