#!/usr/bin/env bash
set -euo pipefail
picard "-Xmx$(( MEMORY_MB * 8 / 10 ))M" MarkDuplicates $ARGS \
    --INPUT "$IN_BAM" --OUTPUT "${PREFIX}.md.bam" --METRICS_FILE "${PREFIX}.md.metrics.txt"
