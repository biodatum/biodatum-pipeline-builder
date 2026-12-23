#!/usr/bin/env bash
# Generate every template and run it with `-stub-run`: this checks the channel wiring only, not the tools.
# Version commands still run in stub mode, so the tools are replaced by shims; no conda environments are built.
# NXF: Nextflow launcher (default: nextflow on PATH). Samples: two paired-end samples, to exercise the per-sample joins.
set -euo pipefail
cd "$(dirname "$0")/.."
NXF=${NXF:-nextflow}
work=$PWD/build/stub
rm -rf "$work"
mkdir -p "$work/shims" "$work/data"
for tool in fastp fastqc multiqc NanoPlot chopper pigz bwa samtools picard gatk mosdepth yak inspector.py craq; do
    printf '#!/bin/sh\necho "%s Version: v0.0.0-shim"\n' "$tool" > "$work/shims/$tool"
    chmod +x "$work/shims/$tool"
done

cd "$work/data"
echo "sample,fastq_1,fastq_2,long_reads,assembly" > samplesheet.csv
for s in s1 s2; do
    for f in ${s}_R1 ${s}_R2 ${s}_long; do echo | gzip > $f.fastq.gz; done
    echo ">c" > $s.fasta
    echo "$s,$PWD/${s}_R1.fastq.gz,$PWD/${s}_R2.fastq.gz,$PWD/${s}_long.fastq.gz,$PWD/$s.fasta" >> samplesheet.csv
done
echo ">chr" > genome.fasta
touch genome.fai genome.yak
mkdir genome.bwa_index
touch genome.bwa_index/genome.amb

failed=0
for template in ../../../templates/*.json ../../../tests/graphs/*.json; do
    name=$(basename "$template" .json)
    node ../../../src/cli.ts "$template" "$work/$name" > /dev/null
    extra=()
    for param in fasta fai yak bwa_index; do
        if grep -q "\"param\": \"$param\"" "$template"; then extra+=("--$param" "$work/data/genome.$param"); fi
    done
    if (cd "$work/$name" && PATH="$work/shims:$PATH" "$NXF" -q run main.nf -stub-run -ansi-log false \
            --input "$work/data/samplesheet.csv" "${extra[@]}" --max_cpus 4 --max_memory '8.GB' \
            -with-trace trace.txt > run.log 2>&1); then
        echo "PASS $name: $(awk 'NR > 1' "$work/$name/trace.txt" | wc -l) tasks"
    else
        echo "FAIL $name (see $work/$name/run.log)"; failed=1
    fi
done
exit $failed
