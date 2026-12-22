#!/usr/bin/env bash
set -euo pipefail

fail() {
    echo "$*" >&2; exit 1
}
export GIT_COMMITTER_NAME='Release automation'
export GIT_COMMITTER_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
dir=${RUNNER_TEMP:?}/train
state=$dir/state
action=$(jq -er .action "$state")
branch=$(jq -er .branch "$state")
old=$(jq -r .old "$state")
tip=$(jq -er .tip "$state")
tag=$(jq -r .tag "$state")
candidate=$(jq -r .candidate "$state")
main=$(jq -er .main "$state")
[[ $branch =~ ^release/[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Invalid branch"
ref=refs/heads/$branch
stable=v${branch#release/}
remote() {
    git -c credential.helper= -c 'credential.helper=!gh auth git-credential' "$@"
}
lookup() {
    remote ls-remote --refs origin "$1" | cut -f1
}
cleanup() {
    [[ -n $old && $old == "$tip" ]] || fail "Unexpected cleanup target"
    remote push --force-with-lease="$ref:$old" origin ":$ref"
}

remote_tip=$(lookup "$ref")
[[ $remote_tip == "$old" ]] || fail "Release branch changed"
if [[ -n $old ]]; then
    # A branch may have been abandoned and recreated at the same commit.
    latest=$(remote ls-remote --refs --sort=-version:refname origin "refs/tags/$stable-rc.*" | sed -n '1p')
    [[ $latest == "$(git rev-parse "refs/tags/$candidate")"$'\t'"refs/tags/$candidate" ]] || fail "Candidate changed"
fi
if [[ $action == abandon ]]; then
    [[ -z $(lookup "refs/tags/$stable") ]] || fail "Stable release already tagged"
    cleanup
    exit 0
fi

archive="$dir/docs-$tag.tar.gz"
if [[ $action == candidate || $action == promote ]]; then
    [[ $(lookup refs/heads/main) == "$main" ]] || fail "Main advanced, retry with current history"
    [[ -z $(lookup "refs/tags/$tag") ]] || fail "Tag already exists"
    if [[ $action == promote ]]; then
        rc_digest=$(sed -n 's/^Artifact-SHA256: //p' "$dir/metadata")
        gh api "repos/${GITHUB_REPOSITORY:?}/releases/tags/$candidate" |
            jq -e --arg file "docs-$candidate.tar.gz" --arg digest "sha256:$rc_digest" \
                '(.draft == false) and any(.assets[]; .name == $file and .digest == $digest)' >/dev/null ||
            fail "Candidate publication incomplete"
        # Conservatively defer while any integration is queued or in flight.
        # shellcheck disable=SC2016 # GraphQL variables are resolved by GitHub.
        queued=$(gh api graphql -F owner="${GITHUB_REPOSITORY%/*}" -F repo="${GITHUB_REPOSITORY#*/}" \
            -f query='query($owner:String!, $repo:String!) { repository(owner:$owner,name:$repo) { mergeQueue(branch:"main") { entries(first:1) { totalCount } } } }' \
            --jq '.data.repository.mergeQueue.entries.totalCount // 0')
        [[ $queued == 0 && -z $(lookup 'refs/heads/gh-readonly-queue/main/*') ]] || fail "Merge queue is busy"
        sed -i '/^Artifact-SHA256: /d' "$dir/metadata"
        echo "Approved-Candidate: $candidate" >>"$dir/metadata"
    fi
    digest=$(cat "$dir/digest")
    [[ $(sha256sum "$archive" | cut -d' ' -f1) == "$digest" ]] || fail "Archive changed"
    echo "Artifact-SHA256: $digest" >>"$dir/metadata"
    git tag -a "$tag" "$tip" -F "$dir/metadata"
    if [[ $action == candidate ]]; then
        remote push --atomic --force-with-lease="$ref:$old" origin "$tip:$ref" "refs/tags/$tag"
    else
        remote push origin "refs/tags/$tag"
    fi
else
    git for-each-ref --format='%(contents)' "refs/tags/$tag" >"$dir/metadata"
    digest=$(sed -n 's/^Artifact-SHA256: //p' "$dir/metadata")
fi

# Never replace an existing asset. A tagged release can be retried only
# with identical bytes, including after a failed upload.
published() {
    gh api "repos/${GITHUB_REPOSITORY:?}/releases/tags/$tag" |
        jq -e --arg file "docs-$tag.tar.gz" --arg digest "sha256:$digest" \
            '(.draft == false) and any(.assets[]; .name == $file and .digest == $digest)' >/dev/null
}
if ! published; then
    [[ $action != cleanup ]] || fail "Publication incomplete, retry promotion"
    if [[ $action == resume ]]; then bash etc/release/archive.sh; fi
    [[ -f $archive && $(sha256sum "$archive" | cut -d' ' -f1) == "$digest" ]] || fail "Retry requires the original archive"
    sed -n 's/^Release-Notes: //p' "$dir/metadata" |
        jq --arg version "${tag#v}" '{version:$version,notes:.}' |
        bash etc/release/notes.sh >"$dir/notes"
    options=()
    if [[ $tag != "$stable" ]]; then options+=(--prerelease --latest=false); fi
    gh release create "$tag" "$archive" --verify-tag --notes-file "$dir/notes" "${options[@]}"
    published || fail "Publication digest verification failed"
fi
if [[ $tag == "$stable" ]]; then cleanup; fi
echo "Published $tag"
