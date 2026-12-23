#!/usr/bin/env python3
"""Synthetic test data with a known answer for yak qv.

A random 100 kb genome, error-free 150 bp reads at 40x from it, and an "assembly" that is the genome with 100 substitutions.
One error per 1000 bases is a consensus quality of QV 30.

Run in this folder, then build the k-mer table with the module's yak version:
    python3 make_data.py && yak count -b0 -t1 -o reads.yak reads.fa && rm reads.fa
"""
import gzip
import random

LENGTH, ERRORS, READ, DEPTH = 100_000, 100, 150, 40
rng = random.Random(1)
genome = "".join(rng.choice("ACGT") for _ in range(LENGTH))

# evenly spread, so that no two errors share a k-mer
assembly = list(genome)
for i in range(ERRORS):
    at = i * (LENGTH // ERRORS) + LENGTH // ERRORS // 2
    assembly[at] = rng.choice([b for b in "ACGT" if b != assembly[at]])

with gzip.GzipFile("assembly.fa.gz", "wb", mtime=0) as out:
    out.write((">synthetic\n" + "".join(assembly) + "\n").encode())

# reads wrap around the end, so that the ends are covered like the rest
ring = genome + genome[:READ]
with open("reads.fa", "w") as out:
    for i in range(LENGTH * DEPTH // READ):
        start = rng.randrange(LENGTH)
        out.write(f">r{i}\n{ring[start:start + READ]}\n")
