# Development rules

2026-12-23, draft. Items marked **(proposed)** have not been decided. Why the design is as it is: `DECISIONS.md`.

These rules apply to the manager-agnostic builder developed on `dev`. The generator on `main` still reads `catalogue/modules/` and copies
nf-core and Biodatum modules; for it, `README.md` applies.

## 1. Where things are
| Path | Holds |
|---|---|
| `spec/tools/<id>/` | one tool: `tool.yml`, `run.sh`, `environment.yml` |
| `spec/tool.schema.json` | format of `tool.yml` |
| `spec/README.md` | what `run.sh` can rely on |
| `src/generator/` | graph validation and one generator per workflow manager; no filesystem or browser dependencies |
| `templates/` | pipeline graphs |
| `tests/` | unit, browser, stub and real runs |

A generator only does wiring: it stages the inputs, sets the variables and calls `run.sh`. A tool's command, flags and methods text never
go into a generator.

## 2. Adding a tool
1. Test that it is one step that is useful on its own.
2. Write `tool.yml`, `run.sh` and `environment.yml`; `tool.yml` must pass the schema.
3. In `run.sh`: only the variables in `spec/README.md`, only the output names listed in `tool.yml`, no workflow-manager syntax, and a clear
   error when something is missing.
4. Pin exact versions in `environment.yml` and add the lock file.
5. Check every option's flag and default against the help or source of the **pinned** version.
6. Write the methods text. It describes what `run.sh` does, fixed arguments included; `[...]` marks what the author fills in.
7. Test it: single-end and paired if it takes reads, with and without each optional input, on public or synthetic data.

## 3. Changing a tool
- A version change means editing `environment.yml`, updating the lock file, re-checking options and methods text, and running the tests again.
- A change to `run.sh` means checking the methods text and running the tests again.
- Test records that no longer match the code are removed by the fingerprint, not edited.

## 4. Testing
| Level | Shows | Needed for |
|---|---|---|
| Unit tests (`npm test`) | schema, validation, generated files | every commit |
| Browser test (`npm run test:browser`) | the editor works | merging into `main` |
| Stub run (`npm run test:stub` for Nextflow) | wiring | merging into `main` |
| Real run (`tests/realrun.sh`) | the pipeline completes with the real tools on public data | the "Tested" mark |
| Comparison between managers | the managers give matching results | releasing a manager |

Every test run notes the versions of the workflow manager and of conda or mamba. They go into `catalogue/versions.json`, which the site and
the generated READMEs show; a row is added only for a run that happened.

"Tested" is recorded per workflow manager, only by the tests, never by hand. It means the pipeline completed, not that its results are right.
Snakemake and Ginkgo have no stub or real-run scripts yet; they are written with the generator.

## 5. Matching results **(proposed)**
Run each manager on the same public data, with the same environments and the same CPUs and memory per step, and compare:

| Output | Must be identical |
|---|---|
| Reads (FASTQ) | read names, sequences and qualities, in any order |
| Alignments (BAM) | records, ignoring order among equal positions; headers may differ in `@PG` |
| Variants (VCF) | position, alleles and genotype of every record |
| Reports and metrics | the numbers; dates, paths and command lines may differ |

The CPUs must be equal because some tools, `bwa mem` among them, can give different results with a different number of threads.
A difference is explained and written down, or the manager is not released.

## 6. Branches and release
- Work on `dev` or a branch from it. `main` deploys the live site on every push.
- Before merging into `main`: unit, browser and stub tests and the type check pass, and every template offered has a real run for each
  manager offered.
- Nothing is pushed or merged without review.

`main.nf` and the `Snakefile` end with a `biodatum-pipeline:` comment line holding the graph, which "Open" reads. Edits made by hand to a
generated file are never imported; the editor warns when the file differs from what it writes now.

## 7. Disclaimer
Every file the builder hands out carries the disclaimer of `src/generator/disclaimer.ts` (no warranty, no responsibility of biodatum.io),
as a comment header where the format allows it, and in `DISCLAIMER.md` for the whole project. A new kind of generated file must be
covered there. Modules copied from other projects are not changed.

## 8. Public repository
- No private data, sample names, identifiers or local paths, in files or history. Check before pushing.
- Test data are public or synthetic.
- Each tool keeps its own licence; a tool whose licence restricts use is not added without saying so to the user of the builder.

## 9. Not yet in place
- The editor uses `spec/` only for pipelines made entirely of converted tools (`src/generator/spec/convert.ts`); every other pipeline, and
  `src/cli.ts`, use the old generator. Remove a tool from that table if its definition stops matching the editor's catalogue entry
  (ports and option keys), which no test checks yet.
- No lock files in `spec/`; no test checks `tool.yml` against the schema.
- Runs with environments built from `environment.yml` (2026-12-23; Nextflow 25.04.6 with mamba, Snakemake 9.27.2 with conda 26.7.3) on
  public HG002 reads (chr20:10,000,000-10,200,000). All twelve converted tools, paired-end: the two managers gave identical results
  down to the variant calls; alignments, duplicate marking, VCF records and coverage were also identical to the old generator's
  `short_reads`; all 375 benchmark SNVs of the confident region were called, with no others. Single-end with intervals, known sites,
  adapters and per-base coverage: identical between the managers. Not tried: most settings, several samples, human-scale data.
- **`short_reads` now comes from the new generators, which record no runs and write no test profile: the editor shows it as
  "Not tested". Both are needed before `dev` is merged.**
- No stub or real-run script for these generators; `tests/compare.sh` is run by hand.
- Public data input, lane merging and scatter are not supported by these generators.
- Downloads from the new generators are not fingerprinted, so the editor shows them as "Not tested".
