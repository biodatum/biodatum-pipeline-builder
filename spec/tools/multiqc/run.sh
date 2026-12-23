#!/usr/bin/env bash
set -euo pipefail
# Suffixes removed from sample names, so that the reports of one sample share a row.
multiqc --force \
    --cl-config 'fn_clean_exts: [".gz", ".fastq", ".fq", "_fastqc", ".fastp.json", ".md.metrics", ".metrics.txt", ".mosdepth", ".bam", ".flagstat", "_NanoStats"]' \
    --cl-config 'fn_clean_trim: []' \
    $ARGS "$IN_REPORTS"
