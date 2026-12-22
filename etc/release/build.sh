#!/usr/bin/env bash
set -euo pipefail

dir=${RUNNER_TEMP:?}/train
tip=$(jq -er .tip "$dir/state")
if [[ ! -d $dir/tree ]]; then
    git worktree add --quiet --detach "$dir/tree" "$tip"
fi
[[ $(git -C "$dir/tree" rev-parse HEAD) == "$tip" ]]
(
    cd "$dir/tree"
    pnpm install --frozen-lockfile --ignore-scripts
    pnpm run check
)

bash etc/release/archive.sh
