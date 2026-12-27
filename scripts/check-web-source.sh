#!/usr/bin/env bash
set -euo pipefail

web=${1:?expected an independent Web checkout}
sha=$(cat openapi/web.commit)
[[ $sha =~ ^[a-f0-9]{40}$ ]] || { echo 'Expected a full Web commit' >&2; exit 1; }
[[ $(git -C "$web" cat-file -t "$sha") == commit ]]
git -C "$web" merge-base --is-ancestor "$sha" refs/remotes/origin/main
git -C "$web" show "$sha:openapi/web.openapi.json" | cmp - openapi/web.openapi.json
