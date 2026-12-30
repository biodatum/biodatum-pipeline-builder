#!/usr/bin/env bash
set -euo pipefail
ln -s "$(readlink -f "$IN_TRUTH")" truth.vcf.gz
python -c 'import pysam; pysam.tabix_index("truth.vcf.gz", preset="vcf", force=True)'
python - "$IN_TABLE" truth.vcf.gz "$IN_BED" "${PREFIX}.truth.tsv" <<'PY'
"""Compare the short-read panel genotypes with a truth VCF inside its high-confidence BED."""
import sys
import pysam

table, truth, bed, out = sys.argv[1:5]
t = pysam.VariantFile(truth)
regions = [(c, int(a), int(b)) for c, a, b in (l.split()[:3] for l in open(bed))]
with open(table) as f, open(out, "w") as o:
    head = f.readline().rstrip("\n").split("\t")
    o.write("rsid\tshort_gt\ttruth_gt\tresult\n")
    for line in f:
        r = dict(zip(head, line.rstrip("\n").split("\t")))
        pos = int(r["pos"])
        if not any(c == r["chrom"] and a < pos <= b for c, a, b in regions):
            o.write(f"{r['rsid']}\t{r['short_gt']}\tNA\toutside_benchmark\n")
            continue
        gt = f"{r['ref']}/{r['ref']}"
        for v in t.fetch(r["chrom"], pos - 1, pos):
            if v.pos == pos:
                gt = "/".join(v.alleles[a] for a in v.samples[0]["GT"])
        same = sorted(gt.split("/")) == sorted(r["short_gt"].split("/"))
        o.write(f"{r['rsid']}\t{r['short_gt']}\t{gt}\t{'match' if same else 'MISMATCH'}\n")
PY
rm truth.vcf.gz truth.vcf.gz.tbi
