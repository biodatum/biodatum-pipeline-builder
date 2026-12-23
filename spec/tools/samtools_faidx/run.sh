#!/usr/bin/env bash
set -euo pipefail
samtools faidx "$IN_FASTA" --fai-idx "${PREFIX}.fai"
