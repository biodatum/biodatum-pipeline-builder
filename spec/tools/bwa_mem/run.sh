#!/usr/bin/env bash
set -euo pipefail
index=$(find -L "$IN_INDEX" -name '*.amb' | sed 's/\.amb$//')
[[ -n $index ]] || { echo "no BWA index in $IN_INDEX" >&2; exit 1; }

bwa mem -R "@RG\tID:${SAMPLE}\tSM:${SAMPLE}\tPL:ILLUMINA" $ARGS -t "$THREADS" \
    "$index" "$IN_READS1" ${IN_READS2:+"$IN_READS2"} \
    | samtools sort --threads "$THREADS" -o "${PREFIX}.bam" -
