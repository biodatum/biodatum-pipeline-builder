#!/usr/bin/env bash
set -euo pipefail
mkdir bwa
bwa index $ARGS -p bwa/genome "$IN_FASTA"
