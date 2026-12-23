#!/usr/bin/env bash
set -euo pipefail
samtools index -@ "$THREADS" $ARGS -o "${PREFIX}.bai" "$IN_BAM"
