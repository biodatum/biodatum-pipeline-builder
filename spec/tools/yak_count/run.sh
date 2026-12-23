#!/usr/bin/env bash
set -euo pipefail
# for paired reads yak reads the data twice
if [[ -n $IN_READS2 ]]; then
    yak count $ARGS -t"$THREADS" -o "${PREFIX}.yak" <(zcat -f "$IN_READS1" "$IN_READS2") <(zcat -f "$IN_READS1" "$IN_READS2")
else
    yak count $ARGS -t"$THREADS" -o "${PREFIX}.yak" "$IN_READS1"
fi
test -s "${PREFIX}.yak"
