#!/usr/bin/env bash
set -euo pipefail
# FastQC names its report after the input file, so the files get the sample name first
if [[ -n $IN_READS2 ]]; then
    ln -s "$(realpath "$IN_READS1")" "${PREFIX}_1.gz"
    ln -s "$(realpath "$IN_READS2")" "${PREFIX}_2.gz"
    files=("${PREFIX}_1.gz" "${PREFIX}_2.gz")
else
    ln -s "$(realpath "$IN_READS1")" "${PREFIX}.gz"
    files=("${PREFIX}.gz")
fi
memory=$(( MEMORY_MB / THREADS )); (( memory <= 25600 )) || memory=25600; (( memory >= 100 )) || memory=100

fastqc $ARGS --threads "$THREADS" --memory "$memory" "${files[@]}"
