#!/usr/bin/env bash
# Runs the "Export CLI" shell script of a template with the real tools, on the public test data of catalogue/testdata.json.
# Usage: tests/exportrun.sh <run directory> <template> <conda cache directory of an earlier realrun.sh>
# The script runs one sample: the first one of the test data that the projects' test profiles use. Each step gets the
# environment of the conda cache that holds the versions of its tool.
# Result: exit 0 if the script ran to its end and left non-empty files; the list of files is printed.
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
run=${1:?run directory}; template=${2:?template}; cache=${3:?conda cache directory}
mkdir -p "$run"; run=$(cd "$run" && pwd)
dir=$run/export-$template-$(date +%Y%m%d-%H%M%S); mkdir -p "$dir/data" "$dir/out"
node "$repo/tests/export-script.ts" "$repo/templates/$template.json" "$dir/data" "$(realpath "$cache")" > "$dir/commands.sh"
# download the test data and put it in place of the script's placeholders
cp "$dir/commands.sh" "$dir/commands.local.sh"
while IFS=$'\t' read -r name url; do
    file=$dir/data/$name-$(basename "$url")
    curl -sSfL --retry 3 -o "$file" "$url"
    sed -i "s#^$name=.*#$name=$file#" "$dir/commands.local.sh"
done < "$dir/data/variables.tsv"
(cd "$dir/out" && bash "$dir/commands.local.sh") > "$dir/run.log" 2>&1 || { echo "FAIL $template: see $dir/run.log"; tail -5 "$dir/run.log"; exit 1; }
find "$dir/out/results" -type f -empty ! -path "*/multiqc_data/*" ! -name "*.bed" | grep . && { echo "FAIL $template: empty output files"; exit 1; } || true
echo "PASS $template: $(find "$dir/out" -type f | wc -l) files in $dir/out"
