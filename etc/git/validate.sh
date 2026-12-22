#!/usr/bin/env bash
set -euo pipefail

commit=${1:?expected commit}
message=$(git show -s --format=%B "$commit")
target=$(bash etc/git/commit-msg.sh --stdin <<<"$message")
if [[ -n $target ]]; then
    parent=$(git rev-parse "$commit^")
    if ((${#target} != ${#commit})) || ! git merge-base --is-ancestor "$target" "$parent"; then
        echo "Revert target $target must precede $commit in history" >&2
        exit 1
    fi
    # Replay the inverse change without touching the working tree.
    before=$(git show -s --format=%P "$target")
    if [[ -z $before ]]; then
        before=$(git mktree </dev/null)
    fi
    if ! expected=$(git merge-tree --write-tree --merge-base="$target" "$parent" "${before%% *}") ||
        [[ $expected != "$(git rev-parse "$commit^{tree}")" ]]; then
        echo "Expected a pure revert of $target" >&2
        exit 1
    fi
fi

if [[ ${2:-} == --json ]]; then
    git interpret-trailers --parse <<<"$message" |
        jq -Rsc --arg id "$commit" --arg revert "$target" '
            split("\n") | {id:$id, revert:$revert,
              bump: (map(select(startswith("Version-Bump: ")) | ltrimstr("Version-Bump: "))[0] // ""),
              notes: map(select(startswith("Changelog: ")) | ltrimstr("Changelog: "))}'
fi
