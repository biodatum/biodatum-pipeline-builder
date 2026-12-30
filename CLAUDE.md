# Biodatum pipeline builder

Browser-only editor that generates Nextflow and Snakemake projects. Live at https://builder.biodatum.io.
Read `DEVELOPMENT.md` (rules and gaps) and `DECISIONS.md` (why) before changing things.

## Rules
- This repository is public. No private data, sample names, identifiers or local paths, in files or history. Test data are public or synthetic.
- A push to `main` deploys the live site: release only when asked. Keep `contrib` up to date (`git push origin main:contrib`).
- Never publish a `run.sh` from a contribution without reading it.
- "Tested" marks are written only by `tests/realrun.sh`.
- Ask before real runs that build conda environments (several GB).

## Commands
    npm run bundle        # after changing spec/, templates/ or catalogue/
    npx tsc --noEmit && npm test
    npm run test:browser  # before pushing
    NXF=<nextflow> SNAKEMAKE=<snakemake> npm run test:stub   # wiring; needs Java for Nextflow
    node tests/tool.ts <tool> <empty dir>                    # one tool with its test.json
    tests/realrun.sh <run dir> [template ...]                # real tools; records the Tested marks

Stub runs check wiring only. New generator features need a real run: two bugs passed the stubs and failed only there
(a FOR restriction silently dropped; inputs named `short`/`long`, which are Groovy keywords).
