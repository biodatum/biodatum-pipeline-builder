#!/usr/bin/env bash
set -euo pipefail
# Changed on a test branch to exercise the pull request checks.
# Inputs are linked under the sample name so that reports are labelled with it.
T=$(( THREADS - 1 )); [[ -z $IN_READS2 ]] || T=$(( THREADS - 2 )); (( T >= 2 )) || T=2   # fastp's reader threads come on top
adapters=(); [[ -z $IN_ADAPTERS ]] || adapters=(--adapter_fasta "$IN_ADAPTERS")

if [[ -n $IN_READS2 ]]; then
    ln -s "$(realpath "$IN_READS1")" "${PREFIX}_R1.fastq.gz"
    ln -s "$(realpath "$IN_READS2")" "${PREFIX}_R2.fastq.gz"
    reads=(--in1 "${PREFIX}_R1.fastq.gz" --in2 "${PREFIX}_R2.fastq.gz"
           --out1 "${PREFIX}_R1.fastp.fastq.gz" --out2 "${PREFIX}_R2.fastp.fastq.gz" --detect_adapter_for_pe)
else
    ln -s "$(realpath "$IN_READS1")" "${PREFIX}.fastq.gz"
    reads=(--in1 "${PREFIX}.fastq.gz" --out1 "${PREFIX}.fastp.fastq.gz")
fi

fastp "${reads[@]}" "${adapters[@]}" \
    --json "${PREFIX}.fastp.json" --html "${PREFIX}.fastp.html" \
    --thread "$T" $ARGS \
    2> >(tee "${PREFIX}.fastp.log" >&2)
