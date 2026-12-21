#!/usr/bin/env bash
# Runs the "Export commands" shell script of a template with the real tools, on the public test data of catalogue/testdata.json.
# Usage: tests/exportrun.sh <run directory> <template> <conda cache directory of an earlier realrun.sh>
# The script is made for one sample with paired-end reads (READS_1, READS_2, optional LONG_READS, ASSEMBLY); the tools come from the
# environments of the conda cache (all env-*/bin directories are put on PATH, which is enough for a test, not for real use).
# Result: exit 0 if the script ran to its end and left non-empty files; the list of files is printed.
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
run=${1:?run directory}; template=${2:?template}; cache=${3:?conda cache directory}
mkdir -p "$run"; run=$(cd "$run" && pwd)
dir=$run/export-$template-$(date +%Y%m%d-%H%M%S); mkdir -p "$dir/data" "$dir/out"
node "$repo/tests/export-script.ts" "$repo/templates/$template.json" "$dir/data" > "$dir/commands.sh"
# a sample from the test data: bacterial (short + long reads + assembly) unless the template needs human reads
. "$dir/data/variables.env"
for v in READS_1 READS_2 LONG_READS ASSEMBLY; do [ -n "${!v:-}" ] && { curl -sSfL -o "$dir/data/$(basename "${!v}")" "${!v}"; }; done
export PATH=$(for d in "$cache"/env-*/bin; do printf '%s:' "$d"; done)$PATH
sed -e "s#^READS_1=.*#READS_1=$dir/data/$(basename "${READS_1:-x}")#" -e "s#^READS_2=.*#READS_2=$dir/data/$(basename "${READS_2:-x}")#" \
    -e "s#^LONG_READS=.*#LONG_READS=$dir/data/$(basename "${LONG_READS:-x}")#" -e "s#^ASSEMBLY=.*#ASSEMBLY=$dir/data/$(basename "${ASSEMBLY:-x}")#" \
    "$dir/commands.sh" > "$dir/commands.local.sh"
(cd "$dir/out" && bash "$dir/commands.local.sh") > "$dir/run.log" 2>&1 || { echo "FAIL $template: see $dir/run.log"; tail -5 "$dir/run.log"; exit 1; }
find "$dir/out" -type f -empty | grep . && { echo "FAIL $template: empty output files"; exit 1; } || true
echo "PASS $template: $(find "$dir/out" -type f | wc -l) files in $dir/out"
