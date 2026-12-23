#!/usr/bin/env bash
set -euo pipefail
java=(--java-options "-Xmx$(( MEMORY_MB * 8 / 10 ))M -XX:-UsePerfData")
gatk "${java[@]}" CreateSequenceDictionary --REFERENCE "$IN_FASTA" --URI "$(basename "$IN_FASTA")" \
    --OUTPUT "${PREFIX}.dict" --TMP_DIR . $ARGS
