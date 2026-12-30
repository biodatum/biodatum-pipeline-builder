#!/usr/bin/env bash
set -euo pipefail
awk -F'\t' '/^#/{next} !c{for(i=1;i<=NF;i++) if($i=="rsid") c=i; if(!c){print "no rsid column" > "/dev/stderr"; exit 1}; next} {print $c}' "$IN_PANEL" | sort -u > rsids.txt
awk -F'\t' -v OFS='\t' 'NR==FNR{w[$1]=1; next} !/^#/ && ($3 in w){print $3,$1,$2,$4,$5}' rsids.txt "$IN_DBSNP" > "${PREFIX}.sites.tsv"
n_panel=$(wc -l < rsids.txt)
n_found=$(cut -f1 "${PREFIX}.sites.tsv" | sort -u | wc -l)
[ "$n_panel" -eq "$n_found" ] || { echo "dbSNP has $n_found of $n_panel panel rsIDs (dbSNP must be an uncompressed VCF)" >&2; exit 1; }
rm rsids.txt
