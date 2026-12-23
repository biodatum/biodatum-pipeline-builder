#!/usr/bin/env bash
set -euo pipefail
NanoPlot --prefix "${PREFIX}_" $ARGS -t "$THREADS" --fastq "$IN_READS"
