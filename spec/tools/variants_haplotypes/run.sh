#!/usr/bin/env bash
set -euo pipefail
python - "$IN_PANEL" "$IN_SITES" "$IN_READS" "${PREFIX}.haplotypes.tsv" <<'PY'
"""Haplotypes of the panel groups from reads that span every site of a group."""
import sys
from collections import Counter, defaultdict

panel, sites, reads, out = sys.argv[1:5]
rows = [l.rstrip("\n").split("\t") for l in open(panel) if not l.startswith("#")]
head = rows[0]
groups = defaultdict(list)
for r in rows[1:]:
    d = dict(zip(head, r))
    if d["haplotype_group"] not in ("", "."):
        groups[d["haplotype_group"]].append(d["rsid"])
info = {f[0]: (int(f[2]), f[3], f[4].split(",")) for f in (l.rstrip("\n").split("\t") for l in open(sites))}
per_read = defaultdict(dict)
for line in open(reads):
    name, rsid, allele = line.rstrip("\n").split("\t")
    per_read[name][rsid] = allele
with open(out, "w") as o:
    o.write("group\tsites_in_position_order\treference\thaplotype\treads\tclean_reads\tspanning_reads\n")
    for group, ids in groups.items():
        ids = sorted(ids, key=lambda i: info[i][0])
        spanning = [d for d in per_read.values() if all(i in d for i in ids)]
        # clean = a listed REF or ALT allele at every site of the group
        h = Counter("|".join(d[i] for i in ids) for d in spanning if all(d[i] == info[i][1] or d[i] in info[i][2] for i in ids))
        total = sum(h.values())
        refhap = "|".join(info[i][1] for i in ids)
        if not total:
            o.write(f"{group}\t{','.join(ids)}\t{refhap}\tnone_clean\t0\t0\t{len(spanning)}\n")
        for hap, k in h.most_common():
            o.write(f"{group}\t{','.join(ids)}\t{refhap}\t{hap}\t{k}\t{total}\t{len(spanning)}\n")
PY
