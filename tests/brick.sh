#!/usr/bin/env bash
# Writes the Biodatum Bricks module of a tool into a checkout of nf-modules, only if every check passes.
# Usage: tests/brick.sh <tool of spec/tools> <nf-modules directory> <run directory>
# The module is built and checked in a copy of the checkout: nf-test with a stub run, conda (mamba) and Docker,
# nf-core lint, the command comment and the lock file. Needs nf-test, nextflow, mamba, nf-core and docker on PATH.
set -euo pipefail
builder=$(cd "$(dirname "$0")/.." && pwd)
tool=${1:?tool}; repo=$(realpath "${2:?nf-modules directory}"); run=${3:?run directory}
mkdir -p "$run"; run=$(realpath "$run")
copy=$run/brick-$tool-$(date +%Y%m%d-%H%M%S)
git clone -q --no-hardlinks "$repo" "$copy"
# what is not committed yet is checked too
git -C "$repo" diff HEAD --binary | git -C "$copy" apply --allow-empty
[[ ! -d $repo/test_data ]] || cp -r "$repo/test_data" "$copy/"
module=$(node "$builder/src/brick.ts" "$tool" "$copy"); module=${module#"$copy/"}
cd "$copy"
# a file that .gitignore hides would pass here and be missing for everyone else
ignored=$(git ls-files -o -i --exclude-standard -- "$module")
[[ -z $ignored ]] || { echo "ERROR: .gitignore of nf-modules hides files of the module:" >&2; echo "$ignored" >&2; exit 1; }
export NFT_WORKDIR=$run/nf-test NXF_CONDA_CACHEDIR=${NXF_CONDA_CACHEDIR:-$run/conda} MAMBA_ALWAYS_YES=true
# without a committed snapshot the first run makes it, and the second run has to repeat it
ci=--ci
if [[ ! -f $module/tests/main.nf.test.snap ]]; then ci=; echo "new snapshot: review it before committing"; fi
for profile in mamba docker; do
    echo "== nf-test, $profile"
    nf-test test "$module" --profile "$profile" $ci
    ci=--ci
done
echo "== lint"
nf-core modules lint "${module#modules/biodatum/}"
python3 bin/check_command_comments.py
bin/check_locks.sh
rm -rf "$repo/$module"
mkdir -p "$repo/$(dirname "$module")"
cp -r "$module" "$repo/$module"
echo "PASS: $repo/$module"
