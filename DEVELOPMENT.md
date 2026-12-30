# Development rules

2026-12-23, draft. Items marked **(proposed)** have not been decided. Why the design is as it is: `DECISIONS.md`.

The editor builds every project from `spec/`, for Nextflow and Snakemake.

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
| Stub run (`npm run test:stub`; set `SNAKEMAKE=` for the Snakemake dry runs) | wiring | merging into `main` |
| Real run (`tests/realrun.sh`) | the pipeline completes with the real tools on public data | the "Tested" mark |
| Comparison between managers | the managers give matching results | releasing a manager |

Every test run notes the versions of the workflow manager and of conda or mamba. They go into `catalogue/versions.json`, which the site and
the generated READMEs show; a row is added only for a run that happened.

"Tested" is recorded per workflow manager, only by the tests, never by hand. It means the pipeline completed, not that its results are right.
`tests/realrun.sh` runs each workflow's built-in test with both managers. Ginkgo has no scripts yet.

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
- Maintainer work happens on a branch from `main`. `main` deploys the live site on every push.
- `contrib` receives pull requests from others (`CONTRIBUTING.md`). Nothing moves from `contrib` to `main` without the maintainer reading
  every changed `run.sh`, `environment.yml`, `tool.yml` and `test.json`. Keep `contrib` up to date with `main`.
- `.github/workflows/pr-policy.yml` runs after `PR test` (`workflow_run`) with the files of `main` and may mark commits: it must never
  check out or run files of a pull request. `pr-test.yml` runs them and must never get secrets. No self-hosted runners.
  (GitHub blocks `pull_request_target` in public repositories by default.)
- Actions are pinned to commits.
- Before merging into `main`: unit, browser and stub tests and the type check pass, and every template offered has a real run for each
  manager offered.
- Nothing is pushed or merged without review.

"Open" takes a project `.zip` (its `pipeline.graph.json`) or a saved `.graph.json`, never a single workflow file. Edits made by hand to the
code are not imported; for a zip, a changed `main.nf` or `Snakefile` gives a warning. Other files of the zip are not compared yet.

## 7. Disclaimer
Every file the builder hands out carries the disclaimer of `src/generator/disclaimer.ts` (no warranty, no responsibility of biodatum.io),
as a comment header where the format allows it, and in `DISCLAIMER.md` for the whole project. A new kind of generated file must be
covered there. Modules copied from other projects are not changed.

## 8. Public repository
- No private data, sample names, identifiers or local paths, in files or history. Check before pushing.
- Test data are public or synthetic.
- Each tool keeps its own licence; a tool whose licence restricts use is not added without saying so to the user of the builder.

## 9. State and gaps (2026-12-23)
All 18 tools of the editor and the public-data source are in `spec/`; all five workflows build for Nextflow and Snakemake.

Tested with environments built from `environment.yml` (Nextflow 25.04.6 with mamba 2.6.2, Snakemake 9.27.2 with conda 26.7.3):
- the built-in test of Read QC, Assembly QC, Short reads: variants and Public data: variants, both managers, recorded in `tested.json`;
  public data: 374 benchmark SNVs, 374 called, 374 shared;
- outputs of the two managers compared: identical, except logs, the versions table (Snakemake writes one file per step), and the order of
  reads filtered by multi-threaded `chopper` (same reads; NanoPlot then lists ties differently);
- trim and align, and every short-read tool in one graph, on HG002 reads: identical between the managers;
- CRAQ on BAM input, one index per sample, and FastQC on short and long reads in one pipeline: run with both managers, not compared.

Gaps:
- "Trim and align" has no test (no public test set with a BWA index) and shows "Not tested".
- The palette, settings and methods preview still read `catalogue/modules/`; a unit test checks that versions, settings and outputs agree.
- Compared with its projects, the new ones have no `nextflow_schema.json`, `modules.json` or example samplesheet.
- One read layout per pipeline: a samplesheet cannot mix single-end and paired samples, which the old projects allowed.
- No lock files in `spec/`; no test checks `tool.yml` against the schema.
- Not tried: most settings, several samples per run with the real tools, human-scale data, `-profile conda` for Nextflow.
- Lane merging and scatter are not supported.

## Bricks
`tests/brick.sh <tool> <nf-modules checkout> <run dir>` writes the module of a tool that has a `brick.yml`: `main.nf`, `meta.yml`,
`environment.yml`, the script as `templates/<tool>.sh` (from `run.sh`) and the tests of `spec/tools/<tool>/brick/`. The snapshot and the lock
file live in nf-modules. Only for tools nf-core does not have; required single-file inputs only, so far.
