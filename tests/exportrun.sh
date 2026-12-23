#!/usr/bin/env bash
# Runs the "Export CLI" shell script of a template with the real tools, on the public test data of catalogue/testdata.json.
# Usage: tests/exportrun.sh <run directory> <template name or graph.json> <conda cache directory of an earlier realrun.sh>
# The script runs all samples of the test data that the projects' test profiles use. Each step gets the
# environment of the conda cache that holds the versions of its tool.
# Result: exit 0 if the script ran to its end and left non-empty files; the number of files is printed.
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
run=${1:?run directory}; template=${2:?template}; cache=${3:?conda cache directory}
mkdir -p "$run"; run=$(cd "$run" && pwd)
graph=$repo/templates/$template.json
[[ -f $template ]] && { graph=$(realpath "$template"); }
name=$(basename "$template" .json); dir=$run/export-$name-$(date +%Y%m%d-%H%M%S); mkdir -p "$dir/data" "$dir/out"
node "$repo/tests/export-script.ts" "$graph" "$dir/data" "$(realpath "$cache")" > "$dir/commands.sh"
# download the test data and put it in place of the addresses
get() { local file=$dir/data/$(basename "$1"); [[ -e $file ]] || curl -sSfL --retry 3 -o "$file" "$1"; printf '%s' "$file"; }
cp "$dir/commands.sh" "$dir/commands.local.sh"
while IFS=$'\t' read -r variable url; do
    sed -i "s#^$variable=.*#$variable=$(get "$url")#" "$dir/commands.local.sh"
done < "$dir/data/variables.tsv"
input=()
if [[ -f $dir/data/samplesheet.urls.csv ]]; then
    while IFS= read -r line; do
        IFS=, read -r -a cells <<< "$line"
        for i in "${!cells[@]}"; do [[ ${cells[i]} != https://* ]] || cells[i]=$(get "${cells[i]}"); done
        (IFS=,; printf '%s\n' "${cells[*]}")
    done < "$dir/data/samplesheet.urls.csv" > "$dir/data/samplesheet.csv"
    input=("$dir/data/samplesheet.csv")
fi
(cd "$dir/out" && bash "$dir/commands.local.sh" "${input[@]}") > "$dir/run.log" 2>&1 || { echo "FAIL $name: see $dir/run.log"; tail -5 "$dir/run.log"; exit 1; }
find "$dir/out/results" -type f -empty ! -path "*/multiqc_data/*" ! -name "*.bed" | grep . && { echo "FAIL $name: empty output files"; exit 1; } || true
echo "PASS $name: $(find "$dir/out" -type f | wc -l) files in $dir/out"
