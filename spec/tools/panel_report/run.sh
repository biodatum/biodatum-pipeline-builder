#!/usr/bin/env bash
set -euo pipefail
python - "$IN_PANEL" "$IN_SITES" "$IN_SHORT_READS" "$IN_LONG_READS" "$IN_MASK" "${PREFIX}.panel.tsv" <<'PY'
"""Join panel, positions, short-read genotypes, long-read counts and the reliability mask into one table."""
import csv
import sys

panel, sites, short, long_, mask, out = sys.argv[1:7]


def table(path):
    with open(path) as f:
        return {r["rsid"]: r for r in csv.DictReader((l for l in f if not l.startswith("#")), delimiter="\t", quoting=csv.QUOTE_NONE)}


p, s, l = table(panel), table(short), table(long_)
pos = {f[0]: f[1:] for f in (x.rstrip("\n").split("\t") for x in open(sites))}
reliable = {i: False for i in pos}
for line in open(mask):
    c, a, b = line.split()[:3]
    for i, (chrom, x, _, _) in pos.items():
        if chrom == c and int(a) < int(x) <= int(b):
            reliable[i] = True


def concordance(i, ref, alts):
    """Compare the short-read genotype with the long-read allele fractions (>= 0.2 counts as present; needs >= 8 reads)."""
    nr, na = int(l[i]["long_ref"]), int(l[i]["long_alt"])
    n = nr + na + int(l[i]["long_other"])
    gt = s[i]["short_gt"]
    if n < 8 or "/" not in gt:
        return "not_assessed"
    seen = {k for k, v in (("ref", nr), ("alt", na)) if v / n >= 0.2}
    called = {"ref" if a == ref else "alt" for a in gt.split("/")}
    return "agree" if seen == called else "DISAGREE"


cols = ["gene", "rsid", "chrom", "pos", "ref", "alt", "short_gt", "dp", "gq", "long_ref", "long_alt", "long_other",
        "short_vs_long", "reliable_mask", "allele_note", "source"]
with open(out, "w") as o:
    o.write("\t".join(cols) + "\n")
    for i, r in p.items():
        chrom, x, ref, alt = pos[i]
        row = dict(r, chrom=chrom, pos=x, ref=ref, alt=alt, short_vs_long=concordance(i, ref, alt.split(",")),
                   reliable_mask="yes" if reliable[i] else "NO", **{k: v for k, v in {**s[i], **l[i]}.items() if k != "rsid"})
        o.write("\t".join(str(row[c]) for c in cols) + "\n")
PY
