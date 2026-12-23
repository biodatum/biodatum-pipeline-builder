# biodatum-pipeline-builder

> Branch `dev`: the editor now builds Nextflow and Snakemake projects from `spec/`; see [DEVELOPMENT.md](DEVELOPMENT.md). The text below
> describes the generator on `main`.

Compose genomics pipelines from tested modules in the browser and download a Nextflow project.

Status (2026-12-02): phases 1 (generator) and 2 (editor) done; deployed to https://builder.biodatum.io (in active development; the page and every downloaded README show the commit and its date). The three templates have run with the real tools on small public data.

## Use
```
npm ci
npm run fetch                                   # module files at the pinned commits -> .cache/
npm run dev                                     # editor on http://localhost:5173
VITE_LEARN_URL=http://localhost:4321 npm run dev  # the same, with learn links to a local copy
npm run build                                   # static site in dist/ (npm run preview to serve it)
node src/cli.ts templates/short_reads.json out/ # generate a project without the editor
npm test                                        # unit tests
npm run test:browser                            # build, then drive the editor in Chromium
NXF=nextflow npm run test:stub                  # stub-run every template and test graph
NXF=nextflow tests/realrun.sh <run dir>         # test profiles with real tools (PROFILE=mamba|conda); checks outputs (tests/check-outputs.ts); records successful runs
tests/exportrun.sh <run dir> <template|graph.json> <conda cache>   # runs the 'Export CLI' script with real tools on all test samples
```
Node >= 22.18 (runs TypeScript directly); dependencies pinned in `package.json`. Nextflow >= 25.04. The generator itself has no dependencies.

## Layout
| Path | Content |
|---|---|
| `catalogue/sources.json` | pinned commits of nf-core/modules and biodatum/nf-modules (v0.1.0) |
| `catalogue/modules/` | one hand-written description per module: process arguments, typed ports, outputs, common settings, methods text |
| `src/generator/` | graph validation and code generation; no filesystem or browser dependencies |
| `src/editor/` | React Flow editor; `model.ts` holds the graph operations without UI |
| `catalogue/learn.json` | tools with a page on learn.biodatum.io (graduation hat on their steps); empty for now: nothing links to the learn site yet |
| `catalogue/testdata.json` | public test data (pinned URLs) for the generated `test` profile |
| `catalogue/tested.json` | successful end-to-end runs, written by `tests/record.ts`; drives the "Tested" pill |
| `src/cli.ts`, `src/load.ts` | Node wrapper |
| `scripts/bundle-modules.ts` | packs the pinned module files for the browser (`src/editor/generated/`, not committed) |
| `schema/graph.schema.json` | format of a pipeline graph |
| `templates/` | `short_reads`, `read_qc` (short and long reads), `assembly_qc` |
| `tests/` | unit tests, extra test graphs, `stubrun.sh`, `realrun.sh`, `check-multiqc.ts`, `browser.ts` |

## Checks on 2026-12-02 (Nextflow 25.04.6, Node 22.22.3, mamba 2.6.2)
- 33 unit tests pass; type check passes (`tsc`).
- Browser test (Playwright, headless Chromium): the short-read pipeline built by clicking downloads 41 files identical to the command line; templates, argument check, delete, reload, rejected file, floating search, collapsible headings, code view, settings with methods text, command line and export, undo and open, panel width, and phone width pass; no console errors or external requests. Not tested: dragging from the tool list, dragging a connection, removing a connection, other browsers.
- Stub runs pass for the 3 templates and 2 test graphs (two samples). Tool version commands are replaced by shims, so this checks wiring only.
- `nextflow lint` on the generated projects: no errors (run before the file-naming changes).
- Real runs 2026-12-21, `-profile test,mamba`, Nextflow 25.04.6: `read_qc` (10 tasks), `assembly_qc` (4), `short_reads` (16) on nf-core/test-datasets @ 3583d74, and `public_variants` (11 tasks; HG002 chr20:10,000,000-10,200,000 fetched from the Genome in a Bottle bucket). All tasks completed; MultiQC used every collected report.
- Output checks (`tests/check-outputs.ts`, run before a run is recorded): alignment counts, fastp reports and VCFs are plausible; for public data the calls are compared with the benchmark: 374 benchmark SNVs in the confident regions, 374 called, 374 shared (recall 1.000, precision 1.000; one region, 30x). The nf-core human test data align only about 2 % to their reference, so `short_reads` is a wiring test, not a variant-calling test: use `public_variants` for the latter.
- `samtools flagstat` ran for real in `public_variants`: 41,552 reads, 99.8 % mapped.
- `-profile test,conda` (fresh conda cache, `RECORD=0`): `assembly_qc` and `public_variants` pass, including the benchmark check. `read_qc` and `short_reads` were not run with conda. The generated projects have no container profile.
- The "Export commands" script of `read_qc` ran to its end on the test data with the real tools (`tests/exportrun.sh`): 77 files, none empty. Not run for the other templates. (Script of the old, hand-written export.)
- 2026-12-23, branch `dev`: "Export CLI" runs each tool's `run.sh` for every sample. Its scripts for `read_qc`, `assembly_qc`, `short_reads`, `public_variants` and two other designs ran on the test data (`tests/exportrun.sh`), and folder input was run for `short_reads`. Compared with the Snakemake test runs at the same thread count, the files compared (logs, pictures, indexes and MultiQC's JSON and source list left out) are the same except for what follows from the order of multi-threaded `chopper` output. `trim_align` was not run (no test data).
- 2026-12-21 (later): pin of `biodatum/nf-modules` moved to release v0.2.0 (9dd18de; Methods paragraphs, CI fixes); `assembly_qc` and `public_variants` re-run with `-profile test,mamba` and re-recorded. `tests/methods-source.test.ts` checks that every maintained module (biodatum/*, local/*) has a `// Methods:` paragraph that names the catalogue version and whose DOIs also appear in the catalogue methods text. nf-core modules keep their methods text in the catalogue.
- Not tested: human-sized inputs (memory defaults unverified); other regions of HG002; other operating systems.

## Found by the real runs
- mamba 2 waits for confirmation when Nextflow builds an environment, so the run hangs; `export MAMBA_ALWAYS_YES=true` (written into generated READMEs). `conda.createOptions` is not applied to YAML environments in Nextflow 25.04.6.
- Reports with the same name replace each other in MultiQC without any error. Steps now put their name in file names, MultiQC gets an explicit suffix list, and `check-multiqc.ts` tests it.
- Environments are cached by path, so every new project directory builds its own (about 8-13 GB each time).

## Editor
- Static page; the pipeline is kept in the browser (localStorage) and can be saved and opened as a JSON file. Nothing is uploaded; a Content-Security-Policy restricts the page to its own files.
- `Ctrl+F` or `Ctrl+K` (⌘ on a Mac) opens a floating search that adds steps; it replaces the browser's page find. `Ctrl+T` cannot be used: browsers reserve it.
- Headings in the tool list collapse and are remembered per browser.
- Code view of `main.nf`: line numbers, highlighting (own small tokenizer, `code.ts`), text size 9-24 px; clicking a step marks and scrolls to its lines.
- The right panel is resizable (drag its left edge, arrow keys, double-click to reset; 240-720 px, remembered).
- Not yet: touch-friendly editing on phones, deployment (phase 4).

## Settings and methods text
- Each step has common settings as form fields, a "Use default settings" switch (own values are kept but not applied) and "Extra arguments" for the rest. Only values that differ from the tool's own defaults are passed. The builder's own choices (chopper `-q 10 -l 500`, mosdepth `--no-per-base`, CRAQ `-x map-ont`) show as the default.
- samtools, `bwa index` and the sequence dictionary have no settings.
- Methods: draft text per step and for the pipeline; values come from the settings and some optional inputs, `[...]` is for the author, and a bold note says what it covers. No citations.
- Command line: per step and for the pipeline; "Export CLI" writes a bash script that takes a samplesheet (or, for one kind of file, a folder) and runs each tool's `spec/tools/<id>/run.sh` with the variables the projects set (`src/generator/commands.ts`). No resume, no parallel steps, tools installed by the user.
- Extra arguments: a flag that has a field is refused in any known spelling; paths starting with "/" or containing ".." are refused; opening a file lists its extra arguments first. Relative names can still overwrite files in a step's work folder, including staged input links.
- Undo/redo (buttons, Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y), up to 100 steps, not kept after a reload.
- Flags and defaults were read from the source of the pinned versions (fastp, mosdepth, chopper, NanoPlot, FastQC, bwa, part of Picard and GATK) or from local help of the same or an older version (GATK 4.6.1, Picard 3.3, yak 0.1, Inspector 1.3.1, CRAQ 1.0.9, MultiQC 1.34).
- All settings changed at once were accepted on synthetic data by local fastp 0.24, bwa 0.7.18, Picard 3.3, mosdepth 0.3.11, GATK 4.6.1, yak 0.1 and MultiQC 1.34. Not run: FastQC, NanoPlot, chopper, Inspector, CRAQ, and none of the pinned versions that differ from those.
- Updating a module's version means re-checking its settings (a test compares the version numbers).

## Test profile and "Tested" pill
- A pipeline whose inputs are covered by a set in `testdata.json` gets `assets/test_samplesheet.csv` and a `test` profile (4 CPUs, 15 GB): `nextflow run main.nf -profile test,mamba`. Nextflow downloads the data. Data: nf-core/test-datasets (MIT) @ 3583d74, referenced by URL, not copied.
- Memory: in the 2026-12-02 runs `yak count` (`-b 37`) peaked at 16.1 GB and Picard at 7.9 GB (4.5 GB with the test profile on 2026-12-03).
- "✓ Tested" means: this exact code completed all tasks on that data. It does not mean the results are right, or that it works at real scale. The fingerprint covers everything that affects execution (not name, description, layout); any other change to steps, settings, step names or the generator shows "Not tested".
- Records come only from `tests/realrun.sh`. 2026-12-03: the three templates ran with `-profile test,mamba` (Nextflow 25.04.6, mamba 2.6.2) and are recorded: `read_qc` 10, `assembly_qc` 4, `short_reads` 16 tasks, all completed; MultiQC used every collected report. `-profile conda`: not tested. After the test profile was added: 36 unit tests, browser test, type check and stub runs pass; `-profile test -stub-run` of the 3 templates downloaded the inputs and completed.

## Public data input
"Public reads (region)" fetches a region of HG002 (Genome in a Bottle) while the pipeline runs: reads, that chromosome's reference and the benchmark variants (`src/generator/public.ts`, modules in `modules/local/giab/`). Only listed datasets and plain region strings (autosomes, at most 2 Mb) are accepted, because they end up in commands. 2026-12-03: `templates/public_variants.json` ran with `-profile test,mamba` (10 tasks); on 440 benchmark variants of the default region none was missed or extra at 30x. Not checked for other regions.

## Rules
- User-supplied text is restricted to safe characters before it enters generated code.
- Catalogue `config` entries are trusted Groovy: review them like code.
- Reference files are combined with sample channels; per-sample files are joined by sample and a missing file is an error.
- Public test data only. Never data from a private genome.

## Deployment
`.github/workflows/deploy.yml` tests, builds and publishes `dist/` to GitHub Pages on every push to `main` (the repository must be public on a free plan). The browser test is not run there: run `npm run test:browser` before pushing.

## Licence
MIT (`LICENSE`). Copied modules are MIT; each wrapped tool keeps its own licence.
