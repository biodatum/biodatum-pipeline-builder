#!/usr/bin/env bash
set -euo pipefail
read -r vcf bed region <<< "$ARGS"
chromosome=${region%%:*}; span=${region#*:}
tabix -h "$vcf" "$region" | bgzip > "${PREFIX}.truth.vcf.gz"
tabix -p vcf "${PREFIX}.truth.vcf.gz"
curl -fsSL --retry 3 "$bed" \
    | awk -v c="$chromosome" -v s=$(( ${span%-*} - 1 )) -v e="${span#*-}" 'BEGIN{OFS="\t"} $1==c { a = $2>s ? $2 : s; b = $3<e ? $3 : e; if (a<b) print c, a, b }' > "${PREFIX}.confident.bed"
