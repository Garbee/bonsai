#!/usr/bin/env bash
set -euo pipefail
shopt -s inherit_errexit

# Compare production dependency trees without installing historical code
# or loading historical project hooks and package manager settings.
commit=${1:?expected commit}
files=$(git diff-tree --root --first-parent -m --no-commit-id --name-only -r "$commit" -- package.json pnpm-lock.yaml)
[[ -n $files ]] || exit 0
scratch=$(mktemp -d)
trap 'rm -r -- "$scratch"' EXIT

snapshot() {
    local ref=$1 dir=$2
    mkdir "$dir"
    if [[ -n $ref ]] && git cat-file -e "$ref:package.json" 2>/dev/null; then
        git show "$ref:package.json" |
            jq -cS '{dependencies,optionalDependencies,peerDependencies} | with_entries(select(.value != null))' >"$dir/package.json"
    else
        echo '{}' >"$dir/package.json"
    fi
    cat "$dir/package.json"
    if [[ -n $ref ]] && git cat-file -e "$ref:pnpm-lock.yaml" 2>/dev/null; then
        git show "$ref:pnpm-lock.yaml" >"$dir/pnpm-lock.yaml"
        pnpm --dir "$dir" list --lockfile-only --prod --depth Infinity --json |
            jq -cS '.[0] | {dependencies,optionalDependencies} |
                with_entries(select(.value != null)) | walk(if type == "object" then del(.path) else . end)'
    else
        echo '{}'
    fi
}

parents=$(git show -s --format=%P "$commit")
before=$(snapshot "${parents%% *}" "$scratch/before")
after=$(snapshot "$commit" "$scratch/after")
if [[ $before != "$after" ]]; then
    echo Patch
fi
