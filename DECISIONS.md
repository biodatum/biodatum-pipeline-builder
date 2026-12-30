# Design decisions

Newest first within each section. A decision is changed by adding a new dated entry that says which one it replaces.

## Decided

| Date | Decision | Reason | Consequence |
|---|---|---|---|
| 2026-12-30 | Templates and glue steps live in this repository. A tool that only makes sense inside one workflow is allowed in `spec/tools/`. | One place for what the builder generates. | Replaces the open question below; `variant_panel` is a template here. |
| 2026-12-30 | Flow control: FOR box, IF/ELSE on a file given at start, and the Cartesian product as an operator (`design/flow-control.md`). | Workflows with loops and branches can be drawn. | No single-script export for them. |
| 2026-12-30 | `spec/tools/` is the only tool definition; `catalogue/modules/` is removed. Tools are named by their folder (`fastp`), former names still open. | A tool is written once, by the maintainer or a contributor. | Generated projects are unchanged. |
| 2026-12-30 | A graph may describe draft tools (ports only, no code). They can be drawn and shared, not downloaded. | Users see a pipeline before its tools are released, and no unreviewed code reaches the site. | See `schema/graph.schema.json`. |
| 2026-12-30 | Contributions from others go to the branch `contrib` through pull requests with automatic checks; only the maintainer moves them to `main`. | `main` deploys the live site, and a tool is a shell script that users run. | See `CONTRIBUTING.md`. A contribution is limited to `spec/tools/<id>/`. |
| 2026-12-23 | Biodatum Bricks (`biodatum/nf-modules`) are fed from `spec/`: an export writes nf-core compatible, tested, ready-to-use modules, only for tools nf-core does not have. A brick works without the builder or a generated pipeline. `tests/brick.sh` writes a brick only if nf-test (stub, mamba, Docker), nf-core lint, the command comment and the lock file pass. So far `yak/qv`. | One source per tool, proven in the tested workflows. | Replaces the plan that new modules go to nf-modules first and from there into the builder. Bricks without a `spec/` tool stay hand-written. |
| 2026-12-23 | "Open" takes a project `.zip` or a `.graph.json`, not a single `main.nf` or `Snakefile`. | A single script cannot be checked against its project, and offering it suggests that any pipeline can be opened. | Importing pipelines made elsewhere is not offered. |
| 2026-12-23 | "Export CLI" and the command in the side panel come from each tool's `run.sh`. | A hand-written second copy of the commands could differ from what the pipelines run. | The exported script holds every step's script, so it is longer; `src/generator/commands.ts` has no per-tool code. |
| 2026-12-23 | All tools and workflows of the editor are built from `spec/`, for both managers. The old generator stays in the repository until removing it is decided. | Asked for: migrate all tools and workflows. | Projects no longer contain nf-core or nf-modules copies. |
| 2026-12-23 | Every generated file carries a disclaimer: free of charge, no warranty, biodatum.io not responsible. | Users run the files at their own risk. | Comment header plus `DISCLAIMER.md`; copied third-party modules stay unchanged. |
| 2026-12-23 | The website states the Snakemake, Nextflow and conda/mamba versions everything was tested with. | Users need to know which versions are known to work. | `catalogue/versions.json` feeds the site and the generated READMEs; a new test with new versions adds a row. |
| 2026-12-23 | One read layout (single-end or paired) per pipeline, chosen in the builder. | Output names differ between layouts, and Snakemake needs them fixed. | A samplesheet cannot mix layouts. |
| 2026-12-23 | The new design is developed on the branch `dev` and merged into `main` after testing. | A push to `main` deploys the live site. | `main` keeps the current generator until then. |
| 2026-12-23 | The builder may stop using nf-core modules and `biodatum/nf-modules`, on condition that the generated Nextflow pipeline is still modular: one module per tool, delivered with the pipeline. | Users should get modules they can read and reuse. | Generated modules follow nf-core conventions but are not nf-core modules; `nf-core modules update` does not apply to them. |
| 2026-12-23 | Each tool is described in a data file that the generators read (`tool.yml`): command line, methods text, versions, options. | One place per tool, for every workflow manager. | The builder maintains every command itself. |
| 2026-12-23 | Snakemake output must use the same tool versions as Nextflow and give matching results on the public test data. Ginkgo, if added, may promise less. | | A comparison between managers is part of testing. |
| 2026-12-23 | The builder is manager-agnostic: Nextflow and Snakemake, with Ginkgo to be evaluated. How a pipeline is wired does not matter. | Give users the choice and make developing a pipeline as easy as possible. | |

## Proposed, in the draft under `spec/`, not yet confirmed
- The command is a bash script (`run.sh`) next to `tool.yml`, not a string inside it.
- `environment.yml` is the only place where versions are written.
- `run.sh` gets its inputs through environment variables; arguments that need quoting are fixed inside it.
- Snakemake gets its own rules, not snakemake-wrappers.
- Snakemake is built before Ginkgo; Ginkgo starts as a small trial.

## Open
- What does `biodatum/workflows` still hold now that templates live here?
- `biodatum/workflows` `DEVELOPMENT.md` tells developers to use the nf-core module where one exists, which no longer holds for the builder.
- Further ideas for the builder, still to be discussed.

## 2026-12-23: help in the page
"How to run" says what to install and what to type, for the chosen workflow manager. The test and run sections are taken from the README
of the project as it would be downloaded, so the page and the download cannot disagree. It opens by itself after a browser's first
project download.

## 2026-12-23: the old generator is removed
All tools are built from `spec/`, so the generator that copied nf-core and Biodatum modules, its command line (`src/cli.ts` is now the
`spec/` one), `modules/local/` and `npm run fetch` are gone. Methods paragraphs of the Biodatum Bricks that are not generated are no longer
compared with the catalogue here.
