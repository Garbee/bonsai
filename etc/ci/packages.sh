#!/usr/bin/env bash
set -euo pipefail

# Accept literal workspace paths only, never user-supplied pnpm selectors.
paths=$(jq -er '
    select(type == "array" and length > 0) |
    select(all(.[]; . == "." or test("^([a-zA-Z0-9_@-][a-zA-Z0-9_.@ -]*/)*[a-zA-Z0-9_@-][a-zA-Z0-9_.@ -]*$"))) |
    .[]' <<<"${PACKAGES:?expected JSON workspace paths}")
for task in "${@:?expected package script}"; do
    filters=()
    while IFS= read -r dir; do
        defined=$(jq -r --arg task "$task" '.scripts[$task] != null' "$dir/package.json")
        if [[ $defined == true ]]; then
            selector="{$dir}"
            # Build workspace prerequisites before their consumers.
            if [[ $task == build ]]; then
                selector+=...
            fi
            filters+=(--filter "$selector")
        fi
    done <<<"$paths"
    if ((${#filters[@]} == 0)); then
        echo "No selected package defines $task"
        if [[ $task == build && -n ${BUILD_VERSION:-} ]]; then
            exit 1
        fi
        continue
    fi
    pnpm "${filters[@]}" --fail-if-no-match run "$task"
done
