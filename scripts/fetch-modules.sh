#!/usr/bin/env bash
# Fetch the module files named in catalogue/ at the commits pinned in catalogue/sources.json into .cache/.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .cache
for source in nf-core biodatum; do
    read -r url commit < <(node -p "const s=require('./catalogue/sources.json')['$source']; s.url+' '+s.commit")
    dir=.cache/$source
    [ -d "$dir/.git" ] || { git init -q "$dir"; git -C "$dir" remote add origin "$url"; }
    [ "$(git -C "$dir" rev-parse -q --verify refs/pinned || true)" = "$commit" ] || {
        git -C "$dir" fetch -q --depth 1 origin "$commit"
        git -C "$dir" update-ref refs/pinned "$commit"
    }
    paths=(LICENSE)
    while read -r p; do paths+=("$p"); done < <(node -e "
        const fs=require('fs')
        for (const f of fs.readdirSync('catalogue/modules')) {
            const id=JSON.parse(fs.readFileSync('catalogue/modules/'+f)).id
            if (id.startsWith('$source/')) console.log('modules/'+id)
        }")
    git -C "$dir" checkout -q "$commit" -- "${paths[@]}"
    echo "$source @ $commit: $((${#paths[@]} - 1)) modules"
done
