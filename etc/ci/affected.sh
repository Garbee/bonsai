#!/usr/bin/env bash
set -euo pipefail

base=$(git rev-parse --verify --end-of-options "${1:?expected base}^{commit}")
git merge-base "$base" HEAD >/dev/null
directories() {
    pnpm "$@" list --depth -1 --json | jq -ce --arg root "$PWD" '
        [.[] | .path | if . == $root then "." else ltrimstr($root + "/") end]
        | unique | select(length > 0)'
}
all=$(directories -r)

# Include intermediate commits and both sides of moves. If the graph
# changed at any point, the final graph alone cannot narrow the range.
owners=$(git log --format= --name-only -z --no-renames --diff-merges=first-parent "$base..HEAD" |
    jq -Rsc --argjson dirs "$all" '
        split("\u0000") | map(select(length > 0)) | unique |
        map(. as $file |
            if test("(^|/)(package.json|pnpm-workspace.yaml|pnpm-lock.yaml|Cargo.toml|Cargo.lock)$")
            then "."
            else [$dirs[] as $dir | select($file | startswith($dir + "/")) | $dir]
                | max_by(length) // "."
            end) | unique')

# A manual run on the base itself is a full validation.
if jq -e 'length == 0 or index(".") != null' <<<"$owners" >/dev/null; then
    echo "$all"
    exit 0
fi

filters=(--filter '{.}')
while IFS= read -r dir; do
    filters+=(--filter "...{./$dir}")
done < <(jq -r '.[]' <<<"$owners")
directories "${filters[@]}"
