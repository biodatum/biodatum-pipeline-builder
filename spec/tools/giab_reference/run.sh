#!/usr/bin/env bash
set -euo pipefail
read -r url chromosome <<< "$ARGS"
samtools faidx "$url" "$chromosome" > reference.fa
grep -q "^>$chromosome" reference.fa
