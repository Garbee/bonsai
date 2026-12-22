#!/usr/bin/env bash
set -euo pipefail

base=$(git rev-parse --verify --end-of-options "${1:?expected base}^{commit}")
head=$(git rev-parse --verify --end-of-options "${2:?expected head}^{commit}")
range=$base..$head
commits=$(git rev-list --reverse "$range")
[[ -n $commits ]] || exit 0

while IFS= read -r commit; do
    echo "Checking $commit"
    bash etc/git/validate.sh "$commit"
done <<<"$commits"

git diff --check "$base...$head"
betterleaks git --redact --revision="$range"
