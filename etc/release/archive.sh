#!/usr/bin/env bash
set -euo pipefail

dir=${RUNNER_TEMP:?}/train
tip=$(jq -er .tip "$dir/state")
tag=$(jq -er .tag "$dir/state")
# The example ships this template's documentation. Archive only tracked
# content at the selected commit and embed the requested version separately.
archive="$dir/docs-$tag.tar.gz"
git archive --format=tar --add-virtual-file="VERSION:${tag#v}" "$tip" README.md doc | gzip -n >"$archive"
gzip -t "$archive"
[[ $(tar -xOzf "$archive" VERSION) == "${tag#v}" ]]
tar -tzf "$archive" README.md doc/versioning.md >/dev/null
sha256sum "$archive" | cut -d' ' -f1 >"$dir/digest"
