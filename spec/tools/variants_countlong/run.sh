#!/usr/bin/env bash
set -euo pipefail
ln -s "$(readlink -f "$IN_BAM")" linked.bam
python -c 'import pysam; pysam.index("linked.bam")'
python - "$IN_SITES" linked.bam none 20 "${PREFIX}.long.tsv" "${PREFIX}.reads.tsv" <<'PY'
"""Allele counts per panel site in an alignment (MAPQ >= min_mapq), and the allele each read carries."""
import sys
import pysam

sites, aln, ref_fa, min_mapq, out_counts, out_reads = sys.argv[1:7]
bam = pysam.AlignmentFile(aln, reference_filename=None if ref_fa == 'none' else ref_fa)
with open(out_counts, "w") as oc, open(out_reads, "w") as orr:
    oc.write("rsid\tlong_ref\tlong_alt\tlong_other\n")
    orr.write("read\trsid\tallele\n")
    for line in open(sites):
        rsid, chrom, pos, ref, alts = line.rstrip("\n").split("\t")
        pos = int(pos)
        alts = alts.split(",")
        n = {"ref": 0, "alt": 0, "other": 0}
        for col in bam.pileup(chrom, pos - 1, pos, truncate=True, min_base_quality=0,
                              min_mapping_quality=int(min_mapq), stepper="samtools"):
            for pr in col.pileups:
                if pr.is_refskip:
                    continue
                if pr.is_del:
                    a = "-"
                else:
                    a = pr.alignment.query_sequence[pr.query_position]
                    # Neighbouring indels (common in noisy long reads) do not change the base of an SNV site.
                    if any(len(x) != len(ref) for x in alts):  # indel site: decide by the indel after the anchor base
                        if pr.indel:
                            a = next((x for x in alts if len(x) == len(ref) + pr.indel), "other")
                        elif a == ref[0]:
                            a = ref
                k = "ref" if a == ref else "alt" if a in alts else "other"
                n[k] += 1
                orr.write(f"{pr.alignment.query_name}\t{rsid}\t{a}\n")
        oc.write(f"{rsid}\t{n['ref']}\t{n['alt']}\t{n['other']}\n")
PY
rm linked.bam linked.bam.bai
