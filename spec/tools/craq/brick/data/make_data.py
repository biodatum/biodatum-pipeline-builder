#!/usr/bin/env python3
"""Synthetic test data with a known answer for CRAQ.

A random 120 kb genome with error-free reads from it, and an "assembly" in which two blocks are swapped:
genome A B C is assembled as A C B (40 kb each). The assembly is wrong at the joins at 40 kb and 80 kb.

    python3 make_data.py

The BAM files (minimap2 2.28-r1209, samtools 1.20):
    minimap2 -ax map-ont -t1 --seed 11 assembly.fa.gz long.fastq.gz | samtools sort --no-PG -o long.bam - && samtools index long.bam
    minimap2 -ax sr -t1 --seed 11 assembly.fa.gz short_1.fastq.gz short_2.fastq.gz | samtools sort --no-PG -o short.bam - && samtools index short.bam
"""
import gzip
import random

BLOCK = 40_000
rng = random.Random(1)
genome = "".join(rng.choice("ACGT") for _ in range(3 * BLOCK))
a, b, c = (genome[i * BLOCK:(i + 1) * BLOCK] for i in range(3))
PAIR = str.maketrans("ACGT", "TGCA")


def write(name, text):
    with gzip.GzipFile(name, "wb", mtime=0) as out:
        out.write(text.encode())


def reads(name, records):
    write(name, "".join(f"@{i}\n{s}\n+\n{'I' * len(s)}\n" for i, s in records))


def fragment(length):
    """A random piece of the genome, on either strand."""
    start = rng.randrange(len(genome) - length)
    piece = genome[start:start + length]
    return piece if rng.random() < 0.5 else piece.translate(PAIR)[::-1]


write("assembly.fa.gz", ">synthetic\n" + a + c + b + "\n")
reads("long.fastq.gz", [(f"l{i}", fragment(rng.randrange(6_000, 10_000))) for i in range(len(genome) * 20 // 8_000)])
pairs = [fragment(400) for _ in range(len(genome) * 20 // 300)]
reads("short_1.fastq.gz", [(f"s{i}/1", p[:150]) for i, p in enumerate(pairs)])
reads("short_2.fastq.gz", [(f"s{i}/2", p[-150:].translate(PAIR)[::-1]) for i, p in enumerate(pairs)])
