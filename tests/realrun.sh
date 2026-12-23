#!/usr/bin/env bash
# Run the test profile of every template with the real tools (conda environments built by mamba) and record
# successful runs in catalogue/tested.json. Usage: [PROFILE=mamba|conda|docker] tests/realrun.sh <run directory> [template ...]
# A run is recorded only if every task completed AND tests/check-outputs.ts finds the outputs plausible (alignment counts, VCFs, benchmark agreement for public data).
# BCFTOOLS: bcftools used by the output check (default: bcftools on PATH).
# NXF: Nextflow launcher (default: nextflow on PATH).
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
run=${1:?usage: realrun.sh <run directory> [template ...]}
shift || true
templates=("${@:-read_qc assembly_qc short_reads public_variants}")
PROFILE=${PROFILE:-mamba}
RECORD=${RECORD:-1}   # RECORD=0: check only (a record holds one profile per template; the pill stays with the mamba run)
NXF=${NXF:-nextflow}
mkdir -p "$run/conda"
run=$(cd "$run" && pwd)
export NXF_CONDA_CACHEDIR=$run/conda
export MAMBA_ALWAYS_YES=true   # see the README of a generated project
version=$("$NXF" -version | grep -oE 'version [0-9.]+' | cut -d' ' -f2)
# the tool that builds the environments, recorded with every run
case $PROFILE in
    mamba) installer="mamba $(mamba --version | head -1 | grep -oE '[0-9]+\.[0-9.]+')" ;;
    conda) installer="conda $(conda --version | grep -oE '[0-9]+\.[0-9.]+')" ;;
    *) installer=$PROFILE ;;
esac

failed=0
for name in ${templates[@]}; do
    out=$run/$name-$(date +%Y%m%d-%H%M%S)
    node "$repo/src/cli.ts" "$repo/templates/$name.json" "$out" > /dev/null
    # exactly what a user runs: the test profile of the generated project
    if (cd "$out" && "$NXF" run main.nf -profile test,$PROFILE -ansi-log false -work-dir "$out/work" \
            -with-trace trace.txt > run.log 2>&1); then
        # every report gathered by MultiQC must appear among its sources: reports with equal sample names replace each other
        if node "$repo/tests/check-multiqc.ts" "$out" && node "$repo/tests/check-outputs.ts" "$out" && { [ "$RECORD" = 0 ] || node "$repo/tests/record.ts" "$name" "$out" "$version" test,$PROFILE "$installer"; }; then echo "PASS $name: $out"; else echo "FAIL $name: $out"; failed=1; fi
    else
        echo "FAIL $name: $out/run.log"; failed=1
    fi
done
exit $failed
