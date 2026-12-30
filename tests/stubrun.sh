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
for tool in fastp fastqc multiqc NanoPlot chopper pigz bwa samtools picard gatk mosdepth yak inspector.py craq samtools tabix bcftools python; do
    printf '#!/bin/sh\necho "%s Version: v0.0.0-shim"\n' "$tool" > "$work/shims/$tool"
    chmod +x "$work/shims/$tool"
done

cd "$work/data"
echo "sample,fastq_1,fastq_2,long_reads,assembly,gvcf,long_bam" > samplesheet.csv
for s in s1 s2; do
    for f in ${s}_R1 ${s}_R2 ${s}_long; do echo | gzip > $f.fastq.gz; done
    echo ">c" > $s.fasta
    touch $s.g.vcf.gz $s.long.bam
    echo "$s,$PWD/${s}_R1.fastq.gz,$PWD/${s}_R2.fastq.gz,$PWD/${s}_long.fastq.gz,$PWD/$s.fasta,$PWD/$s.g.vcf.gz,$PWD/$s.long.bam" >> samplesheet.csv
done
echo ">chr" > genome.fasta
touch genome.fai genome.yak genome.dict
printf 'chr20\t0\t100\n' > exons.bed; cp exons.bed genes.bed
echo ">adapter" > adapters.fasta
printf 'gene\trsid\n' > demo.tsv
touch genome.dbsnp genome.mask genome.truth_vcf
mkdir genome.bwa_index
touch genome.bwa_index/genome.amb

failed=0
# every template and test graph: Nextflow stub run, and a Snakemake dry run if SNAKEMAKE is set
for template in ../../../templates/*.json ../../../tests/graphs/*.json; do
    name=$(basename "$template" .json)
    extra=(); config=()
    if grep -q '"param": "panels"' "$template"; then
        kind=bed; ! grep -q '"dataType": "tsv"' "$template" || kind=tsv
        extra+=(--panels "$work/data/*.$kind"); config+=("panels=$work/data/*.$kind")
    fi
    for param in fasta fai dict yak bwa_index dbsnp mask truth_vcf; do
        if grep -q "\"param\": \"$param\"" "$template"; then extra+=("--$param" "$work/data/genome.$param"); config+=("$param=$work/data/genome.$param"); fi
    done
    grep -q '"type": "samples"' "$template" && { extra+=(--input "$work/data/samplesheet.csv"); config+=("input=$work/data/samplesheet.csv"); }
    node ../../../src/cli.ts nextflow "$template" "$work/$name-spec" > /dev/null
    if (cd "$work/$name-spec" && PATH="$work/shims:$PATH" "$NXF" -q run main.nf -stub-run -ansi-log false \
            "${extra[@]}" --max_cpus 4 --max_memory '8.GB' -with-trace trace.txt > run.log 2>&1); then
        echo "PASS $name (nextflow): $(awk 'NR > 1' "$work/$name-spec/trace.txt" | wc -l) tasks"
    else
        echo "FAIL $name (nextflow): $work/$name-spec/run.log"; failed=1
    fi
    [[ -n ${SNAKEMAKE:-} ]] || continue
    node ../../../src/cli.ts snakemake "$template" "$work/$name-smk" > /dev/null
    args=(); (( ${#config[@]} == 0 )) || args=(--config "${config[@]}")
    if (cd "$work/$name-smk" && "$SNAKEMAKE" -n --cores 4 "${args[@]}" > run.log 2>&1); then
        echo "PASS $name (snakemake dry run): $(awk '$1 == "total" { print $2; exit }' "$work/$name-smk/run.log") jobs"
    else
        echo "FAIL $name (snakemake): $work/$name-smk/run.log"; failed=1
    fi
done
# an optional file: the other branch of the IF
for name in flow_if; do
    node ../../../src/cli.ts nextflow "../../../tests/graphs/$name.json" "$work/$name-given" > /dev/null
    if (cd "$work/$name-given" && PATH="$work/shims:$PATH" "$NXF" -q run main.nf -stub-run -ansi-log false --input "$work/data/samplesheet.csv" \
            --bwa_index "$work/data/genome.bwa_index" --adapters "$work/data/adapters.fasta" --max_cpus 4 --max_memory '8.GB' -with-trace trace.txt > run.log 2>&1); then
        echo "PASS $name, file given (nextflow): $(awk 'NR > 1' "$work/$name-given/trace.txt" | wc -l) tasks"
    else
        echo "FAIL $name, file given (nextflow): $work/$name-given/run.log"; failed=1
    fi
    [[ -n ${SNAKEMAKE:-} ]] || continue
    node ../../../src/cli.ts snakemake "../../../tests/graphs/$name.json" "$work/$name-given-smk" > /dev/null
    if (cd "$work/$name-given-smk" && "$SNAKEMAKE" -n --cores 4 --config input="$work/data/samplesheet.csv" bwa_index="$work/data/genome.bwa_index" \
            adapters="$work/data/adapters.fasta" > run.log 2>&1); then
        echo "PASS $name, file given (snakemake dry run): $(awk '$1 == "total" { print $2; exit }' "$work/$name-given-smk/run.log") jobs"
    else
        echo "FAIL $name, file given (snakemake): $work/$name-given-smk/run.log"; failed=1
    fi
done
exit $failed
