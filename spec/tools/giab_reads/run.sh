#!/usr/bin/env bash
set -euo pipefail
read -r url region fraction seed <<< "$ARGS"
subsample=()
if awk -v f="$fraction" 'BEGIN { exit !(f < 1) }'; then subsample=(--subsample "$fraction" --subsample-seed "$seed"); fi
# only the index and the blocks of the region are downloaded; pairs with a mate outside it are left out
samtools view --threads $((THREADS - 1)) -b "${subsample[@]}" "$url" "$region" \
    | samtools collate -u -O - collate_tmp \
    | samtools fastq -1 "${PREFIX}_R1.fastq.gz" -2 "${PREFIX}_R2.fastq.gz" -0 /dev/null -s /dev/null -n -
[[ -n $(gzip -dc "${PREFIX}_R1.fastq.gz" | head -c 1) ]] || { echo "no read pairs in $region" >&2; exit 1; }
