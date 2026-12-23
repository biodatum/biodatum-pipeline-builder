#!/usr/bin/env bash
# Compare the results of the same graph run by two workflow managers (DEVELOPMENT.md section 5).
# Usage: tests/compare.sh <results A> <results B>   (needs samtools and bcftools, or SAMTOOLS= / BCFTOOLS=)
set -euo pipefail
a=${1:?usage: compare.sh <results A> <results B>}
b=${2:?usage: compare.sh <results A> <results B>}
SAMTOOLS=${SAMTOOLS:-samtools}
BCFTOOLS=${BCFTOOLS:-bcftools}

content() {
    case $1 in
        *.fastq.gz) gzip -dc "$1" | paste - - - - | LC_ALL=C sort ;;
        *.bam) "$SAMTOOLS" view "$1" | LC_ALL=C sort ;;
        *.vcf.gz) "$BCFTOOLS" query -f '%CHROM\t%POS\t%REF\t%ALT[\t%GT]\n' "$1" ;;
        *) LC_ALL=C sort "$1" ;; # MultiQC general statistics
    esac
}

files() { (cd "$1" && find . \( -name '*.fastq.gz' -o -name '*.bam' -o -name '*.vcf.gz' -o -name multiqc_general_stats.txt \) | LC_ALL=C sort); }

diff <(files "$a") <(files "$b") || { echo "FAIL: the two runs have different result files"; exit 1; }
n=0; failed=0
while read -r f; do
    n=$((n + 1))
    x=$(content "$a/$f" | md5sum); y=$(content "$b/$f" | md5sum)
    if [[ $x == "$y" ]]; then echo "same $f"; else echo "DIFF $f"; failed=1; fi
done < <(files "$a")
(( n > 0 )) || { echo "FAIL: nothing to compare"; exit 1; }
exit $failed
