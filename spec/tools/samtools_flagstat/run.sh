#!/usr/bin/env bash
set -euo pipefail
ln -s "$(realpath "$IN_BAM")" in.bam
ln -s "$(realpath "$IN_BAI")" in.bam.bai
samtools flagstat --threads "$THREADS" $ARGS in.bam > "${PREFIX}.flagstat"
