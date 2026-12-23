#!/usr/bin/env bash
set -euo pipefail
# CRAQ needs an uncompressed assembly; gzip -f passes a file that is not compressed through
# in a folder of its own, so that it cannot be written over the input
mkdir craq_input
gzip -cdf "$IN_ASSEMBLY" > craq_input/assembly.fa
# An index has to lie next to its BAM. CRAQ follows links and then expects the real file name, so the link keeps it.
beside() { # <folder> <bam> <bai>: prints the path of the BAM to use
    local name
    name=$(basename "$(realpath "$2")")
    mkdir "$1"
    ln -s "$(realpath "$2")" "$1/$name"
    ln -s "$(realpath "$3")" "$1/$name.bai"
    printf '%s\n' "$1/$name"
}
long=$IN_LONG_READS
[[ -z $IN_LONG_INDEX ]] || long=$(beside long_bam "$IN_LONG_READS" "$IN_LONG_INDEX")
short=$IN_SHORT_READS1${IN_SHORT_READS2:+,$IN_SHORT_READS2}
[[ -z $IN_SHORT_INDEX ]] || short=$(beside short_bam "$IN_SHORT_READS1" "$IN_SHORT_INDEX")
if [[ -n $IN_LONG_INDEX && -n $IN_SHORT_INDEX && $(basename "$long") == $(basename "$short") ]]; then
    echo "CRAQ cannot use two BAM files with the same name: $(basename "$long")" >&2
    exit 1
fi
out=$PREFIX
craq -g craq_input/assembly.fa -sms "$long" -ngs "$short" -t "$THREADS" -D "$out" $ARGS
# CRAQ can exit with status 0 after errors, so the reports are checked
test -s "$out"/runAQI_out/out_final.Report
test -s "$out"/LRout/LR_sort.depth || { echo "ERROR: CRAQ did not analyse the long reads" >&2; exit 3; }
test -s "$out"/SRout/SR_sort.depth || { echo "ERROR: CRAQ did not analyse the short reads" >&2; exit 3; }
awk 'NR > 1 { found = 1 } END { exit !found }' "$out"/runAQI_out/out_regional.Report || { echo "ERROR: CRAQ produced no per-sequence results" >&2; exit 3; }
for f in out_final.Report out_regional.Report out_regional.AQI.bdg; do cp "$out/runAQI_out/$f" "${PREFIX}.craq.$f"; done
for f in "$out"/runAQI_out/{locER,strER}_out/*.bed; do [[ ! -e $f ]] || cp "$f" "${PREFIX}.craq.$(basename "$f")"; done
