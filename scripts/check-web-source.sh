#!/usr/bin/env bash
set -euo pipefail

web=${1:?expected an independent Web checkout}
sha=$(cat openapi/web.commit)
[[ $sha =~ ^[a-f0-9]{40}$ ]] || { echo 'Expected a full Web commit' >&2; exit 1; }
[[ $(git -C "$web" cat-file -t "$sha") == commit ]]
git -C "$web" merge-base --is-ancestor "$sha" refs/remotes/origin/main
git -C "$web" show "$sha:openapi/web.openapi.json" | cmp - openapi/web.openapi.json
# A legacy pair has no name projection on either side. For current contracts
# the listing grammar must come from the same commit as the OpenAPI snapshot.
names=src/domain/market/market-names.json
if [[ -e $names || -n $(git -C "$web" ls-tree "$sha" -- src/market-names.json) ]]; then
    git -C "$web" show "$sha:src/market-names.json" |
        pnpm exec prettier --stdin-filepath "$names" |
        cmp - "$names"
fi
