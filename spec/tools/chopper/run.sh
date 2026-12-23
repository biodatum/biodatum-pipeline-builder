#!/usr/bin/env bash
set -euo pipefail
pigz --decompress --processes "$THREADS" --stdout "$IN_READS" \
    | chopper --threads "$THREADS" $ARGS \
    | pigz --processes "$THREADS" --stdout > "${PREFIX}.chopper.fastq.gz"
