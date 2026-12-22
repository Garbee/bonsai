#!/usr/bin/env bash
set -euo pipefail

tag=${1:?Expected a release tag}
number='(0|[1-9][0-9]*)'
if [[ ! $tag =~ ^v$number\.$number\.$number$ ]]; then
    echo "Enter a version number such as 1.2.3 without the v prefix." >&2
    exit 1
fi

# Keep the stable tag chain readable by release:preview.
previous=$(bash etc/release/history.sh | jq -r .previous)
metadata="Release-Base: $(git rev-parse HEAD)"
if [[ -n $previous ]]; then
    if ! printf '%s\n' "$previous" "$tag" | sort -V -u -C; then
        echo "Choose a version newer than $previous." >&2
        exit 1
    fi
    metadata+=$'\n'"Previous-Release: $previous"
fi

export GIT_COMMITTER_NAME='Release automation'
export GIT_COMMITTER_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
git tag -a "$tag" -m "$metadata"
