# Contributing a tool

```
your fork -> pull request -> contrib -> review and release by the maintainer -> main -> live site
```

Open pull requests against **`contrib`**, not `main`. They are public: no private data, sample names or local paths. Contributions are
under the MIT licence (`LICENSE`), and the tool's own licence must allow this use.

## What a pull request may contain
Only files of tools, in `spec/tools/<id>/`:

| File | Content |
|---|---|
| `tool.yml` | inputs, outputs, resources, options, methods text (`spec/tool.schema.json`) |
| `run.sh` | the command (`spec/README.md` lists the variables it gets); starts with `set -euo pipefail` |
| `environment.yml` | exact pins, `<channel>::<name>=<version>`, from `conda-forge` and `bioconda` |
| `test.json` | test cases; see `spec/tools/fastp/test.json` |
| `test/` | small synthetic or public input files (at most 1 MB each) |

`run.sh` may not use the network, install software, run inline programs or use paths outside its work folder.

`test.json` is a list of cases: `name`, `inputs` (input id -> list of files) and optionally `args`. A file is `test/<name>` or a
`nf-core/test-datasets` address pinned to a commit. A tool that takes reads needs a single-end and a paired case.

## Checks
They start once the maintainer has allowed them to run. `policy` follows `test`.

| Check | Runs your code |
|---|---|
| `policy`: allowed files, format, version pins, script rules, ShellCheck | no |
| `test`: unit tests, then the tool on its test cases without network | yes |

Passing checks does not mean that a tool is accepted: the maintainer reads every script, environment, flag and methods text.

To run them before opening the pull request (commit first):
```
node scripts/check-contribution.ts origin/contrib HEAD
node tests/tool.ts <id> <new work directory>
```

A new tool appears in the editor when the maintainer releases it to `main`. Until then, a pipeline can show it as a draft tool.
