---
name: biodatum-pipeline
description: Build a genomics pipeline that runs end to end with the Biodatum pipeline builder (Nextflow or Snakemake), writing the tools it lacks to the builder's standard, show it in builder.biodatum.io and optionally contribute new tools. Use when someone asks to create, extend or contribute a Biodatum pipeline or tool.
---

# Build a Biodatum pipeline

The goal is a project that **ran** on small test data, not only code that looks right. Needs Linux, git, Node >= 22.18, conda or mamba,
and Nextflow or Snakemake. Check these first and say what is missing.

## Rules
- A tool you write is code that runs on the user's computer and that nobody has reviewed. **Show `run.sh`, `environment.yml` and the
  version commands of `tool.yml`, and get the user's agreement before running them.**
- Ask before creating environments or downloading more than a few hundred MB.
- Test with public or synthetic data. Never put the user's data, sample names or local paths into tool files, graphs or pull requests.
- Never invent a flag: take flags and defaults from the help of the pinned version.
- Report what ran and what did not. A completed run does not show that the results are scientifically right.

## 1. Get the builder
Use `$BUILDER_DIR` if it is set; otherwise, in a new working folder:
```
git clone https://github.com/biodatum/biodatum-pipeline-builder.git builder
cd builder && npm ci --ignore-scripts && git switch -c my-tools
```
Commands below run in that folder.

## 2. Plan
Ask what is not clear: the question to answer, the input files, single or paired reads, organism and reference, the workflow manager.
Run `node scripts/tools.ts`. List the steps and mark each as **available**, a **setting** of an available tool, or **missing**.
Agree the list with the user before writing anything.

## 3. Write the missing tools
Read `spec/README.md`, `spec/tool.schema.json`, `DEVELOPMENT.md` section 2, and `spec/tools/fastp/` as the example. For each tool write
`spec/tools/<id>/`:
- `tool.yml`, `run.sh` (starts with `set -euo pipefail`, no network, no workflow-manager syntax), `environment.yml` (exact pins from
  `conda-forge` and `bioconda` only);
- `test.json` with small public inputs (`nf-core/test-datasets` pinned to a commit) or files you make in `test/`.
If an nf-core module exists (MIT), use it as the source for pins, ports and the command, and say so in the pull request.
Reuse the data types other tools already use (`reads`, `long_reads`, `bam`, `bai`, `fasta`, `vcf`, `report`, ...), or the steps cannot
be connected.

Show the files, get agreement, then test each tool: `node tests/tool.ts <id> <new folder>`. Fix until it passes.

## 4. Write the graph
Keep it **outside** `spec/`, for example `../pipeline/graph.json` (format: `schema/graph.schema.json`, examples: `templates/`, `spec/examples/`).
Tools are named by their folder. `samples` nodes give the samplesheet columns, `reference` nodes files used by all samples.

## 5. Generate and run
```
node src/cli.ts nextflow ../pipeline/graph.json ../pipeline/project      # or snakemake
```
Run it as its `README.md` says: the test profile if it has one, else a samplesheet you write for small public data.
Read the logs, fix the tool or graph, generate into a new folder and run again. Then check that the outputs hold what they should
(records, counts), not only that the files exist.

## 6. Show it
```
node scripts/view.ts ../pipeline/graph.json ../pipeline/view.graph.json
```
Give the user the file and the link. New tools appear as drafts: they can be seen and rearranged there, not downloaded.

## 7. Contribute (only if the user wants to)
Contributions are public and under the MIT licence; the tool's own licence must allow this use. Only `spec/tools/<id>/` is accepted.
Ask before each step that publishes something (fork, push, pull request).
```
git fetch origin && git switch -c tool-<id> origin/contrib
git add spec/tools/<id> && git commit -m "Add <id>"
node scripts/check-contribution.ts origin/contrib HEAD
gh repo fork biodatum/biodatum-pipeline-builder --remote --remote-name fork
git push -u fork tool-<id>
gh pr create --repo biodatum/biodatum-pipeline-builder --base contrib
```
In the pull request say what was tested and how, and that the code was written with an AI agent. A maintainer reviews it before release.
