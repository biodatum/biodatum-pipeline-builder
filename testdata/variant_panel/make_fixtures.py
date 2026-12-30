#!/usr/bin/env python
"""Invented data on an invented contig, to exercise the awkward cases:
syn1 heterozygous SNV, half of the reads with an insertion right after it; syn2 homozygous reference inside a GVCF block;
syn3 heterozygous 1-bp deletion. syn1 and syn2 form a haplotype group. Needs pysam."""
import os
import pysam

os.chdir(os.path.dirname(os.path.abspath(__file__)))
seq = list("ACGT" * 100)
seq[99], seq[149], seq[199], seq[200] = "A", "C", "A", "T"   # 1-based 100, 150, 200-201
ref = "".join(seq)
open("demo.tsv", "w").write("gene\trsid\thaplotype_group\tallele_note\tsource\nDEMO\tsyn1\tg\tsynthetic\tnone\nDEMO\tsyn2\tg\tsynthetic\tnone\nDEMO\tsyn3\t.\tsynthetic\tnone\n")
head = "##fileformat=VCFv4.2\n##contig=<ID=chrT,length=400>\n"
fmt = '##FORMAT=<ID=GT,Number=1,Type=String,Description="GT">\n##FORMAT=<ID=DP,Number=1,Type=Integer,Description="DP">\n##FORMAT=<ID=GQ,Number=1,Type=Integer,Description="GQ">\n##INFO=<ID=END,Number=1,Type=Integer,Description="end">\n##ALT=<ID=NON_REF,Description="any">\n'
cols = "#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO"
open("dbsnp.vcf", "w").write(head + cols + "\nchrT\t100\tsyn1\tA\tG\t.\t.\t.\nchrT\t150\tsyn2\tC\tT\t.\t.\t.\nchrT\t200\tsyn3\tAT\tA\t.\t.\t.\n")

def bgz(name, body):
    open(name, "w").write(body)
    pysam.tabix_index(name, preset="vcf", force=True)

bgz("sample.g.vcf", head + fmt + cols + "\tFORMAT\tS\n"
    "chrT\t100\t.\tA\tG,<NON_REF>\t500\t.\t.\tGT:DP:GQ\t0/1:20:99\n"
    "chrT\t140\t.\t%s\t<NON_REF>\t.\t.\tEND=160\tGT:DP:GQ\t0/0:20:60\n" % ref[139] +
    "chrT\t200\t.\tAT\tA,<NON_REF>\t500\t.\t.\tGT:DP:GQ\t0/1:20:99\n")
bgz("truth.vcf", head + fmt + cols + "\tFORMAT\tS\nchrT\t100\t.\tA\tG\t.\t.\t.\tGT\t0/1\nchrT\t200\t.\tAT\tA\t.\t.\t.\tGT\t0/1\n")
open("mask.bed", "w").write("chrT\t0\t400\n")
header = {"HD": {"VN": "1.6", "SO": "coordinate"}, "SQ": [{"SN": "chrT", "LN": 400}]}
with pysam.AlignmentFile("long.bam", "wb", header=header) as bam:
    for i in range(20):
        alt = i % 2 == 1
        s = list(ref[50:250])
        if alt:
            s[99 - 50] = "G"
        cigar = [(0, 200)]
        ins = i % 4 < 2          # insertion right after syn1 in both allele classes
        if ins:
            s[100 - 50:100 - 50] = list("TT")
            cigar = [(0, 50), (1, 2), (0, 150)]
        if alt:                  # delete the T at 201 (1-based)
            k = 200 - 50 + (2 if ins else 0)
            del s[k]
            left = 150 - (1 if ins else 0) * 0
            done = sum(n for op, n in cigar[:-1] if op == 0)
            n_before = 200 - 50 - done
            cigar[-1:] = [(0, n_before), (2, 1), (0, 200 - done - n_before - 1)]
        a = pysam.AlignedSegment(bam.header)
        a.query_name, a.query_sequence, a.flag = f"r{i:02d}", "".join(s), 0
        a.reference_id, a.reference_start, a.mapping_quality, a.cigartuples = 0, 50, 60, cigar
        a.query_qualities = pysam.qualitystring_to_array("I" * len(s))
        bam.write(a)
pysam.index("long.bam")
