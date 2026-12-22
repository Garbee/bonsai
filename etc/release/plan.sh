#!/usr/bin/env bash
set -euo pipefail
shopt -s inherit_errexit

# Read original main commit IDs in order, even for a stabilized release.
head=$(git rev-parse HEAD)
history=$(bash etc/release/history.sh)
graduate=${1:-false}
commits=$(cat)
changes() {
    [[ -n $commits ]] || return 0
    while IFS= read -r commit; do
        if jq -e --arg id "$commit" '.picks | index($id) != null' <<<"$history" >/dev/null; then
            continue
        fi
        entry=$(bash etc/git/validate.sh "$commit" --json)
        if jq -e '.bump == "" and .revert == ""' >/dev/null <<<"$entry"; then
            bump=$(bash etc/release/dependencies.sh "$commit")
            if [[ $bump == Patch ]]; then
                entry=$(jq -c '.bump="Patch" | .inferred=true' <<<"$entry")
            fi
        fi
        echo "$entry"
    done <<<"$commits"
}

changes | jq -sc --argjson history "$history" --argjson graduate "$graduate" \
    --arg head "$head" -f etc/release/plan.jq
