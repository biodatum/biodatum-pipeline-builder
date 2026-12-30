#!/usr/bin/env bash
# Run the test profile of every workflow, for both managers, with the real tools and record successful runs in
# catalogue/tested.json. Usage: tests/realrun.sh <run directory> [template ...]
# A run is recorded only if every task completed AND tests/check-outputs.ts finds the outputs plausible.
# MANAGERS (default "nextflow snakemake"); NXF: Nextflow launcher; SNAKEMAKE: snakemake (with a conda >= 24.7.1 next to it or on PATH);
# BCFTOOLS: bcftools for the output check; RECORD=0: check only.
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
run=${1:?usage: realrun.sh <run directory> [template ...]}
shift || true
templates=("${@:-read_qc assembly_qc short_reads trim_align public_variants optional_adapters chromosome_variants region_coverage variant_panel}")
MANAGERS=${MANAGERS:-nextflow snakemake}
RECORD=${RECORD:-1}
NXF=${NXF:-nextflow}
SNAKEMAKE=${SNAKEMAKE:-snakemake}
mkdir -p "$run/conda" "$run/conda-smk"
run=$(cd "$run" && pwd)
export NXF_CONDA_CACHEDIR=$run/conda
export MAMBA_ALWAYS_YES=true   # see the README of a generated project

failed=0
for name in ${templates[@]}; do
    for manager in $MANAGERS; do
        # trim_align needs a ready BWA index, which no public test data set provides
        if [[ $name == trim_align ]]; then echo "SKIP trim_align: no test data with a BWA index"; continue; fi
        out=$run/$name-$manager-$(date +%Y%m%d-%H%M%S)
        node "$repo/src/cli.ts" "$manager" "$repo/templates/$name.json" "$out" > /dev/null
        # exactly what a user runs: the test of the generated project
        if [[ $manager == nextflow ]]; then
            version=$("$NXF" -version | grep -oE 'version [0-9.]+' | cut -d' ' -f2)
            installer="mamba $(mamba --version | head -1 | grep -oE '[0-9]+\.[0-9.]+')"
            (cd "$out" && "$NXF" run main.nf -profile test,mamba -ansi-log false -work-dir "$out/work" -with-trace trace.txt > run.log 2>&1) && ok=1 || ok=0
        else
            version=$("$SNAKEMAKE" --version)
            installer="conda $(PATH="$(dirname "$SNAKEMAKE"):$PATH" conda --version | grep -oE '[0-9]+\.[0-9.]+')"
            config=(); [[ ! -f $out/test/config.yaml ]] || config=(--configfile test/config.yaml)
            (cd "$out" && PATH="$(dirname "$SNAKEMAKE"):$PATH" "$SNAKEMAKE" --use-conda --conda-prefix "$run/conda-smk" --cores 4 "${config[@]}" > run.log 2>&1) && ok=1 || ok=0
        fi
        if [[ $ok == 1 ]] && { [[ $manager != nextflow ]] || node "$repo/tests/check-multiqc.ts" "$out"; } \
            && node "$repo/tests/check-outputs.ts" "$out" \
            && { [[ $RECORD == 0 ]] || node "$repo/tests/record.ts" "$name" "$out" "$manager" "$version" "$installer"; }; then
            echo "PASS $name $manager: $out"
        else
            echo "FAIL $name $manager: $out/run.log"; failed=1
        fi
    done
done
exit $failed
