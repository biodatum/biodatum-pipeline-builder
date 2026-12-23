#!/usr/bin/env bash
set -euo pipefail
# GATK finds the indexes and the dictionary by their names next to the file
ln -s "$(realpath "$IN_BAM")" in.bam
ln -s "$(realpath "$IN_BAI")" in.bam.bai
case $IN_FASTA in *.gz) echo "the reference must be uncompressed" >&2; exit 1 ;; esac
ln -s "$(realpath "$IN_FASTA")" ref.fa
ln -s "$(realpath "$IN_FAI")" ref.fa.fai
ln -s "$(realpath "$IN_DICT")" ref.dict
extra=()
if [[ -n $IN_DBSNP ]]; then
    ln -s "$(realpath "$IN_DBSNP")" dbsnp.vcf.gz
    ln -s "$(realpath "$IN_DBSNP_TBI")" dbsnp.vcf.gz.tbi
    extra+=(--dbsnp dbsnp.vcf.gz)
fi
[[ -z $IN_INTERVALS ]] || extra+=(--intervals "$IN_INTERVALS")
[[ -z $IN_DRAGSTR_MODEL ]] || extra+=(--dragstr-params-path "$IN_DRAGSTR_MODEL")
java=(--java-options "-Xmx$(( MEMORY_MB * 8 / 10 ))M -XX:-UsePerfData")
gatk "${java[@]}" HaplotypeCaller --input in.bam --output "${PREFIX}.vcf.gz" --reference ref.fa \
    --native-pair-hmm-threads "$THREADS" "${extra[@]}" --tmp-dir . $ARGS
