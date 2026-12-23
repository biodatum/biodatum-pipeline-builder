#!/usr/bin/env bash
set -euo pipefail
ln -s "$(realpath "$IN_BAM")" in.bam
ln -s "$(realpath "$IN_BAI")" in.bam.bai
mosdepth --threads "$THREADS" ${IN_BED:+--by "$IN_BED"} $ARGS "$PREFIX" in.bam
