# Design note: FOR, IF / ELSE and the Cartesian product

2026-12-30, proposal. Nothing here is implemented, and the code snippets have not been run.

## Why
A diagram today connects steps that each run once per sample, or once over everything (a step with a `many` input, such as MultiQC).
It cannot say "once per chromosome", "only if a file is given" or "every panel against every sample".

## One idea underneath: what a step runs once for
Call it the step's **unit**: once, per sample, per sample × chromosome, per sample × panel. FOR and × change the unit; a `many` input removes
one. The builder computes the unit of every link, shows it, and refuses connections that do not fit.

## Symbols
Flow control (grey boxes) decides whether or how often steps run. An operator (small round symbol) decides which inputs are paired.

### FOR: a grey box around steps
```
                   ╔ FOR each chromosome ═╗
reads → align ───→ ║  call ──→ filter     ║ ───→ merge → VCF
                   ╚══════════════════════╝
                      ▲ list: chromosomes, an interval file, or names typed in
```
- Everything inside runs once per sample and per item of the list.
- A link leaving the box carries one file per item and must end at a `many` input. The merging tool sorts; the order of arrival is not fixed.
- No box inside a box.
- A tool can be inside only if it can be restricted to the item, for example GATK `-L`. `tool.yml` has to declare how.

### IF / ELSE: a grey split
```
                        ┌─ yes ──→ truth_check
report ──→ [ IF given ] ┤
                ▲       └─ no ───→ (nothing, or another step)
            truth file
```
- Inputs: the data, and the file that is tested. Outputs: `yes` and `no`. Unused outputs are allowed.
- The only condition is "this file is given". Conditions on results are out of scope.
- A step behind a branch that is not taken is skipped, and so is everything that depends on it.
- A `many` input collects what exists, so a combined report is still made.
- **Joining:** one ordinary input may take a link from both `yes` and `no` of the same IF, because exactly one of them produces a file. The
  data types must match. Otherwise an input still takes one link.

### × : the Cartesian product
```
samples ──┐
          (×)──→ genotype ──→ report
panels  ──┘
```
- Without it, inputs are matched by sample, as now. With it, every item on one side meets every item on the other.
- Everything after it runs once per pair, until a `many` input collects.
- The second side needs a source the builder does not have: a **set of files** (`panels/*.tsv`), one item per file.
- Output names need both names (`<sample>.<panel>`), or results overwrite each other.

## Graph format
New node types `for`, `if` and `product`; a `parent` field puts a step inside a `for` box. Existing graph files stay valid. A builder or a
skill that does not know the new types refuses the file, which is the safe behaviour.

## Translation
| Symbol | Nextflow | Snakemake |
|---|---|---|
| FOR | `in.combine(channel.fromList(chromosomes))`, then `groupTuple` before the merge | a wildcard `{chrom}`, `expand` over it in the merge rule |
| IF, file for the whole run | `if (params.truth) { ... } else { ... }`, then `mix` to join | `if config.get("truth"):` in the rule's input function |
| IF, file per sample | `branch` on the sample, then `mix` | an input function per sample |
| × | `combine` | `expand(..., sample=SAMPLES, panel=PANELS)` |

All conditions and lists are known when the pipeline starts, so neither Nextflow recursion nor Snakemake checkpoints are needed.

## Work needed
- Graph schema, validation (units, joining), both generators, editor (boxes, resizing, moving steps in and out), methods text, skill.
- The Nextflow generator joins per-sample inputs with `failOnMismatch: true`; that has to allow for skipped samples.
- For `variant_panel` also: GVCF and aligned long reads as sample inputs, the file set, and tool definitions for its steps and glue.

## Suggested order
1. Units in validation and on the links (no new symbols).
2. FOR over chromosomes, with HaplotypeCaller and a VCF merge tool.
3. IF / ELSE.
4. ×, the file set, then `variant_panel` as the test.

## Open questions
- Is joining two branches on one input clear enough, or should there be an explicit end symbol?
- Do FOR items come only from a list given at the start, or also from a step's output (for example intervals computed from the reference)?
  The second is much harder to generate.
- What should the "Tested" mark mean for a pipeline with an IF: both branches run?
