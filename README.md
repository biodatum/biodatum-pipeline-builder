# biodatum-pipeline-builder

Draw a genomics pipeline in the browser and download it as a Nextflow or Snakemake project, or as one shell script.
Live at https://builder.biodatum.io, in active development. Everything runs in the browser; nothing is uploaded unless you share or request a pipeline.

## What you get
| Download | Content |
|---|---|
| Project (.zip) | one module or rule per tool, pinned conda environments, a test profile where public data fit, methods text, disclaimer |
| Export CLI | a bash script that runs each tool's script for all samples, from a folder or a samplesheet; you install the tools |

"✓ Tested" means that exactly this code completed all tasks on small public data (`catalogue/tested.json`). It does not mean that the
results are right, or that it works at real scale. The page shows the tested Nextflow, Snakemake and conda/mamba versions.

## Use
```
npm ci
npm run dev                                      # editor on http://localhost:5173
npm run build                                    # static site in dist/ (npm run preview to serve it)
node src/cli.ts <nextflow|snakemake> <graph.json> <new directory>    # a project without the editor
npm test                                         # unit tests
npm run test:browser                             # build, then drive the editor in Chromium
NXF=nextflow npm run test:stub                   # stub-run every template and test graph
tests/realrun.sh <run dir> [template ...]        # test profiles with real tools, both managers; records successful runs
tests/exportrun.sh <run dir> <template|graph.json> <conda cache>   # runs the 'Export CLI' script on all test samples
tests/brick.sh <tool> <nf-modules checkout> <run dir>             # writes a Biodatum Bricks module, only if its checks pass
```
Node >= 22.18. `VITE_LEARN_URL=http://localhost:4321 npm run dev` points the learn links at a local copy.

## Build pipelines with an AI agent
`skills/biodatum-pipeline/` is a skill for agents that can run commands ("Get Skill" in the editor, or copy the folder to `~/.claude/skills/` for Claude Code). It
builds a pipeline with these tools, writes the missing ones, runs the result on small data and shows it in the editor.

## Layout
| Path | Content |
|---|---|
| `spec/tools/<id>/` | one tool: `tool.yml`, `run.sh`, `environment.yml`; `brick.yml` and `brick/` if it is also a Brick |
| `src/generator/spec/` | planner and one generator per workflow manager |
| `src/editor/` | React Flow editor; `model.ts` holds the graph operations without UI |
| `catalogue/` | test data, test records, tested versions, learn links |
| `templates/` | the workflows offered in the editor |
| `panels/`, `testdata/` | variant lists for the panel workflow; small public or synthetic test files |
| `skills/` | the agent skill |
| `tests/` | unit, browser, stub and real runs |

Design decisions: `DECISIONS.md`. Rules for adding tools and the current gaps: `DEVELOPMENT.md`. A test plan for users: `TESTING.md`.

## Checks on 2026-12-23
- 66 unit tests and 18 browser checks pass; type check passes.
- `read_qc`, `assembly_qc`, `short_reads` and `public_variants` completed their test profiles with Nextflow 25.04.6 (mamba 2.6.2) and
  Snakemake 9.27.2 (conda 26.7.3). `public_variants` found all 374 benchmark SNVs of its HG002 region and no others.
- `trim_align` has no test (no public test set with a BWA index). It ran on HG002 reads with identical results from both managers.
- "Export CLI" scripts ran for the four tested workflows and two other designs.
- Not tested: most settings, several samples at real scale, human genomes, other operating systems, browsers other than Chromium.

## Rules
- User-supplied text is restricted to safe characters before it enters generated code. Extra arguments are listed before a file or link
  that carries them is opened.
- Public test data only. Never data from a private genome.

## Deployment
`.github/workflows/deploy.yml` tests, builds and publishes `dist/` to GitHub Pages on every push to `main`. The browser test is not run
there: run `npm run test:browser` before pushing.

## Licence
MIT (`LICENSE`). Each wrapped tool keeps its own licence.
