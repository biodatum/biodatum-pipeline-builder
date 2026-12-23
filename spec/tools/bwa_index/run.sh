#!/usr/bin/env bash
set -euo pipefail
mkdir "${PREFIX}.bwa"
bwa index $ARGS -p "${PREFIX}.bwa/genome" "$IN_FASTA"
