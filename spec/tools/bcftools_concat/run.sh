#!/usr/bin/env bash
set -euo pipefail
# the parts arrive in any order: each is indexed, and bcftools sorts by the contigs of the header
n=0
files=()
for f in "$IN_VCFS"/*/*; do
    n=$((n+1))
    cp "$f" "part$n.vcf.gz"
    bcftools index --tbi "part$n.vcf.gz"
    files+=("part$n.vcf.gz")
done
# concat keeps the order in which the files are named, so the result is sorted afterwards
bcftools concat --allow-overlaps --threads "$THREADS" --output-type z --output joined.vcf.gz $ARGS "${files[@]}"
bcftools sort --temp-dir . --output-type z --output "${PREFIX}.vcf.gz" joined.vcf.gz
bcftools index --tbi "${PREFIX}.vcf.gz"
rm part*.vcf.gz part*.vcf.gz.tbi joined.vcf.gz
