#!/usr/bin/env bash
# Run the test profile of every template with the real tools (conda environments built by mamba) and record
# successful runs in catalogue/tested.json. Usage: tests/realrun.sh <run directory> [template ...]
# NXF: Nextflow launcher (default: nextflow on PATH).
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
run=${1:?usage: realrun.sh <run directory> [template ...]}
shift || true
templates=("${@:-read_qc assembly_qc short_reads}")
NXF=${NXF:-nextflow}
mkdir -p "$run/conda"
run=$(cd "$run" && pwd)
export NXF_CONDA_CACHEDIR=$run/conda
export MAMBA_ALWAYS_YES=true   # see the README of a generated project
version=$("$NXF" -version | grep -oE 'version [0-9.]+' | cut -d' ' -f2)

failed=0
for name in ${templates[@]}; do
    out=$run/$name-$(date +%Y%m%d-%H%M%S)
    node "$repo/src/cli.ts" "$repo/templates/$name.json" "$out" > /dev/null
    # exactly what a user runs: the test profile of the generated project
    if (cd "$out" && "$NXF" run main.nf -profile test,mamba -ansi-log false -work-dir "$out/work" \
            -with-trace trace.txt > run.log 2>&1); then
        # every report gathered by MultiQC must appear among its sources: reports with equal sample names replace each other
        if node "$repo/tests/check-multiqc.ts" "$out" && node "$repo/tests/record.ts" "$name" "$out" "$version" test,mamba; then echo "PASS $name: $out"; else echo "FAIL $name: $out"; failed=1; fi
    else
        echo "FAIL $name: $out/run.log"; failed=1
    fi
done
exit $failed
